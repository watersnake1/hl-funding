import { createHash } from 'node:crypto'
import { MIN_NOTIONAL, ORDER_EXPIRY_MS, roundPx, roundSize } from '../exchange/hyperliquid.ts'
import type { AccountState, AssetSnapshot, AuditEvent, Exchange, ExecutionConfig, ExecutionPlan, Fill, Hex, LimitOrder, PlanOutcome, Side } from '../types.ts'

export const EXECUTION_DEFAULTS: ExecutionConfig = {
  repriceMs: 30 * 60_000,
  riskRepriceMs: 2 * 60_000,
  // Maker fills cost a third of taker ones and no spread. Three tries is an hour and a half.
  passiveAttempts: 3,
  maxEntryAttempts: 5,
  // 20 bps clears the visible top of the book in any coin liquid enough to pass the entry filters, and
  // stays small next to the weeks of funding a pair is held for.
  crossSlippage: 0.002,
  // 1% past the touch on a leg is an eighth of the 8% daily loss limit: worth paying to be sure of getting out.
  riskSlippage: 0.01,
  makerFee: 0.00015,
  takerFee: 0.00045,
  venue: 'direct',
  // docs.pear.garden/fees/trading-fees: 6 bps of position size on open and on close.
  pearFee: 0.0006,
  // The keeper's own 30-minute maker wait, as one chase.
  pearDeadlineSec: 1800,
  pearRiskDeadlineSec: 10,
  pearRepriceBps: 2,
  pearRepriceCooldownSec: 2,
  // Three half-hour chases: the hour and a half the direct path gives an entry before crossing.
  pearMaxExecutions: 3,
}

/** Fee added to every fill by the venue on top of Hyperliquid's own. */
export const platformFee = (e: ExecutionConfig) => (e.venue === 'pear' ? e.pearFee : 0)

/** Refusals in a row before an entry is given up (about three minutes with one-minute ticks). */
const MAX_REJECTS = 3
/** Prices an entry leg gets once the other leg has filled: an hour and a half unhedged at most. */
const ALONE_ATTEMPTS = 3
/** An order whose request failed can no longer reach the book after this. */
const LOST_MS = 2 * ORDER_EXPIRY_MS
/** Ticks to wait for the position and the fills to agree before trusting the position alone. */
const STALE_TICKS = 3
const MAX_PASSES = 8

/** The executor's own notes, saved inside the plan. */
interface Leg {
  /** Prices that were given their full time. */
  prices: number
  /** When the current price was first tried. */
  since?: number
  rejects: number
  retryAt: number
  /** What is left is too small for the exchange to accept. */
  dust?: boolean
}
interface Sent {
  /** Position when the order was sent, to check reads against fills. */
  base: number
  /** The exchange has acknowledged it. Until then a crash or timeout may mean it never arrived. */
  confirmed: boolean
  reported: number
  cancelled?: 'reprice' | 'stop'
  stale: number
  staleAt?: number
}
type Work = ExecutionPlan & { legs: Record<string, Leg>; sent: Record<string, Sent>; unwindSet?: boolean }

export interface TickInput {
  ex: Exchange
  plan: ExecutionPlan
  config: ExecutionConfig
  now: number
  persist: (plan: ExecutionPlan) => void
  log: (e: AuditEvent) => void
}

export function createPlan(o: { pairId: string; reason: string; urgency: 'normal' | 'risk'; targets: Record<string, number>; now: number }): ExecutionPlan {
  const tag = createHash('sha256').update(JSON.stringify([o.pairId, o.reason, o.urgency, o.targets, o.now])).digest('hex').slice(0, 6)
  return { id: `${o.pairId}-${o.now.toString(36)}-${tag}`, pairId: o.pairId, reason: o.reason, urgency: o.urgency, createdAt: o.now, targets: { ...o.targets }, phase: 'reduce', working: {}, attempts: {} }
}

/** Same plan, coin and attempt give the same id, so an order can be recognized after a crash. */
export const cloidFor = (planId: string, coin: string, attempt: number): Hex => `0x${createHash('sha256').update(`${planId}|${coin}|${attempt}`).digest('hex').slice(0, 32)}`

/** Every client id this plan can have sent. */
export const planCloids = (plan: ExecutionPlan): Set<Hex> =>
  new Set(Object.entries(plan.attempts).flatMap(([coin, n]) => Array.from({ length: n }, (_, i) => cloidFor(plan.id, coin, i + 1))))

