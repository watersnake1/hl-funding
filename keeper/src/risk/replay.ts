/**
 * Replays the risk and portfolio functions the keeper runs over the downloaded history in ../backtest/data/raw.
 * A sanity check of the limits, not a search for the most profitable ones: it is one history.
 *
 *   npx tsx src/risk/replay.ts                  print the table
 *   npx tsx src/risk/replay.ts --json FILE      also write daily results and trades, for ../backtest/document.py
 *   npx tsx src/risk/replay.ts --only defaults  only scenarios whose name contains this
 *   npx tsx src/risk/replay.ts --need-hourly    print coins held without hourly candles, for fetch_data.py hourly
 *
 * What it cannot show:
 *  - Open interest: no history exists, so every coin gets unlimited OI and no OI rule (floor, cap, share, collapse) is tested.
 *    Isolated-only status and maximum leverage are today's values.
 *  - Order fills are inferred from hourly prices. A post-only order at the hour's opening price fills, for the maker fee,
 *    only if the market trades 0.02% through it within the hour; otherwise it is re-posted at the next hour's price, and
 *    crosses (taker fee + 0.05%) after the keeper's number of tries, or after one try once the other leg has filled.
 *    Live, a try lasts 30 minutes, not an hour. Risk exits cross at once, for 0.10% more, at
 *    the price at the end of the hour in which the limit was broken.
 *  - Intraday moves: prices are checked hourly. Coins without hourly candles follow open, then the nearer of low and high,
 *    then the other, then close, evenly over the day. The share of held days affected is reported.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { DAY, HOUR } from '../types.ts'
import type { AccountState, AssetSnapshot, Candle, ExecutionConfig, FundingPoint, HeldPair, PairCandidate, PairTarget, RiskConfig, StrategyConfig } from '../types.ts'
import { riskDefaults, strategyDefaults } from './config.ts'
import { EXECUTION_DEFAULTS } from '../exec/executor.ts'
import { applyVerdict, assessRisk, initRiskState, markPairs, markToMarket, resume, startNewCycle } from './engine.ts'
import { decide } from './portfolio.ts'
import { evaluatePair, rankPairs, toSeries } from './signals.ts'
import type { CoinHistory, RankResult } from './signals.ts'

const RAW = new URL('../../../backtest/data/raw/', import.meta.url)
/** The period every backtest covers; `end` is the midnight after its last day. */
const WINDOW = JSON.parse(readFileSync(new URL('../window.json', RAW), 'utf8')) as { end: string; days: number }
const END = Date.parse(`${WINDOW.end}T00:00:00Z`)
const DAYS = WINDOW.days
const START = END - DAYS * DAY
const START_EQUITY = 10_000
const UNLIMITED_OI = 1e12
const SLIPPAGE = 0.0005 // the widest half-spread the book check accepts
const RISK_SLIPPAGE = 0.001
const THROUGH = 0.0002 // how far the market must trade past a resting order before it counts as filled
const EXECUTION: ExecutionConfig = EXECUTION_DEFAULTS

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
  /** Hours between decisions. */
  every?: number
  passive?: number
  /** Extra fee on every fill, such as Pear's 0.06% on open and close. Also counted in the rotation hurdle. */
  platformFee?: number
  strategy: StrategyConfig
  risk: RiskConfig
  /** Check each hour at the long's low with the short's high, which overstates losses because the legs move together. */
  worstCase?: boolean
  /** A person resumes this many days after a halt. Default: never. */
  resumeAfterDays?: number
  /** Start this many days later. */
  offset?: number
}

interface Trade {
  long: string; short: string; entry: string; exit: string; days: number; legNotional: number; expectedApy: number; correlation: number
  funding: number; price: number; costs: number; net: number; reason: string
}
interface Day { date: string; long: string; short: string; equity: number; fundingApy: number }

interface Result {
  trades: Trade[]; byDay: Day[]; unmeasured: string[]
  ret: number; maxDrawdown: number; intraday: number; daily: number; total: number; other: number
  cash: number; funding: number; price: number; costs: number; pairs: number; approximated: number; gross: number; maker: number; haltedOn: string; bound: string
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
  const from = now - 31 * DAY
  return { coin: c.coin, funding: c.funding.slice(...windowStart(c.funding, from, now + 60_000)), candles: c.candles.slice(...windowStart(c.candles, from, now)) }
}

