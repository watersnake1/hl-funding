/**
 * Replays the risk and portfolio functions the keeper runs over the downloaded history in ../backtest/data/raw.
 * A sanity check of the limits, not a search for the most profitable ones: it is one history.
 *
 *   npx tsx src/risk/replay.ts
 *
 * What it cannot show:
 *  - Open interest: no history exists, so every coin gets unlimited OI and no OI rule (floor, cap, share, collapse) is tested.
 *    Isolated-only status and maximum leverage are today's values.
 *  - Order fills: every fill is taker fee + 0.05% at the hour's price, 0.10% more on a risk exit, one hour after the trigger.
 *  - Intraday moves: prices are checked hourly. Coins without hourly candles follow open, then the nearer of low and high,
 *    then the other, then close, evenly over the day. The share of held days affected is reported.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { DAY, HOUR } from '../types.ts'
import type { AccountState, AssetSnapshot, Candle, ExecutionConfig, FundingPoint, HeldPair, PairCandidate, PairTarget, Ranking, RiskConfig, StrategyConfig } from '../types.ts'
import { riskDefaults, strategyDefaults } from './config.ts'
import { applyVerdict, assessRisk, canOpen, initRiskState, markToMarket, recordEntry, resume, startNewCycle } from './engine.ts'
import { decideDaily, pickReplacement } from './portfolio.ts'
import { evaluatePair, rankPairs, toSeries } from './signals.ts'
import type { CoinHistory, RankResult } from './signals.ts'

const RAW = new URL('../../../backtest/data/raw/', import.meta.url)
const END = Date.UTC(2026, 11, 18)
const DAYS = 210
const START = END - DAYS * DAY
const START_EQUITY = 10_000
const UNLIMITED_OI = 1e12
const SLIPPAGE = 0.0005 // the widest half-spread the book check accepts
const RISK_SLIPPAGE = 0.001
const EXECUTION: ExecutionConfig = { repriceMs: 0, riskRepriceMs: 0, maxEntryAttempts: 0, crossSlippage: 0, riskSlippage: 0, makerFee: 0.00015, takerFee: 0.00045 }

interface Coin {
  coin: string
  maxLeverage: number
  isolatedOnly: boolean
  funding: FundingPoint[]
  candles: Candle[]
  /** Candle by day number, for speed. */
  byDay: (Candle | undefined)[]
  /** Funding rate paid at the end of hour h. */
  rate: Float64Array
  /** Price at the start of hour h, and the low and high within it. NaN where not trading. */
  px: Float64Array
  low: Float64Array
  high: Float64Array
  hourly: boolean
}

const readGz = (file: string) => JSON.parse(gunzipSync(readFileSync(new URL(file, RAW))).toString())

function load(): Map<string, Coin> {
  const isolated = new Set<string>()
  for (const a of readGz('meta.json.gz')[0].universe) if (a.onlyIsolated) isolated.add(a.name)
  const coins = new Map<string, Coin>()
  for (const file of readdirSync(RAW)) {
    if (!file.endsWith('.json.gz') || file.includes('.1h.') || file === 'meta.json.gz') continue
    const raw = readGz(file)
    if (raw.candles.length < 2 || !raw.funding.length) continue
    const candles: Candle[] = raw.candles.map(([t, o, h, l, c, v]: (string | number)[]) => ({ t: +t!, o: +o!, h: +h!, l: +l!, c: +c!, volumeUsd: +v! * +c! }))
    const funding: FundingPoint[] = raw.funding.map(([t, rate]: [number, string]) => ({ t, rate: +rate }))
    const grid = () => new Float64Array(DAYS * 24 + 1).fill(NaN)
    const coin: Coin = { coin: raw.coin, maxLeverage: raw.maxLeverage, isolatedOnly: isolated.has(raw.coin), funding, candles, byDay: [], rate: grid(), px: grid(), low: grid(), high: grid(), hourly: false }
    for (const f of funding) {
      const h = Math.round((f.t - START) / HOUR) - 1
      if (h >= 0) coin.rate[h] = f.rate
    }
    for (const c of candles) {
      const d = Math.round((c.t - START) / DAY)
      coin.byDay[d] = c
      if (d < DAYS) approximate(coin, d, c)
      else coin.px[d * 24] = c.o
    }
    const hourly = `${encodeURIComponent(raw.coin)}.1h.json.gz`
    if (existsSync(new URL(hourly, RAW))) {
      coin.hourly = true
      for (const [t, o, h, l] of readGz(hourly)) {
        const k = Math.round((t - START) / HOUR)
        if (k >= 0 && k < coin.px.length) { coin.px[k] = +o; coin.high[k] = +h; coin.low[k] = +l }
      }
    }
    coins.set(coin.coin, coin)
  }
  return coins
}

