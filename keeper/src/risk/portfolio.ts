/** What to hold and how much. Pure functions: nothing here talks to the exchange. */
import { DAY } from '../types.ts'
import type {
  AccountState, AssetSnapshot, Book, ExecutionConfig, HeldPair, PairCandidate, PortfolioDecision, Ranking, RiskConfig, RiskState, StrategyConfig,
} from '../types.ts'
import { canOpen, totalDrawdown, usableEquity } from './engine.ts'
import { HOURS_PER_YEAR, coinProblem, entryProblem, usd } from './signals.ts'

/** Hyperliquid refuses orders under $10; the rest is room for lot rounding and price moves. */
export const MIN_LEG_USD = 15
/** A held coin is only dropped for liquidity below this share of the entry floor, so one hovering at the floor is not traded in and out. */
const HELD_LIQUIDITY_SLACK = 0.5
/** The calmest pairs still gap; without a floor their size would be unlimited by volatility. */
const MIN_SPREAD_VOL = 0.01
/** A ranking older than this missed a daily cycle. */
const MAX_RANKING_AGE = 1.5 * DAY

const pct = (x: number) => `${(x * 100).toFixed(1)}%`
const name = (p: { long: string; short: string }) => `long ${p.long} / short ${p.short}`

export type SizeLimit = 'gross_leverage' | 'spread_volatility' | 'open_interest' | 'volume' | 'drawdown_derisk'

