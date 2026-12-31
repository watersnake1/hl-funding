/** What to hold and how much. Pure functions: nothing here talks to the exchange. */
import { platformFee } from '../exec/executor.ts'
import type {
  AccountState, AssetSnapshot, Book, ExecutionConfig, CycleDecision, HeldPair, PairCandidate, Ranking, RiskConfig, RiskState, StrategyConfig,
} from '../types.ts'
import { canOpen, totalDrawdown, usableEquity } from './engine.ts'
import { HOURS_PER_YEAR, MIN_SPREAD_VOL, coinProblem, entryProblem, usd } from './signals.ts'

/** Hyperliquid refuses orders under $10; the rest is room for lot rounding and price moves. */
export const MIN_LEG_USD = 15
/** A held coin is only dropped for liquidity below this share of the entry floor, so one hovering at the floor is not traded in and out. */
const HELD_LIQUIDITY_SLACK = 0.5

const pct = (x: number) => `${(x * 100).toFixed(1)}%`
const name = (p: { long: string; short: string }) => `long ${p.long} / short ${p.short}`

export type SizeLimit = 'gross_leverage' | 'spread_volatility' | 'open_interest' | 'volume' | 'drawdown_derisk'

/** The largest leg every limit allows, for one of `maxPairs` equal pairs. `limits` names the one that bound, plus drawdown_derisk when the size was halved. */
export function sizePair(input: {
  candidate: Pick<PairCandidate, 'long' | 'short' | 'spreadVol'>
  equity: number
  riskState: RiskState
  snapshots: AssetSnapshot[]
  risk: RiskConfig
  maxPairs: number
  /** False for a pair already held: only new positions are halved. */
  derisk?: boolean
}): { legNotionalUsd: number; limits: SizeLimit[] } {
  const { candidate, equity, riskState, snapshots, risk, maxPairs, derisk = true } = input
  const legs = [candidate.long, candidate.short].map((coin) => snapshots.find((s) => s.coin === coin))
  if (!usableEquity(equity)) return { legNotionalUsd: 0, limits: [] }
  const smallest = (key: 'oiUsd' | 'dayVolumeUsd') => Math.min(...legs.map((s) => s?.[key] ?? 0))
  const vol = Math.max(candidate.spreadVol, MIN_SPREAD_VOL)
  const caps: [SizeLimit, number][] = [
    ['gross_leverage', (equity * (1 - risk.vaultReserve) * risk.maxGrossLeverage) / 2 / maxPairs],
    ['spread_volatility', (equity * risk.dailyDrawdown) / (risk.volStressSigmas * vol * Math.sqrt(maxPairs))],
    ['open_interest', risk.maxShareOfOi * smallest('oiUsd')],
    ['volume', risk.maxShareOfVolume * smallest('dayVolumeUsd')],
  ]
  let [limit, leg] = caps[0]!
  for (const [name, cap] of caps) {
    if (!Number.isFinite(cap)) return { legNotionalUsd: 0, limits: [name] } // a limit that cannot be computed allows nothing
    if (cap < leg) [limit, leg] = [name, cap]
  }
  if (derisk && totalDrawdown(riskState) >= risk.deriskDrawdown) return { legNotionalUsd: leg / 2, limits: [limit, 'drawdown_derisk'] }
  return { legNotionalUsd: leg, limits: [limit] }
}

/** Expected cost of one fill as a fraction of notional: orders start as maker, but assume half end up crossing the widest spread allowed. */
const fillCost = (risk: RiskConfig, execution: ExecutionConfig) => (execution.makerFee + execution.takerFee + risk.maxBookSpread / 2) / 2 + platformFee(execution)

/** A rotation closes both old legs and opens both new ones, even when a coin is shared. */
export function switchingCost(heldLegUsd: number, newLegUsd: number, risk: RiskConfig, execution: ExecutionConfig): number {
  return (2 * heldLegUsd + 2 * newLegUsd) * fillCost(risk, execution)
}

/** Why a ranked pair should not be opened at this moment, or null. The ranking can be hours old. */
export function openProblem(input: { candidate: PairCandidate; ranking: Ranking; snapshots: AssetSnapshot[]; strategy: StrategyConfig; risk: RiskConfig }): string | null {
  const { candidate, ranking, snapshots, strategy, risk } = input
  const long = snapshots.find((s) => s.coin === candidate.long), short = snapshots.find((s) => s.coin === candidate.short)
  if (!long || !short) return 'no market data for a leg'
  for (const s of [long, short]) {
    const problem = entryProblem(s, risk)
    if (problem) return `${s.coin}: ${problem}`
    const before = ranking.oiUsd[s.coin]
    if (before && 1 - s.oiUsd / before >= risk.oiCollapse) return `${s.coin}: open interest fell from ${usd(before)} to ${usd(s.oiUsd)} since the ranking`
  }
  const apy = (short.fundingHourly - long.fundingHourly) * HOURS_PER_YEAR
  if (!(apy >= strategy.minApy)) return `current funding is ${pct(apy)}, under the ${pct(strategy.minApy)} floor`
  return null
}

