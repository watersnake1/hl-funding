/**
 * The keeper's control loop, one tick at a time. Each tick, in this order:
 *   1. read the account, book deposits/withdrawals, fills and funding, and mark performance;
 *   2. check risk. A breach replaces whatever is being worked with an exit;
 *   3. otherwise work the open limit orders;
 *   4. with nothing being worked, run the daily cycle if today's has not run.
 * State is saved before orders go out, and positions always come from the exchange, so a restart resumes.
 */
import type { AuditLog } from './audit.ts'
import { cancelPlan, createPlan, tickPlan } from './exec/executor.ts'
import { roundSize } from './exchange/hyperliquid.ts'
import { applyFlows, applyVerdict, assessRisk, canOpen, initRiskState, markToMarket, recordEntry, startNewCycle, suspectReading, usableEquity } from './risk/engine.ts'
import { decideDaily, entryBookCheck, MIN_LEG_USD, openProblem, pickReplacement, sizePair } from './risk/portfolio.ts'
import { refreshRanking } from './risk/signals.ts'
import { dayKey, DAY } from './types.ts'
import type {
  AccountState, AssetSnapshot, AuditEvent, Exchange, ExecutionPlan, HeldPair, KeeperConfig,
  PairCandidate, PortfolioDecision, Ranking, RiskState, RiskVerdict, Transfer,
} from './types.ts'

type DailyRanking = Ranking & { held: PairCandidate | null }

/** What to do once nothing is being worked. */
type Next =
  | { kind: 'open'; candidate: PairCandidate; reason: string; tries: number }
  /** After an intraday stop: the best pair without these coins. */
  | { kind: 'replace'; exclude: string[]; tries: number }

interface Mark { equity: number; unrealized: number; index: number }

export interface KeeperState {
  version: 1
  risk: RiskState | null
  held: HeldPair | null
  plan: ExecutionPlan | null
  purpose: 'open' | 'close' | 'resize' | null
  /** A close that has been decided. The plan in progress is cancelled first. */
  exit: { urgency: 'normal' | 'risk'; reason: string } | null
  next: Next | null
  ranking: Ranking | null
  /** UTC day whose daily cycle has completed. */
  cycleDay: string | null
  day: { key: string; open: Mark } | null
  /** The last accepted reading. */
  mark: Mark
  /** Fills, funding and transfers up to here have been booked. */
  cursor: number
  /** Nothing older than this is the keeper's business. */
  startedAt: number
}

