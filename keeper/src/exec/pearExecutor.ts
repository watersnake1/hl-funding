/**
 * Works an ExecutionPlan through Pear Protocol: one basket execution at a time instead of one order per leg.
 * Same contract as tickPlan in executor.ts, so the control loop only chooses which to call.
 *
 *   open    POST /trade/open      CHASE_LIMIT, both legs, idempotency key per execution
 *   resize  POST /trade/{id}/adjust
 *   close   POST /trade/{id}/close  CHASE_LIMIT; a risk exit is MARKET, or a short chase in a vault (vaults refuse MARKET)
 *
 * Positions are always read from the exchange account, never from Pear, so a fill Pear reports late or wrongly cannot
 * make the keeper believe a pair is hedged when it is not.
 */
import { MIN_NOTIONAL, roundSize } from '../exchange/hyperliquid.ts'
import { PearError, PearUnknownOutcome, type AdjustBody, type ChaseSettings, type CloseBody, type OpenBody, type PearExecution, type PearLeg, type PearRouter } from '../exchange/pear.ts'
import type { AccountState, AssetSnapshot, AuditEvent, Exchange, ExecutionConfig, ExecutionPlan, PearWork, PlanOutcome } from '../types.ts'

export interface PearTickInput {
  ex: Exchange
  pear: PearRouter
  plan: ExecutionPlan
  config: ExecutionConfig
  now: number
  /** Pear's id for the pair's basket, if the pair already has one. */
  positionId?: string
  persist: (plan: ExecutionPlan) => void
  log: (e: AuditEvent) => void
}

export interface PearTickResult {
  plan: ExecutionPlan
  outcome: PlanOutcome
  /** Pear's id for the basket, once known: store it on the pair. */
  positionId?: string
  /** Pear has refused this plan this many times in a row. */
  refusals: number
}

/** Refusals in a row after which the control loop may hand a risk exit to the direct path. */
export const PEAR_STUCK = 3
/** Waits after a refusal: 1, 2, 4 ... minutes, at most 15. */
const backoff = (n: number) => Math.min(60_000 * 2 ** Math.max(0, n - 1), 15 * 60_000)
const ACTIVE = new Set(['IDLE', 'ACTIVE'])

export function pearWork(plan: ExecutionPlan): PearWork {
  return plan.pear ?? { executions: 0, refusals: 0, retryAt: 0 }
}

/** Mark a new plan to be worked through Pear. */
export function withPear(plan: ExecutionPlan): ExecutionPlan {
  return { ...plan, pear: pearWork(plan) }
}

export async function tickPearPlan(input: PearTickInput): Promise<PearTickResult> {
  const run = new PearRun(input)
  let outcome: PlanOutcome = 'working'
  try {
    outcome = await run.step()
  } catch (e) {
    run.event('error', `Pear execution step failed, will retry: ${(e as Error).message}`)
  }
  return { plan: run.p, outcome, positionId: run.w.positionId, refusals: run.w.refusals }
}

/** Stop the plan's running execution, keeping what filled. `clear` once nothing of it can still trade. */
export async function cancelPearPlan(input: Omit<PearTickInput, 'config'> & { reason?: string }): Promise<{ plan: ExecutionPlan; clear: boolean }> {
  const p = structuredClone(input.plan)
  const w = (p.pear = pearWork(p))
  const log = (kind: AuditEvent['kind'], reason: string, data?: Record<string, unknown>) => input.log({ at: input.now, kind, reason, pairId: p.pairId, planId: p.id, ...(data && { data }) })
  try {
    if (w.pending) {
      // An unanswered request must be settled before it can be cancelled, or a close could wait on it for ever.
      const { kind, body, positionId } = w.pending
      if (kind === 'close') {
        const active = (await input.pear.openPositions()).find((x) => x.positionId === positionId)?.activeExecution
        if (active?.intent === 'CLOSE') w.executionId = active.id
      } else {
        // The same idempotency key returns the first execution if it arrived, or starts it now to be cancelled below.
        const e = kind === 'open' ? await input.pear.open(body as OpenBody) : await input.pear.adjust(positionId!, body as AdjustBody)
        w.executionId = e.id
        if (e.position?.id) w.positionId = e.position.id
      }
      w.pending = undefined
      input.persist(p)
    }
    if (!w.executionId) return { plan: p, clear: true }
    const e = await input.pear.execution(w.executionId)
    if (!ACTIVE.has(e.status)) {
      w.executionId = undefined
      if (e.position?.id) w.positionId = e.position.id
      input.persist(p)
      return { plan: p, clear: true }
    }
    await input.pear.cancelExecution(w.executionId)
    log('cancel', `Pear execution ${w.executionId} cancelled: ${input.reason ?? 'plan stopped'}`, { executionId: w.executionId })
    return { plan: p, clear: false } // confirmed on a later call, once Pear reports it ended
  } catch (e) {
    log('error', `cancelling the Pear execution failed, will retry: ${(e as Error).message}`)
    return { plan: p, clear: false }
  }
}