interface Choice { candidate: PairCandidate; legNotionalUsd: number; limits: SizeLimit[] }

const describe = ({ candidate: c, legNotionalUsd, limits }: Choice) =>
  `${name(c)}: expected ${pct(c.expectedApy)} APY (30d ${pct(c.apy30d)}, 7d ${pct(c.apy7d)}, 24h ${pct(c.apy24h)}), spread moves ${pct(c.spreadVol)} a day, ${usd(legNotionalUsd)} a leg, limited by ${limits.join(' and ')}`

/** Why a held pair should be left now, regardless of what else is on offer. */
export function heldProblem(input: { held: HeldPair; heldNow: PairCandidate | null; snapshots: AssetSnapshot[]; strategy: StrategyConfig; risk: RiskConfig }): string | null {
  const { held, heldNow, snapshots, strategy, risk } = input
  for (const coin of [held.long, held.short]) {
    const s = snapshots.find((x) => x.coin === coin)
    if (!s) return `${coin} is no longer listed`
    const problem = coinProblem(s, risk, HELD_LIQUIDITY_SLACK)
    if (problem) return `${coin}: ${problem}`
    const entry = held.entryOiUsd[coin]
    if (entry && 1 - s.oiUsd / entry >= risk.oiCollapse) return `${coin}: open interest fell from ${usd(entry)} to ${usd(s.oiUsd)} since entry`
  }
  if (heldNow && heldNow.expectedApy < strategy.exitApy) return `expected funding fell to ${pct(heldNow.expectedApy)} APY, under the ${pct(strategy.exitApy)} exit floor`
  return null
}

/**
 * One cycle's decisions. Call startNewCycle on the risk state first.
 *
 * Pairs whose orders are still being worked are given as `busy`: they keep their slot and coins and are left alone.
 * A pair closed here frees its slot for the next cycle, so replacements are always chosen on fresh numbers.
 */
