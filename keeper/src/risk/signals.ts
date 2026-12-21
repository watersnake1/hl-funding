/** The refresh: load every tradable coin's funding and prices, and rank the pairs. */
import { DAY, HOUR } from '../types.ts'
import type { AssetSnapshot, Candle, FundingPoint, MarketData, PairCandidate, Ranking, RiskConfig, StrategyConfig } from '../types.ts'

export const HOURS_PER_YEAR = 24 * 365
/**
 * Funding above 100% APY is not expected to last (the backtest's 378% became 88%), so it earns no extra credit.
 * It also stops one extreme pair from flattening every other funding score.
 */
export const MAX_EXPECTED_APY = 1
/** Daily. The calmest pairs still gap, so no pair is treated as steadier than this. */
export const MIN_SPREAD_VOL = 0.01
const CONCURRENCY = 4
/** Ranking on less than this share of the universe could pick a pair only because better ones failed to load. */
const MAX_FAILED_SHARE = 0.2

export interface CoinHistory { coin: string; funding: FundingPoint[]; candles: Candle[] }

/** One coin's history on a fixed grid of hours and days ending now, so any two coins line up by date. */
export interface CoinSeries {
  coin: string
  /** Running totals: rateSum[i] is the sum of rates over the first i hours of the window. */
  rateSum: Float64Array
  rateCount: Float64Array
  firstHour: number
  /** Close-to-close daily returns; NaN on days without one. */
  returns: Float64Array
}

export type HeldCoins = { id: string; long: string; short: string }

export interface RankResult {
  pairs: PairCandidate[]
  excluded: { coin: string; reason: string }[]
  /** Coins that were ranked. */
  universe: number
  /** Current numbers for each held pair by id, even when it no longer passes the entry filters. Null when its data is missing. */
  held: Record<string, PairCandidate | null>
}

/** Why this coin cannot be traded, or null. `slack` below 1 lowers the liquidity floors, for judging a coin already held. */
export function coinProblem(s: AssetSnapshot, risk: RiskConfig, slack = 1): string | null {
  if (s.delisted) return 'delisted'
  if (s.isolatedOnly) return 'isolated margin only'
  if (!(s.mark > 0)) return 'no price'
  if (!(s.oiUsd >= risk.minOiUsd * slack)) return `open interest ${usd(s.oiUsd)} is under ${usd(risk.minOiUsd * slack)}`
  if (!(s.dayVolumeUsd >= risk.minDayVolumeUsd * slack)) return `24h volume ${usd(s.dayVolumeUsd)} is under ${usd(risk.minDayVolumeUsd * slack)}`
  return null
}

