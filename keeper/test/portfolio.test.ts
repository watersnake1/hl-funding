import assert from 'node:assert/strict'
import { test } from 'node:test'
import { riskDefaults, strategyDefaults } from '../src/risk/config.ts'
import { initRiskState, markToMarket, recordEntry } from '../src/risk/engine.ts'
import { decideDaily, entryBookCheck, pickReplacement, sizePair, switchingCost } from '../src/risk/portfolio.ts'
import { DAY } from '../src/types.ts'
import type { AccountState, AssetSnapshot, Book, ExecutionConfig, HeldPair, PairCandidate, Ranking, RiskState } from '../src/types.ts'

const NOW = Date.UTC(2026, 5, 10, 0, 10)
const strategy = strategyDefaults('mainnet'), risk = riskDefaults('mainnet')
const execution: ExecutionConfig = { repriceMs: 1_800_000, riskRepriceMs: 60_000, maxEntryAttempts: 4, crossSlippage: 0.002, riskSlippage: 0.01, makerFee: 0.00015, takerFee: 0.00045 }
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`)
const fresh = initRiskState(10_000, NOW)
const down = (x: number): RiskState => markToMarket({ ...fresh, highWater: 1 / (1 - x) }, 10_000, NOW)

const snap = (coin: string, over: Partial<AssetSnapshot> = {}): AssetSnapshot => ({
  coin, assetId: 0, szDecimals: 2, maxLeverage: 10, isolatedOnly: false, delisted: false, mark: 100, mid: 100, oracle: 100,
  fundingHourly: coin === 'L' ? 0 : 1 / 8760, oiUsd: 5e7, dayVolumeUsd: 5e7, atOiCap: false, ...over,
})
const swap = (over: AssetSnapshot) => SNAPSHOTS.map((s) => (s.coin === over.coin ? over : s))
const SNAPSHOTS = ['L', 'S', 'X', 'Y', 'Z'].map((c) => snap(c))
const pair = (long: string, short: string, apy: number, over: Partial<PairCandidate> = {}): PairCandidate => ({
  long, short, apy30d: apy, apy7d: apy, apy24h: apy, expectedApy: apy, correlation: 0.8, spreadVol: 0.03, score: 0.7 * apy + 0.27, ...over,
})
const ranking = (...pairs: PairCandidate[]): Ranking => ({ at: NOW, pairs, excluded: [], universe: 5, oiUsd: Object.fromEntries(SNAPSHOTS.map((s) => [s.coin, s.oiUsd])) })
const account = (leg = 5_000): AccountState => ({
  at: NOW, equity: 10_000, maintenanceMargin: 100, openOrders: [],
  positions: leg ? [['L', leg / 100] as const, ['S', -leg / 100] as const].map(([coin, size]) => ({ coin, size, entryPx: 100, mark: 100, unrealizedPnl: 0 })) : [],
})
const held: HeldPair = { id: 'p', long: 'L', short: 'S', openedAt: NOW - DAY, sizes: { L: 50, S: -50 }, entryOiUsd: { L: 5e7, S: 5e7 }, equityAtOpen: 10_000, reason: '' }
const decide = (over: Partial<Parameters<typeof decideDaily>[0]> = {}) =>
  decideDaily({ ranking: ranking(), held, heldNow: pair('L', 'S', 0.2), account: account(over.held === null ? 0 : 5_000), snapshots: SNAPSHOTS, riskState: fresh, strategy, risk, execution, now: NOW, ...over })
const flat = { held: null, heldNow: null }

test('size is the smallest of the limits, and says which', () => {
  const size = (over: Partial<Parameters<typeof sizePair>[0]> = {}) => sizePair({ candidate: pair('L', 'S', 0.3, { spreadVol: 0.03 }), equity: 10_000, riskState: fresh, snapshots: SNAPSHOTS, risk, ...over })
  assert.deepEqual(size(), { legNotionalUsd: 5_000, limits: ['gross_leverage'] })
  const wild = size({ candidate: pair('L', 'S', 0.3, { spreadVol: 0.08 }) })
  near(wild.legNotionalUsd, 2_500) // 4 sigma x 8% x $2,500 = $800 = 8% of equity
  assert.deepEqual(wild.limits, ['spread_volatility'])
  const oi = size({ equity: 1e6, snapshots: swap(snap('S', { oiUsd: 6e6 })) })
  assert.deepEqual(oi, { legNotionalUsd: 60_000, limits: ['open_interest'] })
  const volume = size({ equity: 1e6, snapshots: swap(snap('L', { dayVolumeUsd: 6e6 })) })
  assert.deepEqual(volume, { legNotionalUsd: 30_000, limits: ['volume'] })
  assert.deepEqual(size({ riskState: down(0.11) }), { legNotionalUsd: 2_500, limits: ['gross_leverage', 'drawdown_derisk'] })
  assert.equal(size({ riskState: down(0.09) }).legNotionalUsd, 5_000)
  for (const bad of [{ equity: NaN }, { equity: 0 }, { snapshots: [] }, { snapshots: swap(snap('S', { oiUsd: NaN })) }, { candidate: pair('L', 'S', 0.3, { spreadVol: NaN }) }])
    assert.equal(size(bad).legNotionalUsd, 0, JSON.stringify(bad))
})

test('from cash: enter the best pair that can be opened, else stay out', () => {
  const d = decide({ ...flat, ranking: ranking(pair('L', 'X', 0.5), pair('L', 'Y', 0.3)) })
  assert.ok(d.action === 'enter' && d.target.short === 'X' && d.target.legNotionalUsd === 5_000)
  const second = decide({ ...flat, ranking: ranking(pair('L', 'X', 0.5), pair('L', 'Y', 0.3)), snapshots: swap(snap('X', { atOiCap: true })) })
  assert.ok(second.action === 'enter' && second.target.short === 'Y')
  assert.equal(decide({ ...flat }).action, 'cash')
  assert.equal(decide({ ...flat, ranking: ranking(pair('L', 'X', 0.5)), account: { ...account(0), equity: 20 } }).action, 'cash') // $10 legs
})

test('no entry while in cash or halted, or after an entry today', () => {
  const r = ranking(pair('L', 'X', 0.5))
  assert.equal(decide({ ...flat, ranking: r, riskState: { ...fresh, mode: 'cash' } }).action, 'cash')
  assert.equal(decide({ ...flat, ranking: r, riskState: { ...fresh, mode: 'halted' } }).action, 'cash')
  assert.equal(decide({ ...flat, ranking: r, riskState: recordEntry(fresh, NOW) }).action, 'cash')
  assert.equal(decide({ ranking: r, riskState: recordEntry(fresh, NOW) }).action, 'hold')
  assert.equal(decide({ ranking: r, riskState: { ...fresh, mode: 'halted' } }).action, 'cash')
})

test('rotate only when the extra funding covers the hurdle, on either side of it', () => {
  // All four legs trade, even though L is in both pairs.
  const cost = switchingCost(5_000, 5_000, risk, execution)
  near(cost, 20_000 * 0.00095)
  const breakEven = 0.2 + (strategy.rotationCostMultiple * cost * 365) / (5_000 * strategy.rotationHorizonDays)
  const under = decide({ ranking: ranking(pair('L', 'X', breakEven - 0.001)) })
  const over = decide({ ranking: ranking(pair('L', 'X', breakEven + 0.001)) })
  assert.equal(under.action, 'hold')
  assert.ok(over.action === 'rotate' && over.target.short === 'X')
})

test('rotation compares dollars, so a higher rate on a much smaller size does not win', () => {
  const small = pair('L', 'X', 0.8, { spreadVol: 0.08 }) // half the size
  assert.equal(decide({ ranking: ranking(small), heldNow: pair('L', 'S', 0.4) }).action, 'hold')
})

test('a pair with a worse score is not worth rotating to, whatever it pays', () => {
  assert.equal(decide({ ranking: ranking(pair('L', 'X', 0.9, { score: 0.1 })) }).action, 'hold')
})

test('leave when funding or liquidity fails: to a replacement without a cost hurdle, or to cash', () => {
  const faded = pair('L', 'S', 0.2, { apy24h: 0.05, expectedApy: 0.05 })
  const next = decide({ heldNow: faded, ranking: ranking(pair('L', 'X', 0.1)) })
  assert.ok(next.action === 'rotate' && next.target.short === 'X')
  assert.match(next.reason, /5\.0% APY, under the 9\.0% floor/)
  assert.equal(decide({ heldNow: faded }).action, 'cash')
  assert.equal(decide({ heldNow: faded, ranking: ranking(pair('L', 'X', 0.5)), riskState: recordEntry(fresh, NOW) }).action, 'cash')
  assert.equal(decide({ snapshots: swap(snap('S', { delisted: true })) }).action, 'cash')
  assert.equal(decide({ snapshots: SNAPSHOTS.filter((s) => s.coin !== 'S') }).action, 'cash')
  // Down 40% since entry, though still above the floor. The same pair is not its own replacement.
  assert.equal(decide({ snapshots: swap(snap('S', { oiUsd: 3e7 })), ranking: ranking(pair('L', 'S', 0.2)) }).action, 'cash')
  // Between half the entry floor and the floor: too small to enter, not a reason to leave.
  const thin = { held: { ...held, entryOiUsd: { L: 5e7, S: 6e6 } }, snapshots: swap(snap('S', { oiUsd: 4e6 })) }
  assert.equal(decide(thin).action, 'hold')
  assert.equal(decide({ ...thin, held: { ...held, entryOiUsd: { L: 5e7, S: 4e6 } }, snapshots: swap(snap('S', { oiUsd: 2.4e6 })) }).action, 'cash')
})

test('missing data for the held pair means hold; a missing leg means get out', () => {
  assert.equal(decide({ heldNow: null }).action, 'hold')
  assert.equal(decide({ account: { ...account(), equity: NaN } }).action, 'hold')
  const naked = account()
  naked.positions.pop()
  assert.equal(decide({ account: naked }).action, 'cash')
})

test('resize only outside the band, and never up in a drawdown or at the cap', () => {
  assert.equal(decide({ account: account(4_100) }).action, 'hold')
  const up = decide({ account: account(3_900) })
  assert.ok(up.action === 'resize' && up.target.legNotionalUsd === 5_000)
  assert.equal(decide({ account: account(6_100) }).action, 'resize')
  assert.equal(decide({ account: account(3_900), riskState: down(0.12) }).action, 'hold')
  assert.equal(decide({ account: account(6_100), riskState: down(0.12) }).action, 'resize')
  assert.equal(decide({ account: account(3_900), snapshots: swap(snap('S', { atOiCap: true })) }).action, 'hold')
})

test('pickReplacement avoids the broken pair and rechecks today\'s market', () => {
  const pick = (over: Partial<Parameters<typeof pickReplacement>[0]> = {}) =>
    pickReplacement({ ranking: ranking(pair('L', 'S', 0.9), pair('L', 'X', 0.8), pair('X', 'Y', 0.5), pair('X', 'Z', 0.3)), exclude: ['L', 'S'], account: account(0), snapshots: swap(snap('X', { fundingHourly: 0 })), riskState: fresh, strategy, risk, now: NOW, ...over })
  const d = pick()
  assert.ok(d.action === 'enter' && d.target.long === 'X' && d.target.short === 'Y')
  assert.equal(pick({ held }).action, 'rotate')
  const calm = snap('X', { fundingHourly: 0 })
  const withY = (over: Partial<AssetSnapshot>) => pick({ snapshots: swap(calm).map((s) => (s.coin === 'Y' ? snap('Y', over) : s)) })
  for (const over of [{ fundingHourly: 0 }, { oiUsd: 2.9e7 }, { atOiCap: true }, { dayVolumeUsd: 1e6 }]) {
    const alt = withY(over)
    assert.ok(alt.action === 'enter' && alt.target.short === 'Z', JSON.stringify(over))
  }
  assert.equal(pick({ exclude: ['X'], ranking: ranking(pair('L', 'X', 0.8)) }).action, 'cash')
  assert.equal(pick({ riskState: recordEntry(fresh, NOW) }).action, 'cash')
  assert.equal(pick({ now: NOW + 2 * DAY }).action, 'cash')
})

test('an illiquid book blocks entry', () => {
  const book = (halfSpread: number, usd: number): Book => ({ bids: [{ px: 100 * (1 - halfSpread), sz: usd / 100 }, { px: 90, sz: 1e6 }], asks: [{ px: 100 * (1 + halfSpread), sz: usd / 100 }, { px: 110, sz: 1e6 }] })
  const check = (a: Book, b: Book) => entryBookCheck({ books: { L: a, S: b }, legNotionalUsd: 5_000, maxSpread: 0.001, maxSlippage: 0.002 })
  assert.deepEqual(check(book(0.0002, 6_000), book(0.0002, 6_000)), { ok: true, problems: [] })
  assert.match(check(book(0.0002, 6_000), book(0.001, 6_000)).problems[0]!, /S: spread is 0\.20%/)
  assert.match(check(book(0.0002, 3_000), book(0.0002, 6_000)).problems[0]!, /L: \$2,999 of bids|L: \$3,000 of bids/)
  assert.match(check({ bids: [], asks: [] }, book(0.0002, 6_000)).problems[0]!, /empty/)
  assert.equal(entryBookCheck({ books: { L: book(0.0002, 6_000) }, legNotionalUsd: 100, maxSpread: 1, maxSlippage: 1 }).ok, false)
})
