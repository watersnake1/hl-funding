/**
 * The keeper's control loop, one tick a minute. Each tick, in this order:
 *   1. read the account, book deposits/withdrawals, fills and funding, and mark performance;
 *   2. check risk. A breach replaces whatever a pair is doing with an exit;
 *   3. work every pair's open limit orders;
 *   4. once an hour, just after the funding payment, refresh the ranking and decide what to hold.
 * State is saved before orders go out, and positions always come from the exchange, so a restart resumes.
 */
import type { AuditLog } from './audit.ts'
import { cancelPlan, createPlan, tickPlan } from './exec/executor.ts'
import { cancelPearPlan, PEAR_STUCK, tickPearPlan, withPear } from './exec/pearExecutor.ts'
import type { PearRouter } from './exchange/pear.ts'
import { roundSize } from './exchange/hyperliquid.ts'
import { applyFlows, applyVerdict, assessRisk, initRiskState, markPairs, markToMarket, startNewCycle, suspectReading, usableEquity } from './risk/engine.ts'
import { CachedHistory } from './risk/history.ts'
import { decide, entryBookCheck } from './risk/portfolio.ts'
import { refreshRanking } from './risk/signals.ts'
import { dayKey, HOUR } from './types.ts'
import type { AccountState, AssetSnapshot, AuditEvent, CycleDecision, Exchange, ExecutionPlan, PlanOutcome as ExecutionOutcome, HeldPair, KeeperConfig, PairCandidate, PairTarget, Ranking, RiskState, RiskVerdict, Transfer } from './types.ts'

type FreshRanking = Awaited<ReturnType<typeof refreshRanking>>
type Urgency = ExecutionPlan['urgency']

/** One pair and whatever is being done to it. */
export interface Slot {
  pair: HeldPair
  plan: ExecutionPlan | null
  purpose: 'open' | 'close' | 'resize' | null
  /** A close that has been decided. The plan in progress is cancelled first. */
  exit: { urgency: Urgency; reason: string } | null
}

interface Mark { equity: number; unrealized: number; index: number }

export interface KeeperState {
  version: 2
  risk: RiskState | null
  slots: Slot[]
  /** Coins closed by a risk limit, and until when they may not be traded. */
  barred: { coin: string; until: number }[]
  /** The last cycle that completed, as a count of cycle lengths since 1970. */
  cycle: number | null
  day: { key: string; open: Mark } | null
  /** The last accepted reading. */
  mark: Mark
  /** Fills, funding and transfers up to here have been booked. */
  cursor: number
  /** Nothing older than this is the keeper's business. */
  startedAt: number
}

export const STATE_VERSION = 2
export const emptyState = (now: number): KeeperState => ({
  version: STATE_VERSION, risk: null, slots: [], barred: [], cycle: null, day: null, mark: { equity: 0, unrealized: 0, index: 1 }, cursor: now, startedAt: now,
})

export interface KeeperDeps {
  ex: Exchange
  config: KeeperConfig
  state: KeeperState
  save: (s: KeeperState) => void
  audit: AuditLog
  now?: () => number
  /** Decide and log, but send nothing. */
  planOnly?: boolean
  /** Pear's gateway, when execution.venue is "pear". Orders then go out as baskets through it. */
  pear?: PearRouter
}

/** Re-read this far back each time, since fills and transfers can be listed late. Duplicates are dropped by id. */
const OVERLAP = 15 * 60_000
/** Ticks an unexplained jump in equity must persist before it is believed. */
const SUSPECT_TICKS = 3
const REFRESH_RETRY = 10 * 60_000
const EQUITY_EVERY = 5 * 60_000
/** Decisions redone without a pair whose order book turned out too thin, before the cycle is let go. */
const BOOK_TRIES = 8
/** Pairs kept in the saved ranking. */
const RANKING_ROWS = 50

const usd = (x: number) => `$${x.toFixed(2)}`
const pct = (x: number) => `${(x * 100).toFixed(2)}%`
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const label = (p: { long: string; short: string }) => `long ${p.long} / short ${p.short}`

export class Keeper {
  readonly s: KeeperState
  private readonly now: () => number
  private readonly history: CachedHistory
  private previous: AccountState | null = null
  private suspect = 0
  private refresh: { promise: Promise<void>; cycle: number; result?: FreshRanking; error?: string } | null = null
  private refreshAfter = 0
  private lastEquityRow = 0
  private lastBreaches = ''
  private closing = false