/** A pair in the book, with the orders still to be filled. */
interface Open {
  pair: HeldPair
  target: PairTarget
  candidate: PairCandidate
  goal: Record<string, number>
  tries: number
  /** Set once closing. */
  reason?: string
  urgent?: boolean
  h: number
  funding: number
  price: number
  costs: number
}

function run(coins: Map<string, Coin>, s: Scenario): Result {
  const { strategy, risk } = s
  const every = s.every ?? 1, passive = s.passive ?? EXECUTION.passiveAttempts
  const fee = s.platformFee ?? 0
  const execution: ExecutionConfig = { ...EXECUTION, makerFee: EXECUTION.makerFee + fee, takerFee: EXECUTION.takerFee + fee }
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
  const first = (DAYS - s.days + (s.offset ?? 0)) * 24, last = DAYS * 24
  const at = (h: number) => START + h * HOUR
  const time = (h: number) => new Date(at(h)).toISOString().slice(0, 16).replace('T', ' ').replace(' 00:00', '')

  let equity = START_EQUITY, state = initRiskState(equity, at(first)), book: Open[] = []
  let peak = equity, haltedAt = -1, exposure = 0, flatHours = 0, heldHours = 0, approximated = 0
  let barred: { coin: string; until: number }[] = []
  const size: Record<string, number> = {}, entryPx: Record<string, number> = {}
  const r: Result = { trades: [], byDay: [], unmeasured: [], ret: 0, maxDrawdown: 0, intraday: 0, daily: 0, total: 0, other: 0, cash: 0, funding: 0, price: 0, costs: 0, pairs: 0, approximated: 0, gross: 0, maker: 0, haltedOn: '-', bound: '' }
  const bounds = new Map<string, number>()
  let makerUsd = 0, tradedUsd = 0

  const accountAt = (h: number, eq = equity): AccountState => {
    const positions = Object.entries(size).filter(([, z]) => z !== 0).map(([coin, z]) => {
      const mark = lastPrice(coins.get(coin)!, h)
      return { coin, size: z, entryPx: entryPx[coin]!, mark, unrealizedPnl: z * (mark - entryPx[coin]!) }
    })
    return { at: at(h), equity: eq, positions, openOrders: [], maintenanceMargin: positions.reduce((m, p) => m + Math.abs(p.size * p.mark) / (2 * coins.get(p.coin)!.maxLeverage), 0) }
  }
  const legs = (o: Open) => [o.pair.long, o.pair.short]
  /** Fill what this hour's prices allow. Filled size takes effect from the hour's opening price. */
  const work = (o: Open, h: number) => {
    const needs = legs(o).filter((c) => o.goal[c] !== (size[c] ?? 0))
    if (!needs.length) return
    const patience = needs.length === 1 ? Math.min(1, passive) : passive
    const crossing = o.urgent || o.tries >= patience
    for (const coin of needs) {
      const c = coins.get(coin)!, px = lastPrice(c, h), delta = o.goal[coin]! - (size[coin] ?? 0)
      const reached = delta > 0 ? c.low[h]! <= px * (1 - THROUGH) : c.high[h]! >= px * (1 + THROUGH)
      if (!crossing && !reached) continue
      const usd = Math.abs(delta) * px
      const cost = usd * (crossing ? execution.takerFee + SLIPPAGE + (o.urgent ? RISK_SLIPPAGE : 0) : execution.makerFee)
      tradedUsd += usd
      if (!crossing) makerUsd += usd
      equity -= cost; r.costs += cost; o.costs += cost
      const before = size[coin] ?? 0
      if (Math.abs(o.goal[coin]!) > Math.abs(before)) entryPx[coin] = (before * (entryPx[coin] ?? 0) + delta * px) / o.goal[coin]!
      if (o.goal[coin] === 0) delete size[coin]
      else size[coin] = o.goal[coin]!
    }
    o.tries++
  }
  const working = (o: Open) => legs(o).some((c) => o.goal[c] !== (size[c] ?? 0))
  const leave = (o: Open, reason: string, urgent: boolean) => {
    if (o.reason !== undefined && (o.urgent || !urgent)) return
    Object.assign(o, { reason: o.urgent === undefined || urgent ? reason : o.reason, urgent, tries: 0, goal: Object.fromEntries(legs(o).map((c) => [c, 0])) })
  }
  const finish = (o: Open, h: number) => {
    const { target, candidate, funding, price, costs } = o
    r.trades.push({
      long: target.long, short: target.short, entry: time(o.h), exit: time(h), days: Math.round(((h - o.h) / 24) * 10) / 10, legNotional: target.legNotionalUsd,
      expectedApy: candidate.expectedApy, correlation: candidate.correlation, funding, price, costs, net: funding + price - costs, reason: o.reason!,
    })
  }

  let dayFunding = 0, dayEquity = equity, dayPairs = ''
  for (let h = first; h < last; h++) {
    const now = at(h)
    if (h % 24 === 0) { dayFunding = r.funding; dayEquity = equity; dayPairs = book.map((o) => `${o.pair.long}/${o.pair.short}`).join(' ') }
    // ── the cycle, just after the hour's payment ──
    if ((h - first) % every === 0) {
      state = startNewCycle(state.day === new Date(now).toISOString().slice(0, 10) ? state : markToMarket(state, equity, now), now)
      if (state.mode === 'halted' && s.resumeAfterDays !== undefined && h - haltedAt >= s.resumeAfterDays * 24) state = resume(state, now)
      if (state.mode === 'active') {
        const snapshots = snapshotsAt(h)
        const key = JSON.stringify([h, strategy.lookbackDays, strategy.minApy, strategy.minHistoryDays, strategy.minCorrelation, strategy.maxSpreadVol, risk.minDayVolumeUsd])
        let rank = ranked.get(key)
        if (!rank) {
          const eligible = snapshots.filter((x) => x.dayVolumeUsd >= risk.minDayVolumeUsd)
          rank = rankPairs({ histories: eligible.map((x) => historyAt(coins.get(x.coin)!, now)), snapshots: eligible, strategy, risk, now })
          rank.pairs = rank.pairs.slice(0, 150) // enough to find a few pairs that share no coin
          ranked.set(key, rank)
        }
        barred = barred.filter((b) => b.until > now)
        const idle = book.filter((o) => o.reason === undefined && !working(o))
        const heldNow = Object.fromEntries(idle.map((o) => {
          const [long, short] = legs(o).map((c) => toSeries(historyAt(coins.get(c)!, now), strategy, now))
          return [o.pair.id, typeof long === 'object' && typeof short === 'object' ? evaluatePair(long, short) : null]
        }))
        const d = decide({
          ranking: { at: now, pairs: rank.pairs, excluded: [], universe: rank.universe, oiUsd: {} }, held: idle.map((o) => o.pair), heldNow, busy: book.filter((o) => !idle.includes(o)).map((o) => o.pair),
          barred: barred.map((b) => b.coin), account: accountAt(h), snapshots, riskState: state, strategy, risk, execution,
        })
        const find = (id: string) => book.find((o) => o.pair.id === id)!
        const sizes = (t: PairTarget) => ({ [t.long]: t.legNotionalUsd / coins.get(t.long)!.px[h]!, [t.short]: -t.legNotionalUsd / coins.get(t.short)!.px[h]! })
        for (const c of d.close) leave(find(c.id), c.reason.startsWith('better pair') ? 'better pair' : c.reason.startsWith('expected funding') ? 'funding gone' : 'no longer qualifies', false)
        for (const x of d.resize) Object.assign(find(x.id), { goal: sizes(x.target), tries: 0 })
        for (const x of d.open) {
          r.pairs++
          const bound = x.reason.match(/limited by (\w+)/)?.[1] ?? '?'
          bounds.set(bound, (bounds.get(bound) ?? 0) + 1)
          const goal = sizes(x.target)
          book.push({
            pair: { id: `${h}-${x.target.long}-${x.target.short}`, long: x.target.long, short: x.target.short, openedAt: now, sizes: goal, entryOiUsd: { [x.target.long]: UNLIMITED_OI, [x.target.short]: UNLIMITED_OI }, equityAtOpen: equity, reason: x.reason, pnl: 0, pnlAtDayHigh: 0 },
            target: x.target, candidate: x.candidate, goal, tries: 0, h, funding: 0, price: 0, costs: 0,
          })
        }
      }
    }
    // ── orders, then an hour of prices and one payment ──
    for (const o of book) if (working(o)) work(o, h)
    if (!Object.keys(size).length) flatHours++
    else {
      heldHours++
      const rough = Object.keys(size).filter((c) => !coins.get(c)!.hourly)
      if (rough.length) approximated++
      for (const c of rough) if (!r.unmeasured.includes(c)) r.unmeasured.push(c)
    }
    const before = equity
    for (const o of book) for (const coin of legs(o)) {
      const z = size[coin]
      if (!z) continue
      const c = coins.get(coin)!, from = lastPrice(c, h), to = lastPrice(c, h + 1)
      const gain = z * (to - from), paid = -z * (c.rate[h] || 0) * to
      equity += gain + paid
      r.price += gain; o.price += gain
      r.funding += paid; o.funding += paid
      exposure += Math.abs(z) * from / before
    }
    for (const o of book) if (o.reason !== undefined && !working(o)) finish(o, h)
    book = book.filter((o) => o.reason === undefined || working(o))

    // ── risk, at the end of the hour. The last mark of a day falls just before midnight, as in the keeper. ──
    const when = (h + 1) % 24 === 0 ? at(h + 1) - 1 : at(h + 1)
    const account = accountAt(h + 1), was = state
    state = markToMarket(state, equity, when)
    const marked = markPairs(book.map((o) => o.pair), account, was, state)
    book.forEach((o, i) => { o.pair = { ...marked[i]!, sizes: o.goal } })
    const watched = book.flatMap(legs)
    const v = assessRisk({ state, account, held: book.map((o) => o.pair), snapshots: watched.flatMap((c) => snapshot(coins.get(c)!, h) ?? []), risk, working: new Set(book.filter((o) => working(o)).map((o) => o.pair.id)) })
    const mode = state.mode
    state = applyVerdict(state, v, when)
    if (state.mode !== mode) {
      if (state.mode === 'halted') { r.total++; haltedAt = h; if (r.haltedOn === '-') r.haltedOn = time(h).slice(0, 10) } else if (v.breaches.some((b) => b.rule === 'daily_drawdown')) r.daily++
      else r.other++
    }
    for (const o of book) {
      const single = v.close.find((c) => c.id === o.pair.id)
      const all = v.action !== 'none' || state.mode !== 'active'
      if ((!single && !all) || o.urgent) continue
      if (!all) { if (single!.reason === 'intraday_drawdown') r.intraday++; else r.other++ }
      for (const coin of legs(o)) barred.push({ coin, until: when + strategy.cooldownHours * HOUR })
      leave(o, all ? (state.mode === 'halted' ? 'total limit' : 'daily limit') : single!.reason.replace('_drawdown', ' limit').replaceAll('_', ' '), true)
    }
    if (v.close.some((c) => c.reason === 'intraday_drawdown')) for (const o of book) o.pair = { ...o.pair, pnlAtDayHigh: o.pair.pnl }
    peak = Math.max(peak, before, equity)
    r.maxDrawdown = Math.max(r.maxDrawdown, 1 - equity / peak)
    if (equity <= 0) return { ...r, ret: -1, maxDrawdown: 1 }
    if (h === last - 1) for (const o of book) { leave(o, 'end of test', false); o.reason ??= 'end of test'; o.tries = 99; work(o, h + 1); finish(o, h + 1) }
    if ((h + 1) % 24 === 0) r.byDay.push({ date: new Date(at(h)).toISOString().slice(0, 10), long: dayPairs, short: '', equity, fundingApy: ((r.funding - dayFunding) / dayEquity) * 365 })
  }
  return {
    ...r, ret: equity / START_EQUITY - 1, cash: flatHours / (last - first), approximated: heldHours ? approximated / heldHours : 0, gross: exposure / (last - first), maker: tradedUsd ? makerUsd / tradedUsd : 0,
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
  const vary = (name: string, x: { risk?: Partial<RiskConfig>; strategy?: Partial<StrategyConfig> } & Partial<Omit<Scenario, 'risk' | 'strategy'>> = {}): Scenario =>
    ({ days: 0, ...x, name, risk: { ...risk, ...x.risk }, strategy: { ...strategy, ...x.strategy } })
  const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1]! : ''
  const scenarios: Scenario[] = [
    vary('defaults'),
    vary('decide every 8 hours', { every: 8 }),
    vary('decide once a day', { every: 24 }),
    ...[1, 3, 8].map((x) => vary(`${x} pair${x > 1 ? 's' : ''}`, { strategy: { maxPairs: x } })),
    vary('cross at once, no maker tries', { passive: 0 }),
    vary('exit below 9%', { strategy: { exitApy: 0.09 } }),
    vary('exit below 4%', { strategy: { exitApy: 0.04 } }),
    ...[1, 5, 20].map((x) => vary(`volume floor $${x}M`, { risk: { minDayVolumeUsd: x * 1e6 } })),
    ...[0.03, 0.04, 0.06].map((x) => vary(`intraday ${x * 100}%`, { risk: { intradayDrawdown: x } })),
    ...[0.06, 0.1].map((x) => vary(`daily ${x * 100}%`, { risk: { dailyDrawdown: x } })),
    ...[0.15, 0.25].map((x) => vary(`total ${x * 100}%`, { risk: { totalDrawdown: x } })),
    ...[0.5, 2].map((x) => vary(`leverage ${x}x`, { risk: { maxGrossLeverage: x } })),
    vary('no intraday or total limit', { risk: { intradayDrawdown: 9, totalDrawdown: 9, deriskDrawdown: 9 } }),
    vary('resumed 7 days after a halt', { resumeAfterDays: 7 }),
    // Pear Protocol charges 0.06% of position size on open and on close (docs.pear.garden/fees/trading-fees).
    vary('via Pear, chase limit', { platformFee: 0.0006 }),
    vary('via Pear, all taker', { platformFee: 0.0006, passive: 0 }),
  ].filter((s) => s.name.includes(only))
  const p = (x: number) => `${(x * 100).toFixed(1)}%`.padStart(8)
  const n = (x: number) => String(x).padStart(6)
  const d = (x: number) => x.toFixed(0).padStart(8)
  const file = process.argv[process.argv.indexOf('--json') + 1]
  const lastDay = new Date(END - DAY).toISOString().slice(0, 10)
  const all: Record<string, unknown> = {}
  if (process.argv.includes('--need-hourly')) {
    console.log([...new Set([180, 90].flatMap((days) => scenarios.flatMap((s) => run(coins, { ...s, days }).unmeasured)))].sort().join(' '))
    return
  }
  for (const days of [180, 90]) {
    console.log(`\n${days} days to ${lastDay}, $10,000 start. Defaults: intraday ${risk.intradayDrawdown * 100}%, daily ${risk.dailyDrawdown * 100}%, total ${risk.totalDrawdown * 100}%, ${risk.maxGrossLeverage}x over ${strategy.maxPairs} pairs, volume floor $${risk.minDayVolumeUsd / 1e6}M, hourly decisions`)
    console.log(`${'scenario'.padEnd(32)}  return    maxDD intra  daily  total  other  in cash  pairs   funding   price   costs  gross  maker  approx  halted on`)
    for (const s of scenarios) {
      const x = run(coins, { ...s, days })
      const { trades, byDay, unmeasured: _, ...stats } = x
      all[`${s.name.trim()}|${days}`] = { stats, trades, daily: byDay }
      console.log(s.name.padEnd(32) + p(x.ret) + p(x.maxDrawdown) + n(x.intraday) + n(x.daily) + n(x.total) + n(x.other) + ' ' + p(x.cash) + n(x.pairs) + '  ' + d(x.funding) + d(x.price) + d(-x.costs) + x.gross.toFixed(2).padStart(7) + p(x.maker) + p(x.approximated) + `  ${x.haltedOn}`)
      if (s.name === 'defaults') console.log(`    sizes were limited by: ${x.bound}`)
    }
  }
  console.log(`\nTrigger columns count exits. "approx" is the share of held days where a coin had no hourly candles. OI rules were not tested: no history exists.`)
  if (process.argv.includes('--json')) {
    // The same end from 30 consecutive start dates, to show how much of a result is the start date.
    const sweep = Array.from({ length: 30 }, (_, offset) => run(coins, { ...vary('', { offset }), days: 180 }))
      .map((x) => ({ final: START_EQUITY * (1 + x.ret), mdd: x.maxDrawdown, liquidations: x.ret <= -1 ? 1 : 0, halted: x.haltedOn !== '-', unmeasured: x.unmeasured }))
    writeFileSync(file!, JSON.stringify({ end: WINDOW.end, strategy, risk, runs: all, sweep }))
  }
  console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`)
}
main()