class PearRun {
  readonly p: ExecutionPlan
  readonly w: PearWork
  private assets?: Map<string, AssetSnapshot>

  constructor(private readonly input: PearTickInput) {
    this.p = structuredClone(input.plan)
    this.w = this.p.pear = pearWork(this.p)
    this.w.positionId ??= input.positionId
  }

  private get cfg() { return this.input.config }
  private get pear() { return this.input.pear }
  private get vault() { return this.pear.vault !== undefined }
  private save() { this.input.persist(this.p) }

  event(kind: AuditEvent['kind'], reason: string, data?: Record<string, unknown>) {
    this.input.log({ at: this.input.now, kind, reason, pairId: this.p.pairId, planId: this.p.id, ...(data && { data }) })
  }

  private async asset(coin: string): Promise<AssetSnapshot> {
    if (!this.assets) this.assets = new Map((await this.input.ex.snapshots()).map((a) => [a.coin, a]))
    const a = this.assets.get(coin)
    if (!a) throw new Error(`no market data for ${coin}`)
    return a
  }

  async step(): Promise<PlanOutcome> {
    const { w } = this
    // ── 1. follow the execution already running ──
    if (w.executionId) {
      const e = await this.pear.execution(w.executionId)
      if (e.position?.id) w.positionId = e.position.id
      if (ACTIVE.has(e.status)) return this.keep()
      this.ended(e)
    }
    // ── 2. a request whose answer never came ──
    if (w.pending) {
      const { kind, key, body, positionId } = w.pending
      // Open and adjust carry an idempotency key: the very same request returns the first execution if it arrived.
      if (kind === 'open') return this.send('open', key, body, undefined, () => this.pear.open(body as OpenBody), 'the same request again')
      if (kind === 'adjust') return this.send('adjust', key, body, positionId, () => this.pear.adjust(positionId!, body as AdjustBody), 'the same request again')
      if (!(await this.settleClose())) return this.keep()
    }

    // ── 3. compare the account with the targets ──
    const acct = await this.input.ex.account()
    const gaps = await this.gaps(acct)
    if (!gaps.length) {
      this.save()
      if (!w.unwound) return 'done'
      return Object.values(this.p.targets).some((t) => t !== 0) ? 'partial' : 'abandoned'
    }
    const closing = Object.values(this.p.targets).every((t) => t === 0)
    if (!closing && !w.unwound && w.executions >= this.cfg.pearMaxExecutions) {
      await this.unwind(acct)
      return this.keep()
    }
    if (w.retryAt > this.input.now) return this.keep()

    // ── 4. send the next execution ──
    // Any coin of the pair already on the account means a basket exists: adjust it rather than open a second one.
    const held = Object.keys(this.p.targets).some((c) => (acct.positions.find((x) => x.coin === c)?.size ?? 0) !== 0)
    const positionId = held ? await this.findPosition(acct) : undefined
    if (closing) {
      if (!positionId) return this.refused('the account holds these coins, but Pear has no basket for them to close', 'NO_PEAR_POSITION')
      const body: CloseBody = this.p.urgency === 'risk' && !this.vault
        ? { type: 'MARKET' }
        : { type: 'CHASE_LIMIT', ...this.chase(this.p.urgency === 'risk' ? this.cfg.pearRiskDeadlineSec : this.cfg.pearDeadlineSec) }
      return this.send('close', undefined, body, positionId, () => this.pear.close(positionId, body), body.type === 'MARKET' ? 'market' : `chase, crossing after ${body.deadlineSec} s`)
    }
    const legs = await Promise.all(gaps.map(async (g) => this.leg(g.coin, g.delta)))
    const key = this.key()
    const body: OpenBody = { type: 'CHASE_LIMIT', legs, idempotencyKey: key, ...this.chase(this.cfg.pearDeadlineSec) }
    if (!held) return this.send('open', key, body, undefined, () => this.pear.open(body), `chase, crossing after ${this.cfg.pearDeadlineSec} s`)
    if (!positionId) return this.refused('the account holds these coins, but Pear has no basket for them to adjust', 'NO_PEAR_POSITION')
    return this.send('adjust', key, body, positionId, () => this.pear.adjust(positionId, body), `chase, crossing after ${this.cfg.pearDeadlineSec} s`)
  }