/**
 * Move a plan as far as it can go now, without waiting for anything. Failures are logged, not thrown:
 * the returned plan must always replace the caller's, because orders may already have been sent.
 */
export async function tickPlan(input: TickInput): Promise<{ plan: ExecutionPlan; outcome: PlanOutcome }> {
  const run = new Run(input)
  let outcome: PlanOutcome = 'working'
  try {
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      const r = await run.pass()
      if (r === 'again') continue
      if (r !== 'wait') outcome = r
      break
    }
  } catch (e) {
    run.event('error', `execution step failed, will retry: ${(e as Error).message}`)
  }
  return { plan: run.p, outcome }
}

/**
 * Cancel everything the plan has working. `clear` is true once the exchange shows none of its orders
 * open and none can still arrive; until then keep the plan and call this again on the next tick.
 */
export async function cancelPlan(input: Omit<TickInput, 'config'> & { reason?: string }): Promise<{ plan: ExecutionPlan; clear: boolean }> {
  const run = new Run({ ...input, config: EXECUTION_DEFAULTS })
  let clear = false
  try {
    for (let pass = 0; pass < 4 && !clear; pass++) {
      const acct = await input.ex.account()
      await run.settle(acct)
      const open = run.openOf(acct)
      if (open.length) await run.cancel(open, 'stop', input.reason ?? 'plan stopped')
      else if (Object.keys(run.p.working).length) break
      else clear = true
    }
  } catch (e) {
    run.event('error', `cancelling failed, will retry: ${(e as Error).message}`)
  }
  return { plan: run.p, clear }
}

const minutes = (ms: number) => `${Math.round(ms / 60_000)} min`

class Run {
  readonly p: Work
  private readonly ex: Exchange
  private readonly cfg: ExecutionConfig
  private readonly now: number
  private assets?: Map<string, AssetSnapshot>
  private crossedOnce = new Set<string>()

  constructor(private readonly input: TickInput) {
    const p = structuredClone(input.plan) as Work
    p.legs ??= {}
    p.sent ??= {}
    this.p = p
    this.ex = input.ex
    this.cfg = input.config
    this.now = input.now
  }

  event(kind: AuditEvent['kind'], reason: string, data?: Record<string, unknown>) {
    this.input.log({ at: this.now, kind, reason, pairId: this.p.pairId, planId: this.p.id, ...(data && { data }) })
  }

  private save() {
    this.input.persist(structuredClone(this.p))
  }

  private leg(coin: string): Leg {
    return (this.p.legs[coin] ??= { prices: 0, rejects: 0, retryAt: 0 })
  }

  private get urgent() {
    return this.p.urgency === 'risk' || this.p.phase === 'unwind'
  }

  private get interval() {
    return this.urgent ? this.cfg.riskRepriceMs : this.cfg.repriceMs
  }

  private async asset(coin: string): Promise<AssetSnapshot> {
    this.assets ??= new Map((await this.ex.snapshots()).map((a) => [a.coin, a]))
    const a = this.assets.get(coin)
    if (!a) throw new Error(`${coin} is not listed`)
    return a
  }

  /** This plan's orders that are open now, including any it has lost track of. */
  openOf(acct: AccountState): { coin: string; cloid: Hex }[] {
    const mine = planCloids(this.p)
    return acct.openOrders.flatMap((o) => (o.cloid && mine.has(o.cloid) ? [{ coin: o.coin, cloid: o.cloid }] : []))
  }

  async cancel(orders: { coin: string; cloid: Hex }[], why: 'reprice' | 'stop', reason: string) {
    for (const o of orders) {
      const w = this.p.working[o.coin]
      const mine = w?.cloid === o.cloid
      if (mine && this.p.sent[o.coin]) this.p.sent[o.coin]!.cancelled = why
      this.event('cancel', reason, { coin: o.coin, cloid: o.cloid, ...(mine && { side: w.side, size: w.size, px: w.px, attempt: w.attempt }) })
    }
    this.save()
    await this.ex.cancel(orders)
  }

