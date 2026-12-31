/**
 * The per-minute risk checks. Pure functions: they take a state and return a new one.
 *
 * Each tick, in this order:
 *   1. applyFlows      if deposits or withdrawals arrived since the last tick
 *   2. markToMarket    with the equity just read
 *   3. assessRisk      -> verdict
 *   4. applyVerdict    then act on it
 */
import { dayKey } from '../types.ts'
import type { AccountState, AssetSnapshot, Breach, HeldPair, RiskConfig, RiskState, RiskVerdict, Transfer } from '../types.ts'
import { HOURS_PER_YEAR, usd } from './signals.ts'

/** Below this an account is empty for our purposes, and returns computed on it are rounding noise. */
export const MIN_EQUITY_USD = 1
/** A leg this far from its target size, with no order plan running, was changed by something other than us. */
const LEG_TOLERANCE = 0.25
/** Close out when leverage passes this multiple of the limit. Smaller drift is left to the daily resize. */
const LEVERAGE_DRIFT = 1.5
/** Warn when the pair is currently paying more than this. A single hour's rate is no reason to trade. */
const REVERSED_FUNDING_APY = -0.5
/** An equity move bigger than this share of equity that prices do not explain needs a second look. */
const UNEXPLAINED_MOVE = 0.02

export const usableEquity = (equity: number) => Number.isFinite(equity) && equity >= MIN_EQUITY_USD

export function initRiskState(equity: number, now: number): RiskState {
  if (!usableEquity(equity)) throw new Error(`Cannot start risk tracking with equity ${equity}. Fund the account first.`)
  return { units: equity, index: 1, highWater: 1, day: dayKey(now), dayOpen: 1, dayHigh: 1, mode: 'active' }
}

/**
 * Turn deposits and withdrawals into units, so the index does not move.
 * `equityBefore` is what equity would be now without them. The exchange's figure already includes them, so pass
 * `account.equity - (sum of transfers.usd)`, then call markToMarket with `account.equity`.
 */
export function applyFlows(state: RiskState, transfers: Transfer[], equityBefore: number): RiskState {
  const flow = transfers.reduce((sum, t) => sum + t.usd, 0)
  if (flow === 0 || !Number.isFinite(flow)) return state
  // With nothing in the account there is no price to read off, so start new units at the last index.
  const empty = !usableEquity(equityBefore) || !(state.units > 0)
  const units = empty ? flow / state.index : state.units * (1 + flow / equityBefore)
  return { ...state, units: Math.max(0, units) }
}

/** Record the latest equity. An unusable reading leaves the state as it was; assessRisk reports it. */
export function markToMarket(state: RiskState, equity: number, now: number): RiskState {
  if (!usableEquity(equity) || !(state.units > 0)) return state
  const index = equity / state.units
  const day = dayKey(now)
  // The day opens at yesterday's last mark, so a gap over midnight (or while the keeper was down) counts as today's loss.
  const rolled = day > state.day ? { ...state, day, dayOpen: state.index, dayHigh: state.index } : state
  return { ...rolled, index, dayHigh: Math.max(rolled.dayHigh, index), highWater: Math.max(rolled.highWater, index) }
}

/**
 * How much of the change in equity between two readings is NOT explained by price moves and known transfers, as a
 * share of equity. Transfers can show up in equity before they show up in the transfer list (or the other way round),
 * and a partial read can drop a balance; either would look like a drawdown. When this returns true, skip the tick and
 * read again; accept the reading if it persists for a few ticks.
 */
export function suspectReading(input: { previous: AccountState; current: AccountState; snapshots: AssetSnapshot[]; flowsUsd: number }): boolean {
  const { previous, current, snapshots, flowsUsd } = input
  if (!usableEquity(current.equity)) return true
  if (!usableEquity(previous.equity)) return false
  let expected = previous.equity + flowsUsd
  for (const p of previous.positions) {
    const mark = current.positions.find((q) => q.coin === p.coin)?.mark ?? snapshots.find((s) => s.coin === p.coin)?.mark ?? p.mark
    expected += p.size * (mark - p.mark)
  }
  return Math.abs(current.equity - expected) > UNEXPLAINED_MOVE * Math.max(previous.equity, current.equity)
}

/** Rounded, so that a fall of exactly 8% counts as 8% and not 7.9999999999999%. */
const fall = (from: number, to: number) => (from > 0 ? Math.max(0, Math.round((1 - to / from) * 1e9) / 1e9) : 0)
export const totalDrawdown = (s: RiskState) => fall(s.highWater, s.index)

/** What the pair has gained or lost since the account stood at its day high. */
export const sinceDayHigh = (h: HeldPair) => h.pnl - h.pnlAtDayHigh