export const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n).toLocaleString('en-US')}`)

/** Put a history on the grid, or say why it is not good enough to use. */
export function toSeries(h: CoinHistory, strategy: StrategyConfig, now: number): CoinSeries | string {
  const hours = strategy.lookbackDays * 24
  const endHour = Math.floor(now / HOUR)
  const rates = new Float64Array(hours).fill(NaN)
  for (const p of h.funding) {
    const i = Math.round(p.t / HOUR) - (endHour - hours) - 1 // payments are stamped a few ms after the hour
    if (i >= 0 && i < hours && Number.isFinite(p.rate)) rates[i] = p.rate
  }
  const rateSum = new Float64Array(hours + 1)
  const rateCount = new Float64Array(hours + 1)
  let firstHour = hours
  for (let i = 0; i < hours; i++) {
    const r = rates[i]!
    const ok = !Number.isNaN(r)
    if (ok && firstHour === hours) firstHour = i
    rateSum[i + 1] = rateSum[i]! + (ok ? r : 0)
    rateCount[i + 1] = rateCount[i]! + (ok ? 1 : 0)
  }

  const today = Math.floor(now / DAY)
  const closes = new Float64Array(strategy.lookbackDays).fill(NaN)
  for (const c of h.candles) {
    const i = Math.floor(c.t / DAY) - (today - strategy.lookbackDays) // today's unfinished candle falls outside
    if (i >= 0 && i < closes.length && c.c > 0) closes[i] = c.c
  }
  const days = closes.filter((c) => !Number.isNaN(c)).length
  if (days < strategy.minHistoryDays) return `only ${days} days of prices, needs ${strategy.minHistoryDays}`

  const paid = (from: number) => rateCount[hours]! - rateCount[Math.max(0, hours - from)]!
  if (paid(24) < 20 || paid(24 * 7) < 24 * 7 * 0.95 || rateCount[hours]! < strategy.minHistoryDays * 24 * 0.95)
    return `funding history has gaps (${paid(24)} of the last 24 hours, ${rateCount[hours]} in all)`

  const returns = new Float64Array(closes.length - 1)
  for (let i = 1; i < closes.length; i++) returns[i - 1] = closes[i]! / closes[i - 1]! - 1
  return { coin: h.coin, rateSum, rateCount, firstHour, returns }
}

/** Annualized mean funding rate over the window's hours from `from` to the end. */
function apy(s: CoinSeries, from: number): number {
  const end = s.rateSum.length - 1
  return ((s.rateSum[end]! - s.rateSum[from]!) / (s.rateCount[end]! - s.rateCount[from]!)) * HOURS_PER_YEAR
}

/** Correlation and spread volatility over the days both coins have a return. */
export function comovement(a: Float64Array, b: Float64Array): { days: number; correlation: number; spreadVol: number } {
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!, y = b[i]!
    if (Number.isNaN(x) || Number.isNaN(y)) continue
    n++; sa += x; sb += y; saa += x * x; sbb += y * y; sab += x * y
  }
  if (n < 3) return { days: n, correlation: 0, spreadVol: NaN }
  const va = saa - (sa * sa) / n, vb = sbb - (sb * sb) / n, cov = sab - (sa * sb) / n
  const denominator = Math.sqrt(va * vb)
  return {
    days: n,
    correlation: denominator > 1e-12 ? Math.max(-1, Math.min(1, cov / denominator)) : 0, // a price that never moves hedges nothing
    spreadVol: Math.sqrt(Math.max(0, va + vb - 2 * cov) / (n - 1)),
  }
}

type Unscored = Omit<PairCandidate, 'score'> & { days: number }

function measure(long: CoinSeries, short: CoinSeries): Unscored {
  const end = long.rateSum.length - 1
  const start = Math.max(long.firstHour, short.firstHour) // compare a new listing only over the hours both coins existed
  const gap = (hours: number) => {
    const from = Math.max(start, end - hours)
    return apy(short, from) - apy(long, from)
  }
  const apy30d = gap(end), apy7d = gap(24 * 7), apy24h = gap(24)
  const { days, correlation, spreadVol } = comovement(long.returns, short.returns)
  return {
    long: long.coin, short: short.coin, apy30d, apy7d, apy24h,
    expectedApy: Math.min(apy30d, apy7d, apy24h, MAX_EXPECTED_APY),
    correlation, spreadVol, days,
  }
}

/** Funding per unit of price risk between the legs. Well-hedged pairs have low spread volatility, so correlation counts through it. */
function withScore({ days: _, ...p }: Unscored): PairCandidate {
  return { ...p, score: p.expectedApy / Math.max(p.spreadVol, MIN_SPREAD_VOL) }
}

/** Current numbers for one named pair, whether or not it passes the entry filters. */
export const evaluatePair = (long: CoinSeries, short: CoinSeries): PairCandidate => withScore(measure(long, short))

export function rankSeries(series: CoinSeries[], strategy: StrategyConfig): PairCandidate[] {
  const found: Unscored[] = []
  for (let i = 0; i < series.length; i++) {
    for (let j = i + 1; j < series.length; j++) {
      const a = series[i]!, b = series[j]!
      const yesterday = a.rateSum.length - 1 - 24 // all three windows must agree on the direction, so any one can pick it
      const p = apy(b, yesterday) >= apy(a, yesterday) ? measure(a, b) : measure(b, a)
      if (Math.min(p.apy30d, p.apy7d, p.apy24h) < strategy.minApy) continue
      if (p.days < strategy.minHistoryDays - 1 || p.correlation < strategy.minCorrelation || !(p.spreadVol <= strategy.maxSpreadVol)) continue
      found.push(p)
    }
  }
  return found.map(withScore).sort((a, b) => b.score - a.score || b.expectedApy - a.expectedApy)
}

/** Rank from histories already in memory. Coins of held pairs are measured even if they fail the entry filters. */
export function rankPairs(input: {
  histories: CoinHistory[]
  snapshots: AssetSnapshot[]
  strategy: StrategyConfig
  risk: RiskConfig
  now: number
  held?: HeldCoins[]
}): RankResult {
  const { strategy, risk, now, held = [] } = input
  const heldCoins = new Set(held.flatMap((h) => [h.long, h.short]))
  const history = new Map(input.histories.map((h) => [h.coin, h]))
  const excluded: { coin: string; reason: string }[] = []
  const series: CoinSeries[] = []
  const heldSeries = new Map<string, CoinSeries>()
  for (const snapshot of input.snapshots) {
    const { coin } = snapshot
    const problem = entryProblem(snapshot, risk)
    const isHeld = heldCoins.has(coin)
    if (problem) excluded.push({ coin, reason: problem })
    if (problem && !isHeld) continue
    const h = history.get(coin)
    const s = h ? toSeries(h, strategy, now) : 'history did not load'
    if (typeof s === 'string') {
      if (!problem) excluded.push({ coin, reason: s })
      continue
    }
    if (isHeld) heldSeries.set(coin, s)
    if (!problem) series.push(s)
  }
  const measured = held.map((h): [string, PairCandidate | null] => {
    const long = heldSeries.get(h.long), short = heldSeries.get(h.short)
    return [h.id, long && short ? evaluatePair(long, short) : null]
  })
  return { pairs: rankSeries(series, strategy), excluded, universe: series.length, held: Object.fromEntries(measured) }
}

/** coinProblem, plus what matters only when opening. */
export function entryProblem(s: AssetSnapshot, risk: RiskConfig): string | null {
  return coinProblem(s, risk) ?? (s.atOiCap ? 'at the open interest cap' : null)
}

/**
 * Refresh everything and rank. Held pairs are always loaded and measured, and come back in `.held`
 * (null when the data did not load) to pass to decide().
 */
export async function refreshRanking(input: {
  market: MarketData
  strategy: StrategyConfig
  risk: RiskConfig
  now: number
  held?: HeldCoins[]
  onProgress?: (done: number, total: number, coin: string) => void
}): Promise<Ranking & { held: RankResult['held'] }> {
  const { market, strategy, risk, now, held = [], onProgress } = input
  const heldCoins = new Set(held.flatMap((h) => [h.long, h.short]))
  const snapshots = await market.snapshots()
  if (snapshots.length === 0) throw new Error('The exchange returned no markets, so nothing can be ranked.')

  // Filter on the snapshot first: each coin's history costs rate limit.
  const wanted = snapshots.filter((s) => !entryProblem(s, risk) || heldCoins.has(s.coin))
  const queue = wanted.map((s) => s.coin)
  const start = now - (strategy.lookbackDays + 1) * DAY
  const histories: CoinHistory[] = []
  const failures = new Map<string, string>()
  let done = 0
  const worker = async () => {
    for (let coin = queue.shift(); coin !== undefined; coin = queue.shift()) {
      try {
        const funding = await market.fundingHistory(coin, start, now, true)
        const candles = await market.dailyCandles(coin, start, now)
        histories.push({ coin, funding, candles })
      } catch (e) {
        failures.set(coin, `history failed to load: ${e instanceof Error ? e.message : String(e)}`)
      }
      onProgress?.(++done, wanted.length, coin)
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  if (failures.size > Math.max(1, wanted.length * MAX_FAILED_SHARE)) {
    const [coin, reason] = [...failures][0]!
    throw new Error(`History failed to load for ${failures.size} of ${wanted.length} coins (first: ${coin}, ${reason}). Not ranking on partial data.`)
  }

  const r = rankPairs({ histories, snapshots, strategy, risk, now, held })
  return {
    at: now,
    pairs: r.pairs,
    excluded: r.excluded.map((x) => ({ coin: x.coin, reason: (x.reason === 'history did not load' && failures.get(x.coin)) || x.reason })),
    universe: r.universe,
    oiUsd: Object.fromEntries(wanted.map((s) => [s.coin, s.oiUsd])),
    held: r.held,
  }
}