function approximate(coin: Coin, d: number, c: Candle) {
  const [first, second] = c.o - c.l < c.h - c.o ? [c.l, c.h] : [c.h, c.l]
  const turns = [c.o, first, second, c.c]
  const at = (h: number) => {
    const leg = Math.min(2, Math.floor(h / 8))
    return turns[leg]! + ((turns[leg + 1]! - turns[leg]!) * (h - leg * 8)) / 8
  }
  for (let h = 0; h < 24; h++) {
    coin.px[d * 24 + h] = at(h)
    coin.low[d * 24 + h] = Math.min(at(h), at(h + 1))
    coin.high[d * 24 + h] = Math.max(at(h), at(h + 1))
  }
}

interface Scenario {
  name: string
  days: number
  strategy: StrategyConfig
  risk: RiskConfig
  /** Check each hour at the long's low with the short's high, which overstates losses because the legs move together. */
  worstCase?: boolean
  /** A person resumes this many days after a halt. Default: never. */
  resumeAfterDays?: number
  /** Start this many days later. */
  offset?: number
}

interface Result {
  ret: number; maxDrawdown: number; intraday: number; daily: number; total: number; other: number
  cash: number; funding: number; price: number; costs: number; pairs: number; approximated: number; haltedOn: string; bound: string
}

const ranked = new Map<string, RankResult>()
const windowStart = (rows: { t: number }[], from: number, to: number) => {
  let lo = 0, hi = rows.length
  while (lo < hi) { const m = (lo + hi) >> 1; if (rows[m]!.t < from) lo = m + 1; else hi = m }
  let end = lo
  while (end < rows.length && rows[end]!.t < to) end++
  return [lo, end] as const
}
function historyAt(c: Coin, now: number): CoinHistory {
  const from = now - 32 * DAY
  return { coin: c.coin, funding: c.funding.slice(...windowStart(c.funding, from, now + 60_000)), candles: c.candles.slice(...windowStart(c.candles, from, now)) }
}