  constructor(private readonly d: KeeperDeps) {
    this.s = d.state
    this.now = d.now ?? Date.now
    this.history = new CachedHistory(d.ex)
  }

  private log(kind: AuditEvent['kind'], reason: string, data?: Record<string, unknown>, slot?: Slot) {
    this.d.audit.log({ at: this.now(), kind, reason, ...(slot && { pairId: slot.pair.id }), ...(slot?.plan && { planId: slot.plan.id }), ...(data && { data }) })
  }

  private save = () => this.d.save(this.s)

  private cycleOf(now: number) {
    return Math.floor(now / (this.d.config.cycleHours * HOUR))
  }

  get refreshing() {
    return this.refresh !== null
  }

  /** Whether the current cycle has been decided. */
  get upToDate() {
    return this.s.cycle === this.cycleOf(this.now()) && !this.refresh
  }

  async tick(): Promise<void> {
    const { ex, config } = this.d
    const { s } = this
    const now = this.now()
    const snapshots = await ex.snapshots()
    // Transfers are read after equity, so one that lands in between is not mistaken for profit or loss.
    const account = await ex.account()
    const since = Math.max(s.startedAt, s.cursor - OVERLAP)
    const [transfers, fills, funding] = await Promise.all([ex.transfers(since), ex.fills(since), ex.funding(since)])

    if (!s.risk) {
      if (!usableEquity(account.equity)) {
        this.log('warn', `the account holds ${usd(account.equity)}: fund it before starting`)
        return
      }
      s.risk = initRiskState(account.equity, now)
      s.mark = { equity: account.equity, unrealized: unrealized(account), index: s.risk.index }
      s.day = { key: dayKey(now), open: s.mark }
      s.startedAt = now
      s.cursor = now
      this.log('start', `tracking starts at ${usd(account.equity)}`, { equity: account.equity, positions: account.positions })
      this.save()
      this.previous = account
      return
    }

    // ── book what happened since the last tick ──
    const known = new Set(this.d.audit.transfers.map(transferId))
    const moved = transfers.filter((t) => !known.has(transferId(t)))
    const flowsUsd = moved.reduce((sum, t) => sum + t.usd, 0)
    if (this.previous && suspectReading({ previous: this.previous, current: account, snapshots, flowsUsd }) && ++this.suspect < SUSPECT_TICKS) {
      this.log('warn', `equity moved from ${usd(this.previous.equity)} to ${usd(account.equity)} with no price move or transfer to explain it: reading again before acting`)
      return
    }
    this.suspect = 0
    this.previous = account
    if (!usableEquity(account.equity)) {
      this.log('error', `equity reads ${usd(account.equity)}: risk limits cannot be checked and nothing will be traded`)
      return
    }
    this.d.audit.recordTransfers(moved)
    this.d.audit.recordFills(fills, this.pairOf)
    this.d.audit.recordFunding(funding, this.pairOf)
    this.rollDay(now)
    const before = s.risk
    s.risk = markToMarket(applyFlows(before, moved, account.equity - flowsUsd), account.equity, now)
    const marked = markPairs(s.slots.map((x) => x.pair), account, before, s.risk)
    s.slots.forEach((slot, i) => { slot.pair = marked[i]! })
    s.mark = { equity: account.equity, unrealized: unrealized(account), index: s.risk.index }
    s.cursor = now
    // Saved at once: replaying these transfers after a crash would count them as units twice or not at all.
    this.save()

    // ── risk ──
    const verdict = assessRisk({ state: s.risk, account, held: s.slots.map((x) => x.pair), snapshots, risk: config.risk, working: new Set(s.slots.filter((x) => x.plan || x.exit).map((x) => x.pair.id)) })
    this.act(verdict, now)
    if (now - this.lastEquityRow >= EQUITY_EVERY || verdict.action !== 'none' || verdict.close.length) {
      this.d.audit.recordEquity({ at: now, metrics: verdict.metrics, positions: account.positions })
      this.lastEquityRow = now
    }
    this.save()

    // ── orders ──
    for (const slot of [...s.slots]) await this.work(slot, now)

    // ── decisions ──
    if (!this.closing) await this.cycle(now, snapshots)
    this.save()
  }