  /**
   * Clear the working orders that are over. An order counts as over only when it is absent from the
   * open orders AND the position agrees with its fills, so a slow read cannot make us send it twice.
   */
  async settle(acct: AccountState) {
    const entries = Object.entries(this.p.working)
    const gone = entries.filter(([, w]) => !acct.openOrders.some((o) => o.cloid === w.cloid))
    for (const [coin, w] of entries) if (!gone.some(([c]) => c === coin)) this.p.sent[coin]!.confirmed = true
    if (!gone.length) return
    const fills = await this.ex.fills(Math.min(...gone.map(([, w]) => w.placedAt)) - 60_000)
    for (const [coin, w] of gone) {
      const s = this.p.sent[coin]!
      const { szDecimals } = await this.asset(coin)
      const lot = 10 ** -szDecimals
      const filled = Math.max(s.reported, sum(fills.filter((f) => f.cloid === w.cloid)))
      const position = positionOf(acct, coin)
      const complete = filled >= w.size - lot / 2
      const agrees = Math.abs(position - (s.base + (w.side === 'buy' ? filled : -filled))) < lot / 2
      const info = { coin, side: w.side, size: w.size, px: w.px, attempt: w.attempt, cloid: w.cloid, filled }

      // Sent (or about to be, before a crash) with no answer: it may still be on its way, or have landed between these reads.
      if (!s.confirmed && !complete && this.now - w.placedAt < LOST_MS) continue
      if (!s.confirmed && filled === 0 && agrees) {
        this.event('warn', `order in ${coin} never reached the exchange`, info)
        this.drop(coin)
        continue
      }
      // Either the reads disagree, or a resting order vanished without a trace: look again on later ticks.
      if (!agrees || (filled === 0 && !s.cancelled)) {
        if (s.staleAt !== this.now) {
          s.staleAt = this.now
          s.stale++
        }
        if (s.stale < (agrees ? 2 : STALE_TICKS)) continue
        if (!agrees) this.event('warn', `position in ${coin} (${position}) does not match this order's fills; continuing from the position`, { ...info, base: s.base, position })
      }
      const leg = this.leg(coin)
      if (s.cancelled === 'reprice') {
        leg.prices++
        leg.since = undefined
      } else if (!complete && !s.cancelled) {
        this.refuse(coin, `the exchange ended the order in ${coin} with ${roundSize(w.size - filled, szDecimals)} unfilled`, info)
      }
      this.drop(coin)
    }
    this.save()
  }

  private drop(coin: string) {
    delete this.p.working[coin]
    delete this.p.sent[coin]
  }

  /** Count a refusal and back off, so a standing problem (margin, OI cap) is not retried in a loop. */
  private refuse(coin: string, reason: string, data: Record<string, unknown>) {
    const leg = this.leg(coin)
    leg.rejects++
    const wait = Math.min(60_000 * 2 ** (leg.rejects - 1), this.interval)
    leg.retryAt = this.now + wait
    this.event('warn', reason, { ...data, refusals: leg.rejects, retryAt: leg.retryAt })
  }

  /** The next order's size and direction for a coin in this phase, or null when it is where it should be. */
  private async need(coin: string, position: number): Promise<{ side: Side; size: number; reduceOnly: boolean } | null> {
    const target = this.p.targets[coin]!
    const reducing = position !== 0 && (Math.sign(target) !== Math.sign(position) || Math.abs(target) < Math.abs(position))
    if (!reducing && this.p.phase !== 'increase') return null
    if (this.leg(coin).dust) return null
    const a = await this.asset(coin)
    // A reversal first closes to zero; the new side is opened by the increase phase.
    const goal = reducing && Math.sign(target) !== Math.sign(position) ? 0 : target
    const size = roundSize(Math.abs(goal - position), a.szDecimals)
    if (size === 0 || (goal !== 0 && size * a.mark < MIN_NOTIONAL)) return null
    return { side: goal > position ? 'buy' : 'sell', size, reduceOnly: reducing }
  }