  private keep(): PlanOutcome {
    this.save()
    return 'working'
  }

  private key() {
    return `${this.p.id}-${this.w.executions + 1}`.slice(-128)
  }

  private chase(deadlineSec: number): ChaseSettings {
    return { deadlineSec, onDeadline: 'CROSS', repriceThresholdBps: this.cfg.pearRepriceBps, repriceCooldownSec: this.cfg.pearRepriceCooldownSec }
  }

  private ended(e: PearExecution) {
    const filled = (e.legs ?? []).map((l) => `${l.side} ${l.filledQuantity ?? 0}${l.averageFillPrice ? ` at ${l.averageFillPrice}` : ''}${l.error ? ` (${l.error})` : ''}`).join(', ')
    const why = e.failure ? `: ${e.failure.message}${e.failure.code ? ` (${e.failure.code})` : ''}` : e.stopCause ? ` (${e.stopCause})` : ''
    this.event(e.status === 'FAILED' ? 'warn' : 'order', `Pear execution ${e.id} ended ${e.status}${e.fulfillment ? `, ${e.fulfillment}` : ''}${why}${filled ? `. Legs: ${filled}` : ''}`,
      { executionId: e.id, status: e.status, fulfillment: e.fulfillment, stopCause: e.stopCause, failure: e.failure, legs: e.legs })
    this.w.executionId = undefined
    this.w.pending = undefined
    if (e.status === 'FAILED') this.backOff()
    else this.w.refusals = 0
  }

  /** A close without an answer (close takes no idempotency key). True when the plan can go on; false to wait. */
  private async settleClose(): Promise<boolean> {
    const { w } = this
    const position = w.positionId ? (await this.pear.openPositions()).find((x) => x.positionId === w.positionId) : undefined
    if (position?.activeExecution?.intent === 'CLOSE') {
      w.executionId = position.activeExecution.id
      w.pending = undefined
      this.event('order', `the close sent without an answer did arrive: following Pear execution ${w.executionId}`, { executionId: w.executionId })
      return false
    }
    // Not running: either it never arrived, or it already finished. The account says which.
    w.pending = undefined
    return true
  }

  /** Coins away from their targets by at least one lot, or by the exchange minimum when not closing. */
  private async gaps(acct: AccountState) {
    const out: { coin: string; position: number; delta: number }[] = []
    for (const [coin, target] of Object.entries(this.p.targets)) {
      const position = acct.positions.find((x) => x.coin === coin)?.size ?? 0
      const a = await this.asset(coin)
      const size = roundSize(Math.abs(target - position), a.szDecimals)
      if (size === 0 || (target !== 0 && size * a.mark < MIN_NOTIONAL)) continue
      out.push({ coin, position, delta: target - position })
    }
    return out
  }

  private async leg(coin: string, delta: number): Promise<PearLeg> {
    const a = await this.asset(coin)
    return { symbol: await this.pear.instrumentId(coin), side: delta > 0 ? 'BUY' : 'SELL', mode: 'QUANTITY', amount: roundSize(Math.abs(delta), a.szDecimals).toFixed(a.szDecimals) }
  }