  /** Cancel resting orders so nothing fills while the keeper is not watching. Plans resume on restart. */
  async stop(): Promise<void> {
    for (const slot of this.s.slots) {
      if (!slot.plan || this.d.planOnly) continue
      const hooks = this.hooks(slot, slot.plan, this.now(), 'keeper stopping')
      const r = slot.plan.pear && this.d.pear ? await cancelPearPlan({ ...hooks, pear: this.d.pear, positionId: slot.pair.pearPositionId }) : await cancelPlan(hooks)
      slot.plan = r.plan
      if (!r.clear) this.log('warn', `stopped before the exchange confirmed that every order of ${label(slot.pair)} is cancelled: check open orders`, undefined, slot)
    }
    const { slots } = this.s
    this.log('stop', slots.length ? `stopped while holding ${slots.map((x) => label(x.pair)).join(', ')}: positions stay open and are NOT watched until the keeper runs again` : 'stopped with nothing held')
    this.save()
  }

  /** Ask for an orderly close of everything, and open nothing more. Ticks keep working it. */
  closeAll(reason: string, urgency: Urgency = 'normal') {
    this.closing = true
    for (const slot of this.s.slots) this.leave(slot, reason, urgency)
    this.save()
  }

  /** A close already under way keeps its orders and its 30-minute clock, unless this one is more urgent. */
  private leave(slot: Slot, reason: string, urgency: Urgency) {
    const now = slot.exit?.urgency ?? (slot.purpose === 'close' ? slot.plan?.urgency : undefined)
    if (now === urgency || now === 'risk') return
    slot.exit = { urgency, reason }
  }

  private rollDay(now: number) {
    const { s } = this
    const today = dayKey(now)
    if (s.day && s.day.key >= today) return
    if (s.day) {
      const { open } = s.day
      this.d.audit.recordDay({ day: s.day.key, at: now, open, close: s.mark, openIndex: open.index, closeIndex: s.mark.index, totalDrawdown: Math.max(0, 1 - s.mark.index / s.risk!.highWater) })
    }
    s.day = { key: today, open: s.mark }
  }

  private act(verdict: RiskVerdict, now: number) {
    const { s } = this
    const { strategy } = this.d.config
    const acting = verdict.action !== 'none' || verdict.close.length > 0
    // Repeated every tick while an exit is being worked: log it once.
    const key = [verdict.action, ...verdict.close.map((c) => `${c.id}:${c.reason}`), ...verdict.breaches.map((b) => b.rule)].join()
    if (verdict.breaches.length && key !== this.lastBreaches)
      this.log(acting ? 'risk' : 'warn', `${verdict.action !== 'none' ? verdict.action : acting ? 'close a pair' : 'noted'}: ${verdict.breaches.map((b) => b.detail).join(' ')}`, { action: verdict.action, close: verdict.close, breaches: verdict.breaches, metrics: verdict.metrics })
    this.lastBreaches = key

    const before = s.risk!.mode
    s.risk = applyVerdict(s.risk!, verdict, now)
    if (s.risk.mode !== before) this.log('mode', `${before} -> ${s.risk.mode}`, { reason: s.risk.modeReason })

    // A stop decided earlier is carried through even if prices have recovered since.
    const all = verdict.action !== 'none' || s.risk.mode !== 'active'
    for (const slot of s.slots) {
      const single = verdict.close.find((c) => c.id === slot.pair.id)
      if (!all && !single) continue
      const reason = single?.reason ?? (verdict.breaches.filter((b) => !b.rule.startsWith('warn_')).map((b) => b.rule).join(', ') || s.risk.modeReason || s.risk.mode)
      if (slot.exit?.urgency !== 'risk' && slot.plan?.urgency !== 'risk')
        for (const coin of [slot.pair.long, slot.pair.short]) s.barred.push({ coin, until: now + strategy.cooldownHours * HOUR })
      this.leave(slot, reason, 'risk')
    }
    s.barred = s.barred.filter((b) => b.until > now)
    // The fall was charged to the pair now leaving: measure the others from here too.
    if (verdict.close.some((c) => c.reason === 'intraday_drawdown')) for (const { pair } of s.slots) pair.pnlAtDayHigh = pair.pnl
  }

  /** A new plan, marked to go through Pear when that is the venue. */
  private newPlan(o: Parameters<typeof createPlan>[0]): ExecutionPlan {
    const plan = createPlan(o)
    return this.d.config.execution.venue === 'pear' && this.d.pear ? withPear(plan) : plan
  }

  /** Whether the account can still be traded directly, for a risk exit Pear will not carry out. */
  private get canSignDirect(): boolean {
    return this.d.ex.kind === 'paper' || Boolean((this.d.ex as { signer?: string }).signer)
  }