/**
 * Mark each pair's own P&L, so that a fall can be traced to the pair that caused it. Call after markToMarket.
 * `before` is the risk state before this mark: a new day measures from the last mark of the old one.
 */
export function markPairs(pairs: HeldPair[], account: AccountState, before: RiskState, after: RiskState): HeldPair[] {
  return pairs.map((h) => {
    const pnl = account.positions.filter((p) => p.coin === h.long || p.coin === h.short).reduce((sum, p) => sum + p.unrealizedPnl, 0)
    if (!Number.isFinite(pnl)) return h
    const start = before.day === after.day ? h.pnlAtDayHigh : h.pnl
    return { ...h, pnl, pnlAtDayHigh: after.index >= after.dayHigh ? pnl : start }
  })
}

const SEVERITY = { none: 0, cash: 1, halt: 2 } as const
type Action = keyof typeof SEVERITY
const pct = (x: number) => `${(x * 100).toFixed(1)}%`

/**
 * Check every limit. The most severe action wins and every breach is listed. Breaches whose rule starts with `warn_`
 * are for the log only: read `action`, not `breaches.length`, to decide whether to act.
 *
 * Keep passing a pair until its close has finished: verdicts come back every tick until then, so a restart picks the
 * exit up again. With nothing held, only something that tightens the current mode is returned.
 */
export function assessRisk(input: {
  /** Already marked to `account.equity`. */
  state: RiskState
  account: AccountState
  held: HeldPair[]
  snapshots: AssetSnapshot[]
  risk: RiskConfig
  /** Ids of pairs whose orders are being worked, so sizes are expected to be off target. */
  working: Set<string>
}): RiskVerdict {
  const { state, account, held, snapshots, risk, working } = input
  const breaches: Breach[] = []
  const close = new Map<string, string>()
  let action: Action = 'none'
  const breach = (severity: Action, rule: string, value: number, limit: number, detail: string) => {
    breaches.push({ rule, value, limit, detail })
    if (SEVERITY[severity] > SEVERITY[action]) action = severity
  }

  const dailyDrawdown = fall(state.dayOpen, state.index)
  const intradayDrawdown = fall(state.dayHigh, state.index)
  const total = totalDrawdown(state)
  if (!usableEquity(account.equity)) {
    // Not a 100% loss: more likely a failed read or an emptied account. Closing on it could dump a healthy pair.
    breach('none', 'warn_bad_data', account.equity, MIN_EQUITY_USD, `Equity read as ${account.equity}. Risk limits cannot be checked until it reads correctly.`)
    return { action, close: [], breaches, metrics: { equity: account.equity, index: state.index, dailyDrawdown, intradayDrawdown, totalDrawdown: total, marginRatio: NaN, grossLeverage: NaN } }
  }

  if (total >= risk.totalDrawdown)
    breach('halt', 'total_drawdown', total, risk.totalDrawdown, `Down ${pct(total)} from the all-time high.`)
  if (dailyDrawdown >= risk.dailyDrawdown)
    breach('cash', 'daily_drawdown', dailyDrawdown, risk.dailyDrawdown, `Down ${pct(dailyDrawdown)} since the day opened.`)
  if (intradayDrawdown >= risk.intradayDrawdown) {
    const worst = [...held].sort((a, b) => sinceDayHigh(a) - sinceDayHigh(b))[0]
    breach('none', 'intraday_drawdown', intradayDrawdown, risk.intradayDrawdown, `Down ${pct(intradayDrawdown)} from today's high.${worst ? ` Most of it is long ${worst.long} / short ${worst.short}.` : ''}`)
    if (worst) close.set(worst.id, 'intraday_drawdown')
  }

  const notional = account.positions.reduce((sum, p) => sum + Math.abs(p.size * p.mark), 0)
  const grossLeverage = notional / account.equity
  const marginRatio = account.maintenanceMargin / account.equity
  if (!Number.isFinite(marginRatio) || !Number.isFinite(grossLeverage))
    breach('none', 'warn_bad_data', NaN, 0, 'A position price or the maintenance margin did not read as a number, so leverage limits cannot be checked.')
  if (marginRatio >= risk.maxMarginRatio)
    breach('cash', 'margin_ratio', marginRatio, risk.maxMarginRatio, `Maintenance margin is ${pct(marginRatio)} of equity; liquidation is at 100%.`)
  if (grossLeverage >= risk.maxGrossLeverage * LEVERAGE_DRIFT)
    breach('cash', 'gross_leverage', grossLeverage, risk.maxGrossLeverage * LEVERAGE_DRIFT, `Positions are ${grossLeverage.toFixed(2)}x equity against a limit of ${risk.maxGrossLeverage}x.`)

  for (const pair of held) {
    const leave = (rule: string, value: number, limit: number, detail: string) => {
      breach('none', rule, value, limit, detail)
      close.set(pair.id, rule)
    }
    for (const coin of [pair.long, pair.short]) {
      const target = pair.sizes[coin] ?? 0
      const size = account.positions.find((p) => p.coin === coin)?.size ?? 0
      if (!working.has(pair.id) && target !== 0 && !(Math.abs(size / target - 1) <= LEG_TOLERANCE))
        leave('leg_mismatch', size, target, `${coin} is ${size}, expected ${target}: liquidated, auto-deleveraged or traded by hand. The other leg is not hedged.`)

      const s = snapshots.find((x) => x.coin === coin)
      if (!s) {
        breach('none', 'warn_no_snapshot', 0, 0, `No market data for ${coin}, so its open interest cannot be checked.`)
        continue
      }
      if (s.delisted) leave('delisted', 1, 0, `${coin} has been delisted.`)
      const entryOi = pair.entryOiUsd[coin]
      if (entryOi && entryOi > 0) {
        const drop = 1 - s.oiUsd / entryOi
        if (drop >= risk.oiCollapse)
          leave('oi_collapse', drop, risk.oiCollapse, `${coin} open interest fell ${pct(drop)} since entry, from ${usd(entryOi)} to ${usd(s.oiUsd)}.`)
      }
    }
    const rate = (coin: string) => snapshots.find((s) => s.coin === coin)?.fundingHourly ?? NaN
    const apy = (rate(pair.short) - rate(pair.long)) * HOURS_PER_YEAR
    if (apy <= REVERSED_FUNDING_APY)
      breach('none', 'warn_funding_reversed', apy, REVERSED_FUNDING_APY, `Long ${pair.long} / short ${pair.short} is currently paying ${pct(-apy)} a year. The next cycle decides whether to leave.`)
  }
  for (const p of account.positions) {
    if (!held.some((h) => p.coin === h.long || p.coin === h.short) && Math.abs(p.size * p.mark) >= 10)
      breach('none', 'warn_unknown_position', p.size, 0, `${p.coin} position of ${p.size} is not part of a held pair.`)
  }

  // Read through a function: TypeScript does not see that breach() assigned `action`.
  const worst = (): Action => action
  let result = worst()
  if (!held.length) {
    const mode = { active: SEVERITY.none, cash: SEVERITY.cash, halted: SEVERITY.halt }[state.mode]
    if (SEVERITY[result] <= mode) result = 'none'
  }
  return { action: result, close: [...close].map(([id, reason]) => ({ id, reason })), breaches, metrics: { equity: account.equity, index: state.index, dailyDrawdown, intradayDrawdown, totalDrawdown: total, marginRatio, grossLeverage } }
}