export function decide(input: {
  ranking: Ranking
  /** Pairs at rest. */
  held: HeldPair[]
  /** refreshRanking's `.held`: current numbers by pair id, null when they did not load. */
  heldNow: Record<string, PairCandidate | null>
  busy: HeldPair[]
  /** Coins that may not be opened, such as those of a pair a risk limit just closed. */
  barred: string[]
  account: AccountState
  snapshots: AssetSnapshot[]
  riskState: RiskState
  strategy: StrategyConfig
  risk: RiskConfig
  execution: ExecutionConfig
}): CycleDecision {
  const { ranking, held, heldNow, busy, barred, account, snapshots, riskState, strategy, risk, execution } = input
  const out: CycleDecision = { close: [], resize: [], open: [], note: '' }
  if (!usableEquity(account.equity)) return { ...out, note: `Equity read as ${account.equity}, so nothing can be sized. Leaving things as they are.` }
  const allowed = canOpen(riskState)
  if (!allowed.ok) return { ...out, close: held.map((h) => ({ id: h.id, reason: allowed.reason })), note: `Nothing is opened: ${allowed.reason}.` }

  const legsOf = (h: HeldPair) => [h.long, h.short].map((coin) => {
    const p = account.positions.find((x) => x.coin === coin)
    return p ? Math.abs(p.size * p.mark) : 0
  }) as [number, number]
  const stay: HeldPair[] = []
  for (const h of held) {
    const problem = legsOf(h).some((leg) => !(leg >= 10)) ? 'one of its legs is missing' : heldProblem({ held: h, heldNow: heldNow[h.id] ?? null, snapshots, strategy, risk })
    if (problem) out.close.push({ id: h.id, reason: problem })
    else stay.push(h)
  }

  const coins = (pairs: HeldPair[]) => pairs.flatMap((h) => [h.long, h.short])
  const closing = held.filter((h) => !stay.includes(h))
  const taken = new Set([...barred, ...coins(busy), ...coins(closing)])
  let skipped = ''
  /** Best-scored pair free of these coins that can be opened now and passes `accept`. */
  const best = (avoid: Set<string>, accept: (c: Choice) => boolean = () => true): Choice | null => {
    for (const candidate of ranking.pairs) {
      if (avoid.has(candidate.long) || avoid.has(candidate.short)) continue
      const size = sizePair({ candidate, equity: account.equity, riskState, snapshots, risk, maxPairs: strategy.maxPairs })
      const choice = { candidate, ...size }
      if (!accept(choice)) continue
      const why = openProblem({ candidate, ranking, snapshots, strategy, risk }) ?? (size.legNotionalUsd < MIN_LEG_USD ? `size ${usd(size.legNotionalUsd)} a leg is under the exchange minimum (${size.limits.join(', ')})` : null)
      if (!why) return choice
      skipped ||= ` Best passed over was ${name(candidate)}: ${why}.`
    }
    return null
  }

  // ── fill free slots ──
  const slots = strategy.maxPairs - stay.length - busy.length - closing.length
  const used = new Set([...taken, ...coins(stay)])
  for (let i = 0; i < slots; i++) {
    const choice = best(used)
    if (!choice) break
    const { long, short } = choice.candidate
    used.add(long).add(short)
    out.open.push({ target: { long, short, legNotionalUsd: choice.legNotionalUsd }, candidate: choice.candidate, reason: `Enter ${describe(choice)}.` })
  }

  // ── swap out the weakest pair, if something better needs its slot or one of its coins ──
  // Dollars over the horizon, on the size each pair would really have.
  const income = (apy: number, leg: number) => (apy * leg * strategy.rotationHorizonDays) / 365
  const weakest = stay.filter((h) => heldNow[h.id]).sort((a, b) => heldNow[a.id]!.expectedApy - heldNow[b.id]!.expectedApy)[0]
  if (weakest && !out.open.length) {
    const now = heldNow[weakest.id]!
    const [a, b] = legsOf(weakest)
    const leg = (a + b) / 2
    const gain = (c: Choice) => income(c.candidate.expectedApy, c.legNotionalUsd) - income(now.expectedApy, leg)
    const hurdle = (c: Choice) => strategy.rotationCostMultiple * switchingCost(leg, c.legNotionalUsd, risk, execution)
    const choice = best(new Set([...taken, ...coins(stay.filter((h) => h !== weakest))]), (c) =>
      !(c.candidate.long === weakest.long && c.candidate.short === weakest.short) && c.candidate.score > now.score && gain(c) > hurdle(c))
    if (choice) {
      out.close.push({ id: weakest.id, reason: `better pair: ${name(choice.candidate)} is expected to earn $${gain(choice).toFixed(2)} more over ${strategy.rotationHorizonDays} days, against a hurdle of $${hurdle(choice).toFixed(2)}` })
      stay.splice(stay.indexOf(weakest), 1)
    }
  }

  // ── keep sizes right ──
  for (const h of stay) {
    const now = heldNow[h.id]
    if (!now) continue
    const legs = legsOf(h)
    const size = sizePair({ candidate: now, equity: account.equity, riskState, snapshots, risk, maxPairs: strategy.maxPairs, derisk: false })
    const want = size.legNotionalUsd
    if (want < MIN_LEG_USD) {
      out.close.push({ id: h.id, reason: `the largest size allowed now is ${usd(want)} a leg (${size.limits.join(', ')})` })
      continue
    }
    const off = Math.max(...legs.map((leg) => Math.abs(leg / want - 1)))
    const growing = (legs[0] + legs[1]) / 2 < want
    const blocked = growing && (totalDrawdown(riskState) >= risk.deriskDrawdown || snapshots.some((s) => (s.coin === h.long || s.coin === h.short) && s.atOiCap))
    if (off > strategy.resizeBand && Math.max(...legs.map((leg) => Math.abs(leg - want))) >= MIN_LEG_USD && !blocked)
      out.resize.push({ id: h.id, target: { long: h.long, short: h.short, legNotionalUsd: want }, reason: `resize from ${usd(legs[0])} long and ${usd(legs[1])} short to ${usd(want)} a leg, limited by ${size.limits.join(' and ')}` })
  }
  out.note = `${stay.length + busy.length} of ${strategy.maxPairs} pairs kept, ${out.open.length} opened, ${out.close.length} closed.${out.open.length < slots ? ` No further pair qualifies.${skipped}` : ''}`
  return out
}

/**
 * Can this size go in, and come back out, without paying up? Both sides of both books are checked, because the
 * position has to be closed later, probably in a worse market.
 */
export function entryBookCheck(input: { books: Record<string, Book>; legNotionalUsd: number; maxSpread: number; maxSlippage: number }): { ok: boolean; problems: string[] } {
  const problems: string[] = []
  for (const [coin, book] of Object.entries(input.books)) {
    const bid = book.bids[0]?.px, ask = book.asks[0]?.px
    if (!bid || !ask || !(ask > bid)) {
      problems.push(`${coin}: the order book is empty on one side`)
      continue
    }
    const mid = (bid + ask) / 2
    const spread = (ask - bid) / mid
    if (!(spread <= input.maxSpread)) problems.push(`${coin}: spread is ${pct2(spread)}, over ${pct2(input.maxSpread)}`)
    for (const [side, levels] of [['bids', book.bids], ['asks', book.asks]] as const) {
      const depth = levels.filter((l) => Math.abs(l.px / mid - 1) <= input.maxSlippage).reduce((sum, l) => sum + l.px * l.sz, 0)
      if (!(depth >= input.legNotionalUsd)) problems.push(`${coin}: ${usd(depth)} of ${side} within ${pct2(input.maxSlippage)} of mid, needs ${usd(input.legNotionalUsd)}`)
    }
  }
  if (Object.keys(input.books).length < 2) problems.push('both order books are needed')
  return { ok: problems.length === 0, problems }
}
const pct2 = (x: number) => `${(x * 100).toFixed(2)}%`