function run(coins: Map<string, Coin>, s: Scenario): Result {
  const { strategy, risk } = s
  const snapshot = (c: Coin, h: number): AssetSnapshot | null => {
    const mark = c.px[h]!
    const yesterday = c.byDay[Math.floor(h / 24) - 1]
    if (!(mark > 0) || !yesterday || !c.byDay[Math.floor(h / 24)]) return null
    return {
      coin: c.coin, assetId: 0, szDecimals: 6, maxLeverage: c.maxLeverage, isolatedOnly: c.isolatedOnly, delisted: false, mark, mid: mark, oracle: mark,
      fundingHourly: c.rate[h - 1]!, // the hour just paid stands in for the predicted next one
      oiUsd: UNLIMITED_OI, dayVolumeUsd: yesterday.volumeUsd, atOiCap: false,
    }
  }
  const snapshotsAt = (h: number) => [...coins.values()].flatMap((c) => snapshot(c, h) ?? [])

  const firstDay = DAYS - s.days + (s.offset ?? 0)
  let equity = START_EQUITY
  let state = initRiskState(equity, START + firstDay * DAY)
  let held: HeldPair | null = null
  let sizes: Record<string, number> = {}
  let ranking: Ranking | null = null
  let peak = equity, haltedAt = -1, flatHours = 0, heldDays = 0, approximated = 0
  const r: Result = { ret: 0, maxDrawdown: 0, intraday: 0, daily: 0, total: 0, other: 0, cash: 0, funding: 0, price: 0, costs: 0, pairs: 0, approximated: 0, haltedOn: '-', bound: '' }
  const bounds = new Map<string, number>()

  const accountAt = (h: number, prices?: Record<string, number>, eq = equity): AccountState => {
    const positions = Object.entries(sizes).map(([coin, size]) => ({ coin, size, entryPx: 0, mark: prices?.[coin] ?? coins.get(coin)!.px[h]!, unrealizedPnl: 0 }))
    return { at: START + h * HOUR, equity: eq, positions, openOrders: [], maintenanceMargin: positions.reduce((m, p) => m + Math.abs(p.size * p.mark) / (2 * coins.get(p.coin)!.maxLeverage), 0) }
  }
  const trade = (coin: string, to: number, h: number, urgent = false) => {
    const px = lastPrice(coins.get(coin)!, h)
    const cost = Math.abs(to - (sizes[coin] ?? 0)) * px * (EXECUTION.takerFee + SLIPPAGE + (urgent ? RISK_SLIPPAGE : 0))
    equity -= cost
    r.costs += cost
    if (to === 0) delete sizes[coin]
    else sizes[coin] = to
  }
  const close = (h: number, urgent: boolean) => {
    for (const coin of Object.keys(sizes)) trade(coin, 0, h, urgent)
    held = null
  }
  const open = (target: PairTarget, h: number, reason: string) => {
    const now = START + h * HOUR
    r.pairs++
    const bound = reason.match(/limited by (\w+)/)?.[1] ?? '?'
    bounds.set(bound, (bounds.get(bound) ?? 0) + 1)
    const px = (coin: string) => coins.get(coin)!.px[h]!
    const legs = { [target.long]: target.legNotionalUsd / px(target.long), [target.short]: -target.legNotionalUsd / px(target.short) }
    for (const [coin, size] of Object.entries(legs)) trade(coin, size, h)
    held = { id: String(h), long: target.long, short: target.short, openedAt: now, sizes: legs, entryOiUsd: { [target.long]: UNLIMITED_OI, [target.short]: UNLIMITED_OI }, equityAtOpen: equity, reason }
    state = recordEntry(state, now)
  }

  for (let d = firstDay; d < DAYS; d++) {
    const h0 = d * 24, now = START + d * DAY
    // ── daily cycle ──
    state = markToMarket(state, equity, now)
    state = startNewCycle(state, now)
    if (state.mode === 'halted' && s.resumeAfterDays !== undefined && d - haltedAt >= s.resumeAfterDays) state = resume(state, now)
    if (state.mode === 'active') {
      const snapshots = snapshotsAt(h0)
      const key = JSON.stringify([d, strategy, risk.minDayVolumeUsd])
      let rank = ranked.get(key)
      if (!rank) {
        const eligible = snapshots.filter((x) => x.dayVolumeUsd >= risk.minDayVolumeUsd)
        rank = rankPairs({ histories: eligible.map((x) => historyAt(coins.get(x.coin)!, now)), snapshots, strategy, risk, now })
        ranked.set(key, rank)
      }
      ranking = { at: now, pairs: rank.pairs, excluded: [], universe: rank.universe, oiUsd: {} }
      let heldNow: PairCandidate | null = null
      const pair = held as HeldPair | null
      if (pair) {
        const [long, short] = [pair.long, pair.short].map((c) => toSeries(historyAt(coins.get(c)!, now), strategy, now))
        if (typeof long === 'object' && typeof short === 'object') heldNow = evaluatePair({ long, short, topApy: rank.topApy, strategy })
      }
      const decision = decideDaily({ ranking, held: pair, heldNow, account: accountAt(h0), snapshots, riskState: state, strategy, risk, execution: EXECUTION, now })
      if (decision.action === 'cash' || decision.action === 'rotate') close(h0, false)
      if (decision.action === 'enter' || decision.action === 'rotate') open(decision.target, h0, decision.reason)
      if (decision.action === 'resize' && pair) {
        for (const coin of [pair.long, pair.short]) {
          const size = (Math.sign(pair.sizes[coin]!) * decision.target.legNotionalUsd) / coins.get(coin)!.px[h0]!
          trade(coin, size, h0)
          pair.sizes[coin] = size
        }
      }
    }
    if (held) {
      heldDays++
      if (Object.keys(sizes).some((c) => !coins.get(c)!.hourly)) approximated++
    }

    // ── the day, hour by hour ──
    let pending: 'rebalance' | 'cash' | 'halt' | null = null
    for (let h = h0; h < h0 + 24; h++) {
      if (!held) flatHours++
      const before = equity
      let low = equity
      const adverse: Record<string, number> = {}
      for (const [coin, size] of Object.entries(sizes)) {
        const c = coins.get(coin)!
        const from = lastPrice(c, h), to = lastPrice(c, h + 1)
        const worst = size > 0 ? c.low[h]! : c.high[h]!
        adverse[coin] = worst > 0 ? worst : from
        low += size * (adverse[coin]! - from)
        const paid = -size * (c.rate[h] || 0) * to
        equity += size * (to - from) + paid
        r.price += size * (to - from)
        r.funding += paid
      }
      // The last mark of a day falls just before midnight, as in the keeper.
      const at = Math.min(START + (h + 1) * HOUR, now + DAY - 1)
      const check = (account: AccountState) => {
        state = markToMarket(state, account.equity, at)
        const verdict = assessRisk({ state, account, held, snapshots: (held ? [held.long, held.short] : []).flatMap((x) => snapshot(coins.get(x)!, h) ?? []), risk, planActive: false })
        state = applyVerdict(state, verdict, at)
        if (verdict.action === 'none') return
        if (held && verdict.action !== pending) {
          const rules = verdict.breaches.map((b) => b.rule)
          if (rules.includes('total_drawdown')) r.total++
          else if (rules.includes('daily_drawdown')) r.daily++
          else if (rules.includes('intraday_drawdown')) r.intraday++
          else r.other++
        }
        pending = verdict.action
        if (verdict.action === 'halt' && haltedAt !== d) {
          haltedAt = d
          if (r.haltedOn === '-') r.haltedOn = new Date(at).toISOString().slice(0, 10)
        }
      }
      const acting = pending // decided an hour ago
      if (s.worstCase && Object.keys(sizes).length) check(accountAt(h, adverse, Math.max(low, 0)))
      check(accountAt(h + 1, Object.fromEntries(Object.keys(sizes).map((c) => [c, lastPrice(coins.get(c)!, h + 1)]))))
      peak = Math.max(peak, before, equity)
      r.maxDrawdown = Math.max(r.maxDrawdown, 1 - equity / peak)
      if (equity <= 0) return { ...r, ret: -1, maxDrawdown: 1 }
      if (acting && held) {
        const exclude = [(held as HeldPair).long, (held as HeldPair).short]
        close(h + 1, true)
        if (pending === 'rebalance' && ranking && canOpen(state, at).ok && h + 1 < h0 + 24) {
          const decision = pickReplacement({ ranking, exclude, account: accountAt(h + 1), snapshots: snapshotsAt(h + 1), riskState: state, strategy, risk, now: START + (h + 1) * HOUR })
          if (decision.action === 'enter') open(decision.target, h + 1, decision.reason)
        }
        pending = null
      }
    }
    if (pending && held) close(h0 + 24, true) // triggered in the last hour
  }
  close(DAYS * 24, false)
  const days = DAYS - firstDay
  return {
    ...r, ret: equity / START_EQUITY - 1, cash: flatHours / (days * 24), approximated: heldDays ? approximated / heldDays : 0,
    bound: [...bounds].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', '),
  }
}