  async pass(): Promise<'again' | 'wait' | PlanOutcome> {
    const { p } = this
    const acct = await this.ex.account()
    await this.settle(acct)

    const strays = this.openOf(acct).filter((o) => p.working[o.coin]?.cloid !== o.cloid)
    if (strays.length) {
      await this.cancel(strays, 'stop', 'order no longer tracked by its plan')
      return 'again'
    }

    if (p.phase === 'unwind' && !p.unwindSet) {
      const open = this.openOf(acct)
      if (open.length) {
        await this.cancel(open, 'stop', 'entry given up')
        return 'again'
      }
      if (Object.keys(p.working).length) return 'wait'
      await this.setUnwindTargets(acct)
      return 'again'
    }

    // Prices that have had their time.
    const due = Object.keys(p.working).filter((c) => this.now - (this.leg(c).since ?? p.working[c]!.placedAt) >= this.interval)
    const dueOpen = this.openOf(acct).filter((o) => due.includes(o.coin))
    if (dueOpen.length) {
      await this.cancel(dueOpen, 'reprice', `unfilled after ${minutes(this.interval)}: repricing`)
      return 'again'
    }
    for (const coin of Object.keys(p.targets)) {
      const leg = this.leg(coin)
      if (!p.working[coin] && leg.since !== undefined && this.now - leg.since >= this.interval) {
        leg.prices++
        leg.since = undefined
      }
    }

    const needs = new Map<string, { side: Side; size: number; reduceOnly: boolean }>()
    for (const coin of Object.keys(p.targets)) {
      const n = await this.need(coin, positionOf(acct, coin))
      if (n) needs.set(coin, n)
    }

    // Filled to within the exchange's minimum order: do not wait for the last crumbs.
    const enough = this.openOf(acct).filter((o) => !needs.has(o.coin))
    if (enough.length) {
      await this.cancel(enough, 'stop', 'what is left is below the minimum order')
      return 'again'
    }

    if (!needs.size && !Object.keys(p.working).length) {
      if (p.phase === 'unwind') return Object.values(p.targets).some((t) => t !== 0) ? 'partial' : 'abandoned'
      if (p.phase === 'increase') return 'done'
      p.phase = 'increase'
      for (const leg of Object.values(p.legs)) Object.assign(leg, { prices: 0, since: undefined, rejects: 0, retryAt: 0 })
      this.save()
      return 'again'
    }

    const hopeless = [...needs].filter(([c, n]) => !n.reduceOnly && !p.working[c] && (this.leg(c).prices >= (this.alone(c, needs) ? Math.min(ALONE_ATTEMPTS, this.cfg.maxEntryAttempts) : this.cfg.maxEntryAttempts) || this.leg(c).rejects >= MAX_REJECTS)).map(([c]) => c)
    if (hopeless.length) {
      this.event('plan', `entry given up: could not fill ${hopeless.join(', ')}`, { coins: hopeless, targets: p.targets })
      p.phase = 'unwind'
      p.unwindSet = false
      this.save()
      return 'again'
    }

    const ready = [...needs].filter(([c]) => !p.working[c] && this.leg(c).retryAt <= this.now)
    return ready.length ? this.send(ready, acct, needs) : 'wait'
  }

  /** Cut the entered legs back to equal notional, or to nothing if the match is too small to be a position. */
  private async setUnwindTargets(acct: AccountState) {
    const { p } = this
    const legs = await Promise.all(
      Object.keys(p.targets).filter((c) => p.targets[c] !== 0).map(async (coin) => {
        const a = await this.asset(coin)
        const size = positionOf(acct, coin)
        return { coin, size, a, usd: Math.abs(size) * a.mark }
      }),
    )
    const matched = Math.min(...legs.map((l) => l.usd))
    for (const l of legs) {
      if (matched < MIN_NOTIONAL) p.targets[l.coin] = 0
      else p.targets[l.coin] = l.usd - matched < MIN_NOTIONAL ? l.size : Math.sign(l.size) * roundSize(matched / l.a.mark, l.a.szDecimals)
    }
    p.legs = {}
    p.unwindSet = true
    this.event('plan', matched < MIN_NOTIONAL ? 'closing what was filled of the entry' : `keeping a matched pair of $${matched.toFixed(2)} a leg`, { targets: { ...p.targets } })
    this.save()
  }

  /** The other leg is finished, so this one leaves the pair unhedged until it fills. */
  private alone(coin: string, needs: Map<string, unknown>): boolean {
    const coins = Object.keys(this.p.targets)
    return coins.length > 1 && coins.every((c) => c === coin || (!needs.has(c) && !this.p.working[c]))
  }