export const emptyState = (now: number): KeeperState => ({
  version: 1, risk: null, held: null, plan: null, purpose: null, exit: null, next: null, ranking: null, cycleDay: null, day: null, mark: { equity: 0, unrealized: 0, index: 1 }, cursor: now, startedAt: now,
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
}

/** Re-read this far back each time, since fills and transfers can be listed late. Duplicates are dropped by id. */
const OVERLAP = 15 * 60_000
/** Ticks an unexplained jump in equity must persist before it is believed. */
const SUSPECT_TICKS = 3
const REFRESH_RETRY = 10 * 60_000
const MAX_RESULT_AGE = 3 * 3_600_000
const EQUITY_EVERY = 5 * 60_000
/** Pairs whose order books are looked at before giving up for the day. */
const BOOK_TRIES = 8
const OPEN_TRIES = 5

const usd = (x: number) => `$${x.toFixed(2)}`
const pct = (x: number) => `${(x * 100).toFixed(2)}%`
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

export class Keeper {
  readonly s: KeeperState
  private readonly now: () => number
  private previous: AccountState | null = null
  private suspect = 0
  private refresh: { promise: Promise<void>; heldId?: string; result?: DailyRanking; error?: string } | null = null
  private refreshAfter = 0
  private lastEquityRow = 0
  private lastBreaches = ''

  constructor(private readonly d: KeeperDeps) {
    this.s = d.state
    this.now = d.now ?? Date.now
  }

  private log(kind: AuditEvent['kind'], reason: string, data?: Record<string, unknown>) {
    const { held, plan } = this.s
    this.d.audit.log({ at: this.now(), kind, reason, ...(held && { pairId: held.id }), ...(plan && { planId: plan.id }), ...(data && { data }) })
  }

  private save = () => this.d.save(this.s)

  /** True while something should be looked at again soon rather than on the next regular tick. */
  get refreshing() {
    return this.refresh !== null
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
    s.risk = markToMarket(applyFlows(s.risk, moved, account.equity - flowsUsd), account.equity, now)
    s.mark = { equity: account.equity, unrealized: unrealized(account), index: s.risk.index }
    s.cursor = now
    // Saved at once: replaying these transfers after a crash would count them as units twice or not at all.
    this.save()

    // ── risk ──
    const verdict = assessRisk({ state: s.risk, account, held: s.held, snapshots, risk: config.risk, planActive: s.plan !== null || s.exit !== null })
    this.act(verdict, now)
    if (now - this.lastEquityRow >= EQUITY_EVERY || verdict.action !== 'none') {
      this.d.audit.recordEquity({ at: now, metrics: verdict.metrics, positions: account.positions })
      this.lastEquityRow = now
    }
    this.save()

    // ── orders ──
    if (await this.work(now)) return

    // ── decisions ──
    if (s.next && !this.d.planOnly) await this.openNext(now)
    else await this.daily(now, account, snapshots)
    this.save()
  }

  /** Cancel resting orders so nothing fills while the keeper is not watching. The plan resumes on restart. */
  async stop(): Promise<void> {
    if (this.s.plan && !this.d.planOnly) {
      const r = await cancelPlan(this.hooks(this.s.plan, this.now(), 'keeper stopping'))
      this.s.plan = r.plan
      if (!r.clear) this.log('warn', 'stopped before the exchange confirmed that every order is cancelled: check open orders')
    }
    this.log('stop', this.s.held ? `stopped while holding long ${this.s.held.long} / short ${this.s.held.short}: positions stay open and are NOT watched until the keeper runs again` : 'stopped with no pair held')
    this.save()
  }

  /** Ask for an orderly close. `run` keeps working it. */
  requestExit(reason: string, urgency: 'normal' | 'risk' = 'normal') {
    this.s.next = null
    if (this.s.held) this.s.exit = { urgency, reason }
    this.save()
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
    const key = verdict.breaches.map((b) => b.rule).join()
    if (verdict.breaches.length && (key !== this.lastBreaches || verdict.action !== 'none'))
      this.log(verdict.action === 'none' ? 'warn' : 'risk', `${verdict.action === 'none' ? 'noted' : verdict.action}: ${verdict.breaches.map((b) => b.detail).join(' ')}`, { action: verdict.action, breaches: verdict.breaches, metrics: verdict.metrics })
    this.lastBreaches = key

    const leaving = s.exit?.urgency === 'risk' || (s.purpose === 'close' && s.plan?.urgency === 'risk')
    if (verdict.action === 'none') {
      // A stop decided earlier must be carried through even if prices have recovered since.
      if (s.held && s.risk!.mode !== 'active' && !leaving) s.exit = { urgency: 'risk', reason: s.risk!.modeReason ?? s.risk!.mode }
      return
    }
    if (verdict.action === 'rebalance' && leaving) return
    const before = s.risk!.mode
    s.risk = applyVerdict(s.risk!, verdict, now)
    if (s.risk.mode !== before) this.log('mode', `${before} -> ${s.risk.mode}`, { reason: s.risk.modeReason })
    s.next = verdict.action === 'rebalance' && s.held ? { kind: 'replace', exclude: [s.held.long, s.held.short], tries: 0 } : null
    if (s.held && !leaving) s.exit = { urgency: 'risk', reason: verdict.breaches.filter((b) => !b.rule.startsWith('warn_')).map((b) => b.rule).join(', ') }
  }

  private hooks(plan: ExecutionPlan, now: number, reason?: string) {
    return {
      ex: this.d.ex, plan, now, reason,
      persist: (p: ExecutionPlan) => { this.s.plan = p; this.save() },
      log: (e: AuditEvent) => this.d.audit.log(e),
    }
  }

  /** Returns true while a plan or an exit still has work to do. */
  private async work(now: number): Promise<boolean> {
    const { s } = this
    if (s.exit) {
      if (this.d.planOnly) {
        this.log('decision', `would close long ${s.held?.long} / short ${s.held?.short}: ${s.exit.reason}`)
        s.exit = null
        return true
      }
      if (s.plan) {
        const r = await cancelPlan(this.hooks(s.plan, now, `making way for a close: ${s.exit.reason}`))
        s.plan = r.plan
        this.save()
        if (!r.clear) return true
      }
      const held = s.held
      s.plan = held && createPlan({ pairId: held.id, reason: s.exit.reason, urgency: s.exit.urgency, targets: { [held.long]: 0, [held.short]: 0 }, now })
      s.purpose = held && 'close'
      s.exit = null
      if (s.plan) this.log('plan', `closing long ${held!.long} / short ${held!.short}: ${s.plan.reason}`, { urgency: s.plan.urgency })
      this.save()
    }
    if (!s.plan) return false

    const { plan, outcome } = await tickPlan({ ...this.hooks(s.plan, now), config: this.d.config.execution })
    s.plan = plan
    if (outcome === 'working') {
      this.save()
      return true
    }
    const held = s.held!
    const flat = s.purpose === 'close' || outcome === 'abandoned'
    // Book the last fills under this pair before letting go of it.
    this.d.audit.recordFills(await this.d.ex.fills(Math.max(s.startedAt, s.cursor - OVERLAP)), this.pairOf)
    if (flat) {
      const reason = s.purpose === 'close' ? plan.reason : `${s.purpose} given up: the orders did not fill`
      this.d.audit.recordPairClose({ pair: held, closedAt: now, closeReason: reason })
      s.held = null
    } else {
      held.sizes = { ...plan.targets }
      this.log(s.purpose === 'open' ? 'pair_open' : 'plan', `${s.purpose === 'open' ? 'opened' : 'resized'} long ${held.long} / short ${held.short}${outcome === 'partial' ? ', smaller than planned because the orders did not all fill' : ''}`, { sizes: held.sizes })
    }
    s.plan = null
    s.purpose = null
    // The books of the account changed under our own hand: compare the next reading with a fresh one.
    this.previous = null
    this.save()
    return false
  }

  /** Whose fill or payment this is when no order of ours says so. */
  private pairOf = (x: { coin: string; at: number }) => {
    const { held } = this.s
    return held && (x.coin === held.long || x.coin === held.short) && x.at >= held.openedAt ? held.id : undefined
  }

  // ── opening ─────────────────────────────────────────────────────────────────

  private async openNext(now: number) {
    const { s } = this
    const { ex, config } = this.d
    const next = s.next!
    try {
      const [snapshots, account] = [await ex.snapshots(), await ex.account()]
      const common = { account, snapshots, riskState: s.risk!, strategy: config.strategy, risk: config.risk, now }
      const foreign = account.positions.filter((p) => Math.abs(p.size * p.mark) >= 10)
      if (foreign.length) return this.giveUp(`the account holds ${foreign.map((p) => p.coin).join(', ')}, which the keeper did not open: close it, or use a separate account`)
      const allowed = canOpen(s.risk!, now)
      if (!allowed.ok) return this.giveUp(allowed.reason)
      const ranking = s.ranking
      if (!ranking) return this.giveUp('there is no ranking to choose from')

      if (next.kind === 'open') {
        const { candidate } = next
        const size = sizePair({ candidate, equity: account.equity, riskState: s.risk!, snapshots, risk: config.risk })
        const problem = openProblem({ candidate, ranking, snapshots, strategy: config.strategy, risk: config.risk })
          ?? (size.legNotionalUsd < MIN_LEG_USD ? `size ${usd(size.legNotionalUsd)} a leg is too small` : null)
          ?? (await this.bookProblem(candidate, size.legNotionalUsd))
        if (!problem) return await this.open(candidate, size.legNotionalUsd, next.reason, snapshots, account, now)
        this.log('decision', `long ${candidate.long} / short ${candidate.short} no longer qualifies: ${problem}`)
        // Not simply excluded by coin: another pair may use one of these legs.
        s.ranking = { ...ranking, pairs: ranking.pairs.filter((p) => p.long !== candidate.long || p.short !== candidate.short) }
      }
      const exclude = next.kind === 'replace' ? next.exclude : []
      const decision = await this.choose((r) => pickReplacement({ ...common, ranking: r, exclude }), s.ranking!)
      if (decision.action !== 'enter') return this.giveUp(decision.reason)
      this.log('decision', decision.reason, { ...decision })
      await this.open(decision.candidate, decision.target.legNotionalUsd, decision.reason, snapshots, account, now)
    } catch (e) {
      if (++next.tries >= OPEN_TRIES) return this.giveUp(`opening failed ${next.tries} times: ${message(e)}`)
      this.log('error', `could not open a pair, will retry: ${message(e)}`)
    }
  }

  private giveUp(reason: string) {
    this.s.next = null
    this.log('decision', `staying in cash: ${reason}`)
  }

  /** Decide, then check the chosen pair's order books. If they are too thin, decide again without that pair. */
  private async choose(decide: (r: Ranking) => PortfolioDecision, ranking: Ranking): Promise<PortfolioDecision> {
    let r = ranking
    for (let i = 0; i < BOOK_TRIES; i++) {
      const d = decide(r)
      if (d.action !== 'enter' && d.action !== 'rotate') return d
      const problem = await this.bookProblem(d.candidate, d.target.legNotionalUsd)
      if (!problem) return d
      this.log('decision', `passed over long ${d.target.long} / short ${d.target.short}: ${problem}`)
      r = { ...r, pairs: r.pairs.filter((p) => p.long !== d.target.long || p.short !== d.target.short) }
    }
    return decide({ ...r, pairs: [] })
  }

  private async bookProblem(c: PairCandidate, legNotionalUsd: number): Promise<string | null> {
    const { ex, config } = this.d
    const [long, short] = await Promise.all([ex.book(c.long), ex.book(c.short)])
    const r = entryBookCheck({ books: { [c.long]: long, [c.short]: short }, legNotionalUsd, maxSpread: config.risk.maxBookSpread, maxSlippage: Math.max(config.risk.maxBookSpread, config.execution.riskSlippage) })
    return r.ok ? null : r.problems.join('; ')
  }

  private legs(target: { long: string; short: string; legNotionalUsd: number }, snapshots: AssetSnapshot[]): Record<string, number> {
    const size = (coin: string) => {
      const a = snapshots.find((x) => x.coin === coin)
      if (!a) throw new Error(`no market data for ${coin}`)
      const z = roundSize(target.legNotionalUsd / a.mark, a.szDecimals)
      if (z * a.mark < 10) throw new Error(`${coin}: ${usd(target.legNotionalUsd)} rounds to less than the exchange's $10 minimum`)
      return z
    }
    return { [target.long]: size(target.long), [target.short]: -size(target.short) }
  }

  private async open(c: PairCandidate, legNotionalUsd: number, reason: string, snapshots: AssetSnapshot[], account: AccountState, now: number) {
    const { s } = this
    const { ex, config } = this.d
    const sizes = this.legs({ long: c.long, short: c.short, legNotionalUsd }, snapshots)
    const asset = (coin: string) => snapshots.find((x) => x.coin === coin)!
    for (const coin of [c.long, c.short]) await ex.setLeverage(coin, Math.min(config.risk.exchangeLeverage, asset(coin).maxLeverage))
    const id = `${new Date(now).toISOString().slice(0, 16).replace(':', '')}-${c.long}-${c.short}`
    s.held = { id, long: c.long, short: c.short, openedAt: now, sizes, entryOiUsd: { [c.long]: asset(c.long).oiUsd, [c.short]: asset(c.short).oiUsd }, equityAtOpen: account.equity, reason }
    s.plan = createPlan({ pairId: id, reason, urgency: 'normal', targets: sizes, now })
    s.purpose = 'open'
    s.next = null
    s.risk = recordEntry(s.risk!, now)
    this.log('plan', `opening long ${c.long} / short ${c.short} at ${usd(legNotionalUsd)} a leg`, { sizes, candidate: c })
    this.save()
    await this.work(now)
  }

  // ── the daily cycle ─────────────────────────────────────────────────────────

  private async daily(now: number, account: AccountState, snapshots: AssetSnapshot[]) {
    const { s } = this
    const { ex, config } = this.d
    const today = dayKey(now)
    if (s.cycleDay === today || now % DAY < config.cycleMinute * 60_000 || now < this.refreshAfter) return

    if (!this.refresh) {
      // Runs in the background, so risk checks go on while hundreds of requests wait for the rate limit.
      const job: NonNullable<Keeper['refresh']> = { promise: Promise.resolve(), heldId: s.held?.id }
      job.promise = refreshRanking({ market: ex, strategy: config.strategy, risk: config.risk, now, held: s.held })
        .then((r) => { job.result = r }, (e) => { job.error = message(e) })
      this.refresh = job
      return
    }
    const { result, error, heldId } = this.refresh
    if (error) {
      this.log('error', `daily refresh failed, retrying in ${REFRESH_RETRY / 60_000} minutes: ${error}`)
      this.refresh = null
      this.refreshAfter = now + REFRESH_RETRY
      return
    }
    if (!result) return
    this.refresh = null
    // Started yesterday, left waiting behind a long order, or made before the held pair was opened: do it again.
    if (dayKey(result.at) !== today || now - result.at > MAX_RESULT_AGE || (s.held && s.held.id !== heldId)) return

    const { held: heldNow, ...ranking } = result
    s.ranking = ranking
    this.d.audit.saveRanking(ranking)
    this.log('ranking', `${ranking.universe} coins ranked, ${ranking.pairs.length} pairs qualify`, { top: ranking.pairs.slice(0, 5), held: heldNow })
    const before = s.risk!.mode
    s.risk = startNewCycle(s.risk!, now)
    if (s.risk.mode !== before) this.log('mode', `${before} -> ${s.risk.mode}`, { reason: 'new daily cycle' })

    const decision = await this.choose(
      (r) => decideDaily({ ranking: r, held: s.held, heldNow, account, snapshots, riskState: s.risk!, strategy: config.strategy, risk: config.risk, execution: config.execution, now }),
      ranking,
    )
    s.cycleDay = today
    this.log('decision', `${this.d.planOnly ? 'would decide: ' : ''}${decision.reason}`, { ...decision })
    if (this.d.planOnly) {
      if ('target' in decision) this.log('decision', 'sizes it would trade', { sizes: this.legs(decision.target, snapshots) })
      return
    }
    switch (decision.action) {
      case 'hold':
        return
      case 'cash':
        if (s.held) s.exit = { urgency: 'normal', reason: decision.reason }
        break
      case 'resize': {
        const sizes = this.legs(decision.target, snapshots)
        s.plan = createPlan({ pairId: s.held!.id, reason: decision.reason, urgency: 'normal', targets: sizes, now })
        s.purpose = 'resize'
        break
      }
      case 'rotate':
        s.exit = { urgency: 'normal', reason: decision.reason }
        s.next = { kind: 'open', candidate: decision.candidate, reason: decision.reason, tries: 0 }
        break
      case 'enter':
        s.next = { kind: 'open', candidate: decision.candidate, reason: decision.reason, tries: 0 }
    }
    this.save()
    if (s.exit || s.plan) await this.work(now)
    if (s.next && !s.exit && !s.plan) await this.openNext(now)
  }

  /** For tests and --once: wait for a background refresh to finish. */
  async settled() {
    await this.refresh?.promise
  }

  /** One line for the console. */
  summary(): string {
    const { s } = this
    const r = s.risk
    if (!r) return 'not started'
    const fall = (from: number) => pct(Math.max(0, 1 - r.index / from))
    return `${usd(s.mark.equity)} · ${s.held ? `long ${s.held.long} / short ${s.held.short}` : 'cash'}${s.plan ? ` · ${s.purpose} in progress` : ''} · drawdown: from day high ${fall(r.dayHigh)}, day open ${fall(r.dayOpen)}, all-time high ${fall(r.highWater)} · ${r.mode}`
  }
}

const transferId = (t: Transfer) => `${t.hash}:${t.at}:${t.kind}:${t.usd}`
const unrealized = (a: AccountState) => a.positions.reduce((sum, p) => sum + p.unrealizedPnl, 0)