/** The price at the start of hour h, or the last one seen when a coin has stopped trading. */
function lastPrice(c: Coin, h: number): number {
  while (h > 0 && !(c.px[h]! > 0)) h--
  return c.px[h]!
}

function main() {
  const t0 = Date.now()
  const coins = load()
  const strategy = strategyDefaults('mainnet'), risk = riskDefaults('mainnet')
  const off = { intradayDrawdown: 9, dailyDrawdown: 0.08, totalDrawdown: 9, deriskDrawdown: 9 }
  const vary = (name: string, r: Partial<RiskConfig>, extra: Partial<Scenario> = {}) => ({ name, days: 0, strategy, risk: { ...risk, ...r }, ...extra })
  const scenarios: Scenario[] = [
    vary('defaults', {}),
    vary('  resumed 7 days after a halt', {}, { resumeAfterDays: 7 }),
    vary('  worst price within each hour', {}, { worstCase: true }),
    ...[0.03, 0.04, 0.06].map((x) => vary(`intraday ${x * 100}%`, { intradayDrawdown: x })),
    // Sizing uses dailyDrawdown as its stress budget, so this also changes position size, as it does live.
    ...[0.06, 0.1].map((x) => vary(`daily ${x * 100}%`, { dailyDrawdown: x })),
    ...[0.15, 0.25].map((x) => vary(`total ${x * 100}%`, { totalDrawdown: x })),
    ...[0.5, 2].map((x) => vary(`leverage ${x}x`, { maxGrossLeverage: x })),
    ...[1e6, 2e7].map((x) => vary(`volume floor $${x / 1e6}M`, { minDayVolumeUsd: x })),
    vary('no intraday or total limit', off),
    ...[1, 2, 3, 4].map((x) => vary(`defaults, started ${x} day${x > 1 ? 's' : ''} later`, {}, { offset: x })),
  ]
  const p = (x: number) => `${(x * 100).toFixed(1)}%`.padStart(8)
  const n = (x: number) => String(x).padStart(6)
  const d = (x: number) => x.toFixed(0).padStart(8)
  for (const days of [180, 90]) {
    console.log(`\n${days} days to 2026-12-17, $10,000 start. Defaults: intraday ${risk.intradayDrawdown * 100}%, daily ${risk.dailyDrawdown * 100}%, total ${risk.totalDrawdown * 100}%, ${risk.maxGrossLeverage}x, volume floor $5M`)
    console.log(`${'scenario'.padEnd(32)}  return    maxDD intra  daily  total  other  in cash  pairs   funding   price   costs  approx  halted on`)
    for (const s of scenarios) {
      const x = run(coins, { ...s, days })
      console.log(s.name.padEnd(32) + p(x.ret) + p(x.maxDrawdown) + n(x.intraday) + n(x.daily) + n(x.total) + n(x.other) + ' ' + p(x.cash) + n(x.pairs) + '  ' + d(x.funding) + d(x.price) + d(-x.costs) + p(x.approximated) + `  ${x.haltedOn}`)
      if (s.name === 'defaults') console.log(`    sizes were limited by: ${x.bound}`)
    }
  }
  console.log(`\nTrigger columns count exits. "approx" is the share of held days where a coin had no hourly candles. OI rules were not tested: no history exists.`)
  console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`)
}
main()