  private hooks(slot: Slot, plan: ExecutionPlan, now: number, reason?: string) {
    return {
      ex: this.d.ex, plan, now, reason,
      persist: (p: ExecutionPlan) => { slot.plan = p; this.save() },
      log: (e: AuditEvent) => this.d.audit.log(e),
    }
  }

  /** Move one pair's orders along. Its slot is freed once it is flat. */
  private async work(slot: Slot, now: number): Promise<void> {
    const { s } = this
    const { pair } = slot
    if (slot.exit) {
      if (this.d.planOnly) {
        this.log('decision', `would close ${label(pair)}: ${slot.exit.reason}`, undefined, slot)
        slot.exit = null
        return
      }
      if (slot.plan) {
        const reason = `making way for a close: ${slot.exit.reason}`
        const r = slot.plan.pear && this.d.pear
          ? await cancelPearPlan({ ...this.hooks(slot, slot.plan, now, reason), pear: this.d.pear, positionId: pair.pearPositionId })
          : await cancelPlan(this.hooks(slot, slot.plan, now, reason))
        slot.plan = r.plan
        this.save()
        if (!r.clear) return
      }
      slot.plan = this.newPlan({ pairId: pair.id, reason: slot.exit.reason, urgency: slot.exit.urgency, targets: { [pair.long]: 0, [pair.short]: 0 }, now })
      slot.purpose = 'close'
      slot.exit = null
      this.log('plan', `closing ${label(pair)}: ${slot.plan.reason}`, { urgency: slot.plan.urgency }, slot)
      this.save()
    }
    if (!slot.plan || this.d.planOnly) return

    const { plan, outcome } = await this.advance(slot, now)
    slot.plan = plan
    this.save()
    if (outcome === 'working') return
    // Book the last fills under this pair before letting go of it.
    this.d.audit.recordFills(await this.d.ex.fills(Math.max(s.startedAt, s.cursor - OVERLAP)), this.pairOf)
    if (slot.purpose === 'close' || outcome === 'abandoned') {
      this.d.audit.recordPairClose({ pair, closedAt: now, closeReason: slot.purpose === 'close' ? plan.reason : `${slot.purpose} given up: the orders did not fill` })
      s.slots.splice(s.slots.indexOf(slot), 1)
    } else {
      pair.sizes = { ...plan.targets }
      this.log(slot.purpose === 'open' ? 'pair_open' : 'plan', `${slot.purpose === 'open' ? 'opened' : 'resized'} ${label(pair)}${outcome === 'partial' ? ', smaller than planned because the orders did not all fill' : ''}`, { sizes: pair.sizes }, slot)
      slot.plan = null
      slot.purpose = null
    }
    // Positions changed under our own hand: compare the next reading with a fresh one.
    this.previous = null
    this.save()
  }

  /** One step of the slot's plan, through Pear or order by order. */
  private async advance(slot: Slot, now: number): Promise<{ plan: ExecutionPlan; outcome: ExecutionOutcome }> {
    const plan = slot.plan!
    if (!plan.pear) return tickPlan({ ...this.hooks(slot, plan, now), config: this.d.config.execution })
    if (!this.d.pear) {
      this.log('error', `${label(slot.pair)}: this plan was started through Pear, but no Pear gateway is configured (PEAR_API_KEY). Nothing is sent.`, undefined, slot)
      return { plan, outcome: 'working' }
    }
    const r = await tickPearPlan({ ...this.hooks(slot, plan, now), config: this.d.config.execution, pear: this.d.pear, positionId: slot.pair.pearPositionId })
    if (r.positionId && r.positionId !== slot.pair.pearPositionId) slot.pair.pearPositionId = r.positionId
    // A risk exit must not wait on Pear: after repeated refusals, work it order by order with the keeper's own key.
    if (r.outcome === 'working' && plan.urgency === 'risk' && r.refusals >= PEAR_STUCK && !r.plan.pear?.executionId && !r.plan.pear?.pending) {
      if (this.canSignDirect) {
        this.log('risk', `${label(slot.pair)}: Pear refused the risk exit ${r.refusals} times in a row; closing it directly instead`, { refusals: r.refusals }, slot)
        const { pear: _, ...direct } = r.plan
        return { plan: direct, outcome: 'working' }
      }
      this.log('error', `${label(slot.pair)}: Pear refused the risk exit ${r.refusals} times, and there is no HL_AGENT_KEY to close it directly. Close it by hand.`, { refusals: r.refusals }, slot)
    }
    return { plan: r.plan, outcome: r.outcome }
  }