/** The largest leg every limit allows. `limits` names the one that bound, plus drawdown_derisk when the size was halved. */
export function sizePair(input: {
  candidate: Pick<PairCandidate, 'long' | 'short' | 'spreadVol'>
  equity: number
  riskState: RiskState
  snapshots: AssetSnapshot[]
  risk: RiskConfig
  /** False for a pair already held: only new positions are halved. */
  derisk?: boolean
}): { legNotionalUsd: number; limits: SizeLimit[] } {
  const { candidate, equity, riskState, snapshots, risk, derisk = true } = input
  const legs = [candidate.long, candidate.short].map((coin) => snapshots.find((s) => s.coin === coin))
  if (!usableEquity(equity)) return { legNotionalUsd: 0, limits: [] }
  const smallest = (key: 'oiUsd' | 'dayVolumeUsd') => Math.min(...legs.map((s) => s?.[key] ?? 0))
  const vol = Math.max(candidate.spreadVol, MIN_SPREAD_VOL)
  const caps: [SizeLimit, number][] = [
    ['gross_leverage', (equity * risk.maxGrossLeverage) / 2],
    ['spread_volatility', (equity * risk.dailyDrawdown) / (risk.volStressSigmas * vol)],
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

/** Cost of one fill as a fraction of notional, assuming the worst entry the book check allows: taker fee and half the widest spread. */
const fillCost = (risk: RiskConfig, execution: ExecutionConfig) => execution.takerFee + risk.maxBookSpread / 2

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
type Skipped = { pair: string; why: string }

/** Best-scored pair that can be opened now and also passes `accept`. */
function choose(
  input: { ranking: Ranking; account: AccountState; snapshots: AssetSnapshot[]; riskState: RiskState; strategy: StrategyConfig; risk: RiskConfig },
  accept: (c: Choice) => boolean,
): { choice: Choice | null; skipped: Skipped[] } {
  const skipped: Skipped[] = []
  for (const candidate of input.ranking.pairs) {
    const size = sizePair({ candidate, equity: input.account.equity, riskState: input.riskState, snapshots: input.snapshots, risk: input.risk })
    const choice = { candidate, ...size }
    if (!accept(choice)) continue
    const why = openProblem({ ...input, candidate }) ?? (size.legNotionalUsd < MIN_LEG_USD ? `size ${usd(size.legNotionalUsd)} a leg is under the exchange minimum (${size.limits.join(', ')})` : null)
    if (!why) return { choice, skipped }
    skipped.push({ pair: name(candidate), why })
  }
  return { choice: null, skipped }
}

const describe = ({ candidate: c, legNotionalUsd, limits }: Choice) =>
  `${name(c)}: expected ${pct(c.expectedApy)} APY (30d ${pct(c.apy30d)}, 7d ${pct(c.apy7d)}, 24h ${pct(c.apy24h)}), correlation ${c.correlation.toFixed(2)}, ${usd(legNotionalUsd)} a leg, limited by ${limits.join(' and ')}`
const target = ({ candidate: c, legNotionalUsd }: Choice) => ({ long: c.long, short: c.short, legNotionalUsd })
const nothing = (skipped: Skipped[]) =>
  skipped.length ? `No ranked pair can be opened now. Best was ${skipped[0]!.pair}: ${skipped[0]!.why}.` : 'No pair qualifies.'

/** Why the held pair should be left today, regardless of what else is on offer. */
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
  if (heldNow && heldNow.apy24h < strategy.minApy) return `funding over the last 24 hours was ${pct(heldNow.apy24h)} APY, under the ${pct(strategy.minApy)} floor`
  return null
}

/**
 * The once-a-day decision. Call startNewCycle on the risk state first.
 * `heldNow` is refreshRanking's `.held`: today's numbers for the held pair, or null if they did not load.
 */
export function decideDaily(input: {
  ranking: Ranking
  held: HeldPair | null
  heldNow: PairCandidate | null
  account: AccountState
  snapshots: AssetSnapshot[]
  riskState: RiskState
  strategy: StrategyConfig
  risk: RiskConfig
  execution: ExecutionConfig
  now: number
}): PortfolioDecision {
  const { held, heldNow, account, snapshots, riskState, strategy, risk, execution, now } = input
  if (!usableEquity(account.equity)) return { action: 'hold', reason: `Equity read as ${account.equity}, so nothing can be sized. Leaving things as they are.` }
  const open = canOpen(riskState, now)
  if (riskState.mode !== 'active') return { action: 'cash', reason: `No positions: ${open.ok ? riskState.mode : open.reason}.` }

  if (!held) {
    if (!open.ok) return { action: 'cash', reason: `Staying in cash: ${open.reason}.` }
    const { choice, skipped } = choose(input, () => true)
    if (!choice) return { action: 'cash', reason: nothing(skipped) }
    return { action: 'enter', target: target(choice), candidate: choice.candidate, reason: `Enter ${describe(choice)}.` }
  }

  const samePair = (c: PairCandidate) => c.long === held.long && c.short === held.short
  const legs = [held.long, held.short].map((coin) => {
    const p = account.positions.find((x) => x.coin === coin)
    return p ? Math.abs(p.size * p.mark) : 0
  })
  const problem = legs.some((usd) => !(usd >= 10)) ? 'one of its legs is missing' : heldProblem({ held, heldNow, snapshots, strategy, risk })
  if (problem) {
    const { choice, skipped } = open.ok ? choose(input, (c) => !samePair(c.candidate)) : { choice: null, skipped: [] }
    if (choice) return { action: 'rotate', target: target(choice), candidate: choice.candidate, reason: `Leave ${name(held)} because ${problem}. Enter ${describe(choice)}.` }
    return { action: 'cash', reason: `Leave ${name(held)} because ${problem}. ${open.ok ? nothing(skipped) : `No replacement: ${open.reason}.`}` }
  }
  if (!heldNow) return { action: 'hold', reason: `No fresh history for ${name(held)}, so it cannot be compared with alternatives today. Risk limits still apply.` }

  const heldLeg = (legs[0]! + legs[1]!) / 2
  // Dollars over the horizon, on the size each pair would really have.
  const income = (apy: number, leg: number) => (apy * leg * strategy.rotationHorizonDays) / 365
  const gain = (c: Choice) => income(c.candidate.expectedApy, c.legNotionalUsd) - income(heldNow.expectedApy, heldLeg)
  const hurdle = (c: Choice) => strategy.rotationCostMultiple * switchingCost(heldLeg, c.legNotionalUsd, risk, execution)
  if (open.ok) {
    const { choice } = choose(input, (c) => !samePair(c.candidate) && c.candidate.score > heldNow.score && gain(c) > hurdle(c))
    if (choice)
      return {
        action: 'rotate', target: target(choice), candidate: choice.candidate,
        reason: `Rotate from ${name(held)} (expected ${pct(heldNow.expectedApy)} APY) to ${describe(choice)}. Extra funding over ${strategy.rotationHorizonDays} days is $${gain(choice).toFixed(2)}, against a hurdle of $${hurdle(choice).toFixed(2)}.`,
      }
  }

  const size = sizePair({ candidate: heldNow, equity: account.equity, riskState, snapshots, risk, derisk: false })
  const want = size.legNotionalUsd
  if (want < MIN_LEG_USD) return { action: 'cash', reason: `Leave ${name(held)}: the largest size allowed now is ${usd(want)} a leg (${size.limits.join(', ')}).` }
  const off = Math.max(...legs.map((usd) => Math.abs(usd / want - 1)))
  const growing = heldLeg < want
  const blocked = !growing ? null
    : totalDrawdown(riskState) >= risk.deriskDrawdown ? 'positions are not increased in a drawdown'
    : snapshots.some((s) => (s.coin === held.long || s.coin === held.short) && s.atOiCap) ? 'a leg is at its open interest cap'
    : null
  if (off > strategy.resizeBand && Math.max(...legs.map((usd) => Math.abs(usd - want))) >= MIN_LEG_USD && !blocked)
    return { action: 'resize', target: { long: held.long, short: held.short, legNotionalUsd: want }, reason: `Resize ${name(held)} from ${usd(legs[0]!)} long and ${usd(legs[1]!)} short to ${usd(want)} a leg, limited by ${size.limits.join(' and ')}.` }
  return {
    action: 'hold',
    reason: `Hold ${name(held)}: expected ${pct(heldNow.expectedApy)} APY, and ${open.ok ? 'no other pair earns enough more to cover the cost of switching' : open.reason}${blocked && off > strategy.resizeBand ? `. Not resized: ${blocked}` : ''}.`,
  }
}

/**
 * After a risk verdict of 'rebalance': the best pair without a coin from the pair that broke the limit.
 * Give it `held` while that pair is still open and it answers 'rotate'; without, 'enter'.
 */
export function pickReplacement(input: {
  /** From the last daily refresh. Each pair is checked again against `snapshots`. */
  ranking: Ranking
  exclude: string[]
  held?: HeldPair | null
  account: AccountState
  snapshots: AssetSnapshot[]
  riskState: RiskState
  strategy: StrategyConfig
  risk: RiskConfig
  now: number
}): PortfolioDecision {
  const { ranking, exclude, held, account, riskState, now } = input
  const open = canOpen(riskState, now)
  if (!open.ok) return { action: 'cash', reason: `No replacement: ${open.reason}.` }
  if (!usableEquity(account.equity)) return { action: 'cash', reason: `No replacement: equity read as ${account.equity}.` }
  if (now - ranking.at > MAX_RANKING_AGE) return { action: 'cash', reason: 'No replacement: the last ranking is more than a day and a half old.' }
  const { choice, skipped } = choose(input, (c) => !exclude.includes(c.candidate.long) && !exclude.includes(c.candidate.short))
  if (!choice) return { action: 'cash', reason: `No replacement. ${nothing(skipped)}` }
  return { action: held ? 'rotate' : 'enter', target: target(choice), candidate: choice.candidate, reason: `Replacement: ${describe(choice)}.` }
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