  /** The pair's basket: the one we know, or the open Pear position whose legs are exactly these coins. */
  private async findPosition(acct: AccountState): Promise<string | undefined> {
    if (this.w.positionId) return this.w.positionId
    const coins = Object.keys(this.p.targets).filter((c) => (acct.positions.find((x) => x.coin === c)?.size ?? 0) !== 0).sort().join()
    const match = (await this.pear.openPositions()).find((x) => x.legs.filter((l) => Number(l.remaining.quantity) !== 0).map((l) => l.asset).sort().join() === coins)
    if (match) this.w.positionId = match.positionId
    return match?.positionId
  }

  private async send(kind: 'open' | 'adjust' | 'close', key: string | undefined, body: unknown, positionId: string | undefined, call: () => Promise<PearExecution>, how: string): Promise<PlanOutcome> {
    const { w } = this
    const retry = w.pending !== undefined && w.pending.kind === kind && w.pending.key === key && key !== undefined
    if (!retry) w.executions++
    const legs = (body as { legs?: PearLeg[] }).legs
    w.pending = { kind, key, at: this.input.now, body, ...(positionId && { positionId }) }
    // Saved before sending: after a crash the next run resends with the same key instead of opening twice.
    this.save()
    this.event('order', `${retry ? 'resending' : 'sending'} Pear ${kind} (${this.p.urgency === 'risk' ? 'risk exit, ' : ''}${how})${legs ? `: ${legs.map((l) => `${l.side} ${l.amount} of #${l.symbol}`).join(', ')}` : ''}`,
      { kind, idempotencyKey: key, legs, positionId: w.positionId, state: 'sent' })
    let e: PearExecution
    try {
      e = await call()
    } catch (err) {
      if (err instanceof PearUnknownOutcome) {
        this.event('error', `${err.message}. ${kind === 'close' ? 'Its position will be checked' : 'It will be resent with the same idempotency key'} before anything else is sent.`)
        return this.keep()
      }
      w.pending = undefined
      if (err instanceof PearError) return this.refused(err.message, err.code)
      throw err
    }
    w.pending = undefined
    if (e.status === 'FAILED') {
      this.ended(e)
      return this.keep()
    }
    w.executionId = e.id
    if (e.position?.id) w.positionId = e.position.id
    w.refusals = 0
    this.event('order', `Pear execution ${e.id} accepted (${e.status})`, { executionId: e.id, status: e.status, positionId: w.positionId })
    return this.keep()
  }

  private refused(reason: string, code?: string): PlanOutcome {
    this.backOff()
    this.event('warn', `Pear refused the ${this.p.urgency === 'risk' ? 'risk exit' : 'plan'}: ${reason}`, { code, refusals: this.w.refusals, retryAt: this.w.retryAt })
    return this.keep()
  }

  private backOff() {
    this.w.refusals++
    this.w.retryAt = this.input.now + backoff(this.w.refusals)
  }

  /** The entry did not fill in time: cut the legs back to equal notional, or to nothing, and work that instead. */
  private async unwind(acct: AccountState) {
    const legs = await Promise.all(Object.keys(this.p.targets).map(async (coin) => {
      const a = await this.asset(coin)
      const size = acct.positions.find((x) => x.coin === coin)?.size ?? 0
      return { coin, size, a, usd: Math.abs(size) * a.mark }
    }))
    const matched = Math.min(...legs.map((l) => l.usd))
    for (const l of legs) {
      if (matched < MIN_NOTIONAL) this.p.targets[l.coin] = 0
      else this.p.targets[l.coin] = l.usd - matched < MIN_NOTIONAL ? l.size : Math.sign(l.size) * roundSize(matched / l.a.mark, l.a.szDecimals)
    }
    this.w.unwound = true
    this.w.retryAt = 0
    this.event('plan', matched < MIN_NOTIONAL ? `entry given up after ${this.w.executions} Pear executions: closing what filled` : `entry given up after ${this.w.executions} Pear executions: keeping a matched pair of $${matched.toFixed(2)} a leg`, { targets: { ...this.p.targets } })
  }
}