  /** Whose fill or payment this is when no order of ours says so. No coin is ever in two pairs. */
  private pairOf = (x: { coin: string; at: number }) =>
    this.s.slots.find(({ pair }) => (x.coin === pair.long || x.coin === pair.short) && x.at >= pair.openedAt)?.pair.id

  // ── the cycle ───────────────────────────────────────────────────────────────

  private async cycle(now: number, snapshots: AssetSnapshot[]) {
    const { s } = this
    const { ex, config } = this.d
    const cycle = this.cycleOf(now)
    if (s.cycle === cycle || now % HOUR < config.cycleMinute * 60_000 || now < this.refreshAfter) return

    if (!this.refresh) {
      // Runs in the background, so risk checks go on while requests wait for the rate limit.
      const job: NonNullable<Keeper['refresh']> = { promise: Promise.resolve(), cycle }
      job.promise = refreshRanking({ market: this.history, strategy: config.strategy, risk: config.risk, now, held: s.slots.map((x) => x.pair) })
        .then((r) => { job.result = r }, (e) => { job.error = message(e) })
      this.refresh = job
      return
    }
    const { result, error } = this.refresh
    if (!result && !error) return
    const stale = this.refresh.cycle !== cycle
    this.refresh = null
    if (error) {
      this.log('error', `refresh failed, retrying in ${REFRESH_RETRY / 60_000} minutes: ${error}`)
      this.refreshAfter = now + REFRESH_RETRY
      return
    }
    // The first refresh can run past the hour. Another is quick, since only the newest payment is missing.
    if (stale) return

    const { held: heldNow, ...ranking } = result!
    this.d.audit.saveRanking({ ...ranking, pairs: ranking.pairs.slice(0, RANKING_ROWS) })
    const before = s.risk!.mode
    s.risk = startNewCycle(s.risk!, now)
    if (s.risk.mode !== before) this.log('mode', `${before} -> ${s.risk.mode}`, { reason: 'new UTC day' })

    const account = await ex.account()
    const idle = s.slots.filter((x) => !x.plan && !x.exit)
    const foreign = account.positions.filter((p) => Math.abs(p.size * p.mark) >= 10 && !s.slots.some(({ pair }) => p.coin === pair.long || p.coin === pair.short))
    const decision = await this.choose(ranking, (r) => decide({
      ranking: r, held: idle.map((x) => x.pair), heldNow, busy: s.slots.filter((x) => !idle.includes(x)).map((x) => x.pair), barred: s.barred.map((b) => b.coin),
      account, snapshots, riskState: s.risk!, strategy: config.strategy, risk: config.risk, execution: config.execution,
    }))
    if (foreign.length && decision.open.length) {
      decision.open = []
      decision.note = `The account holds ${foreign.map((p) => p.coin).join(', ')}, which the keeper did not open: close it, or use a separate account. Nothing is opened until then.`
    }
    s.cycle = cycle
    this.log('decision', `${this.d.planOnly ? 'would decide: ' : ''}${decision.note} (${ranking.universe} coins ranked, ${ranking.pairs.length} pairs qualify)`, { ...decision, top: ranking.pairs.slice(0, 5), held: heldNow })
    if (this.d.planOnly) {
      for (const c of decision.close) this.log('decision', `would close ${c.id}: ${c.reason}`)
      for (const o of decision.open) this.log('decision', `would open: ${o.reason}`, { sizes: this.legs(o.target, snapshots) })
      return
    }

    for (const c of decision.close) this.leave(s.slots.find((x) => x.pair.id === c.id)!, c.reason, 'normal')
    for (const r of decision.resize) {
      const slot = s.slots.find((x) => x.pair.id === r.id)!
      slot.plan = this.newPlan({ pairId: r.id, reason: r.reason, urgency: 'normal', targets: this.legs(r.target, snapshots), now })
      slot.purpose = 'resize'
      this.log('plan', `${label(slot.pair)}: ${r.reason}`, undefined, slot)
    }
    for (const o of decision.open) {
      try {
        await this.open(o.candidate, o.target, o.reason, snapshots, account, now)
      } catch (e) {
        this.log('error', `could not open ${label(o.target)}: ${message(e)}. Its slot is tried again next cycle.`)
      }
    }
    this.save()
    for (const slot of [...s.slots]) if (slot.exit || slot.plan) await this.work(slot, now)
  }