  private async send(ready: [string, { side: Side; size: number; reduceOnly: boolean }][], acct: AccountState, needs: Map<string, unknown>): Promise<'again' | 'wait'> {
    const { p } = this
    const orders: LimitOrder[] = []
    let progressed = false
    for (const [coin, n] of ready) {
      const a = await this.asset(coin)
      const leg = this.leg(coin)
      if (!n.reduceOnly && (a.atOiCap || a.delisted)) {
        this.refuse(coin, `${coin} ${a.delisted ? 'is delisted' : 'is at its open interest cap'}: cannot open`, { coin, side: n.side, size: n.size })
        continue
      }
      const book = await this.ex.book(coin)
      const crossing = this.urgent || leg.prices >= (this.alone(coin, needs) ? Math.min(1, this.cfg.passiveAttempts) : this.cfg.passiveAttempts)
      const slip = this.urgent ? this.cfg.riskSlippage : this.cfg.crossSlippage
      // Passive: join our own side of the touch. Crossing: up to `slip` past the other side.
      const touch = (n.side === 'buy') === crossing ? book.asks[0]?.px : book.bids[0]?.px
      if (!touch) {
        this.refuse(coin, `${coin} has no quote to price against`, { coin, side: n.side, size: n.size })
        continue
      }
      const px = roundPx(crossing ? touch * (n.side === 'buy' ? 1 + slip : 1 - slip) : touch, n.side, a.szDecimals)
      const attempt = (p.attempts[coin] ?? 0) + 1
      const cloid = cloidFor(p.id, coin, attempt)
      p.attempts[coin] = attempt
      p.working[coin] = { cloid, side: n.side, px, size: n.size, placedAt: this.now, attempt }
      p.sent[coin] = { base: positionOf(acct, coin), confirmed: false, reported: 0, stale: 0 }
      leg.since ??= this.now
      orders.push({ coin, side: n.side, size: n.size, px, reduceOnly: n.reduceOnly, tif: crossing ? 'Gtc' : 'Alo', cloid })
    }
    // Saved before sending: if we die here, the next run looks these ids up instead of sending again.
    this.save()
    if (!orders.length) return 'wait'
    for (const o of orders) this.event('order', `${o.side} ${o.size} ${o.coin} at ${o.px} (${o.tif === 'Alo' ? 'post-only' : 'crossing limit'}${o.reduceOnly ? ', reduce-only' : ''})`, { ...o, attempt: p.attempts[o.coin], price: this.leg(o.coin).prices + 1, state: 'sent' })

    let results
    try {
      results = await this.ex.place(orders)
    } catch (e) {
      this.event('error', `no answer to the order request: ${(e as Error).message}. Its orders will be looked up by client id.`, { orders: orders.map((o) => ({ coin: o.coin, cloid: o.cloid })) })
      return 'wait'
    }
    orders.forEach((o, i) => {
      const r = results[i]
      const info = { coin: o.coin, side: o.side, size: o.size, px: o.px, attempt: p.attempts[o.coin], cloid: o.cloid }
      if (!r) return
      const s = this.p.sent[o.coin]!
      if (r.status !== 'rejected') {
        progressed ||= r.status === 'filled'
        s.confirmed = true
        if (r.status === 'filled') s.reported = r.filled
        Object.assign(this.leg(o.coin), { rejects: 0, retryAt: 0 })
        this.event('order', r.status === 'filled' ? `filled ${r.filled} ${o.coin} at ${r.avgPx}` : `${o.coin} order resting`, { ...info, oid: r.oid, state: r.status, ...(r.status === 'filled' && { filled: r.filled, avgPx: r.avgPx }) })
        return
      }
      this.drop(o.coin)
      const leg = this.leg(o.coin)
      if (/post.?only|immediately matched/i.test(r.error)) {
        // The market moved into our price: take the new touch at once, then wait for the next tick.
        this.event('order', `post-only ${o.coin} order would have crossed; re-placing at the new touch`, { ...info, state: 'rejected', error: r.error })
        if (!this.crossedOnce.has(o.coin)) progressed = true
        else leg.retryAt = this.now + 1
        this.crossedOnce.add(o.coin)
      } else if (/minimum value/i.test(r.error) && o.size * o.px < 1.5 * MIN_NOTIONAL) {
        leg.dust = true
        this.event('warn', `${o.size} ${o.coin} left over: too small for the exchange to accept`, { ...info, state: 'rejected', error: r.error })
      } else this.refuse(o.coin, `${o.coin} order refused: ${r.error}`, { ...info, state: 'rejected', error: r.error })
      progressed ||= leg.dust === true
    })
    this.save()
    return progressed ? 'again' : 'wait'
  }
}

const sum = (fills: Fill[]) => fills.reduce((s, f) => s + f.size, 0)
const positionOf = (acct: AccountState, coin: string) => acct.positions.find((p) => p.coin === coin)?.size ?? 0