export function applyVerdict(state: RiskState, verdict: RiskVerdict, now: number): RiskState {
  const reason = verdict.breaches.filter((b) => !b.rule.startsWith('warn_')).map((b) => b.detail).join(' ')
  switch (verdict.action) {
    case 'none':
      // An intraday fall has been acted on by closing a pair. Measure from here, or the next pair would go on the next tick.
      // The day's open stays, so the daily limit still counts the whole loss.
      return verdict.close.some((c) => c.reason === 'intraday_drawdown') ? { ...state, dayHigh: state.index } : state
    case 'cash':
      return state.mode === 'active' ? { ...state, mode: 'cash', modeReason: reason, modeSince: now } : state
    case 'halt':
      return state.mode === 'halted' ? state : { ...state, mode: 'halted', modeReason: reason, modeSince: now }
  }
}

/** Call at the start of each cycle. A halt stays; so does a stop from earlier the same UTC day, whose loss still counts. */
export function startNewCycle(state: RiskState, now: number): RiskState {
  if (state.mode !== 'cash' || (state.modeSince !== undefined && dayKey(state.modeSince) >= dayKey(now))) return state
  const { modeReason: _r, modeSince: _s, ...rest } = state
  return { ...rest, mode: 'active' }
}

/** A person lifts a halt. All drawdowns restart from here, otherwise the next tick would halt again. */
export function resume(state: RiskState, now: number): RiskState {
  if (state.mode !== 'halted') return state
  const { modeReason: _r, modeSince: _s, ...rest } = state
  return { ...rest, mode: 'active', highWater: state.index, day: dayKey(now), dayOpen: state.index, dayHigh: state.index }
}

/** Whether new pairs may be opened. */
export function canOpen(state: RiskState): { ok: true } | { ok: false; reason: string } {
  if (state.mode === 'halted') return { ok: false, reason: `halted until a person resumes: ${state.modeReason ?? 'no reason recorded'}` }
  if (state.mode === 'cash') return { ok: false, reason: `in cash until the next UTC day: ${state.modeReason ?? 'no reason recorded'}` }
  return { ok: true }
}