  /** Decide, then check the order books of what would be opened. Any pair that is too thin is taken out and the cycle decided again. */
  private async choose(ranking: Ranking, decideWith: (r: Ranking) => CycleDecision): Promise<CycleDecision> {
    let r = ranking
    const fine = new Set<string>()
    const key = (p: { long: string; short: string }) => `${p.long}/${p.short}`
    for (let i = 0; i < BOOK_TRIES; i++) {
      const d = decideWith(r)
      const thin = new Set<string>()
      for (const { target } of d.open) {
        if (fine.has(key(target))) continue
        const problem = await this.bookProblem(target)
        if (!problem) fine.add(key(target))
        else {
          thin.add(key(target))
          this.log('decision', `passed over ${label(target)}: ${problem}`)
        }
      }
      if (!thin.size) return d
      r = { ...r, pairs: r.pairs.filter((p) => !thin.has(key(p))) }
    }
    // Out of tries: act only on what has been checked.
    const d = decideWith(r)
    return { ...d, open: d.open.filter((o) => fine.has(key(o.target))) }
  }

  private async bookProblem(t: PairTarget): Promise<string | null> {
    const { ex, config } = this.d
    const [long, short] = await Promise.all([ex.book(t.long), ex.book(t.short)])
    const r = entryBookCheck({ books: { [t.long]: long, [t.short]: short }, legNotionalUsd: t.legNotionalUsd, maxSpread: config.risk.maxBookSpread, maxSlippage: Math.max(config.risk.maxBookSpread, config.execution.riskSlippage) })
    return r.ok ? null : r.problems.join('; ')
  }

  private legs(target: PairTarget, snapshots: AssetSnapshot[]): Record<string, number> {
    const size = (coin: string) => {
      const a = snapshots.find((x) => x.coin === coin)
      if (!a) throw new Error(`no market data for ${coin}`)
      const z = roundSize(target.legNotionalUsd / a.mark, a.szDecimals)
      if (z * a.mark < 10) throw new Error(`${coin}: ${usd(target.legNotionalUsd)} rounds to less than the exchange's $10 minimum`)
      return z
    }
    return { [target.long]: size(target.long), [target.short]: -size(target.short) }
  }

  private async open(c: PairCandidate, target: PairTarget, reason: string, snapshots: AssetSnapshot[], account: AccountState, now: number): Promise<Slot> {
    const { ex, config } = this.d
    const sizes = this.legs(target, snapshots)
    const asset = (coin: string) => snapshots.find((x) => x.coin === coin)!
    for (const coin of [c.long, c.short]) {
      const leverage = Math.min(config.risk.exchangeLeverage, asset(coin).maxLeverage)
      // Through Pear, Pear's own record of the account's leverage must agree, or it may resize the order.
      if (config.execution.venue === 'pear' && this.d.pear) await this.d.pear.setLeverage(coin, leverage)
      else await ex.setLeverage(coin, leverage)
    }
    const id = `${new Date(now).toISOString().slice(0, 16).replace(':', '')}-${c.long}-${c.short}`
    const pair: HeldPair = {
      id, long: c.long, short: c.short, openedAt: now, sizes, pnl: 0, pnlAtDayHigh: 0,
      entryOiUsd: { [c.long]: asset(c.long).oiUsd, [c.short]: asset(c.short).oiUsd }, equityAtOpen: account.equity, reason,
    }
    const slot: Slot = { pair, plan: this.newPlan({ pairId: id, reason, urgency: 'normal', targets: sizes, now }), purpose: 'open', exit: null }
    this.s.slots.push(slot)
    this.log('plan', `opening ${label(c)} at ${usd(target.legNotionalUsd)} a leg: ${pct(c.expectedApy)} expected APY`, { sizes, candidate: c, reason }, slot)
    this.save()
    return slot
  }

  /** For tests and --once: wait for a background refresh to finish. */
  async settled() {
    await this.refresh?.promise
  }

  /** One line for the console. */
  summary(): string {
    const { risk: r, slots, mark } = this.s
    if (!r) return 'not started'
    const fall = (from: number) => pct(Math.max(0, 1 - r.index / from))
    return `${usd(mark.equity)} · ${slots.length ? slots.map((x) => `${x.pair.long}/${x.pair.short}${x.purpose ? ` (${x.purpose})` : ''}`).join(', ') : 'cash'} · drawdown: from day high ${fall(r.dayHigh)}, day open ${fall(r.dayOpen)}, all-time high ${fall(r.highWater)} · ${r.mode}`
  }
}

const transferId = (t: Transfer) => `${t.hash}:${t.at}:${t.kind}:${t.usd}`
const unrealized = (a: AccountState) => a.positions.reduce((sum, p) => sum + p.unrealizedPnl, 0)
