import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EXECUTION_DEFAULTS } from '../src/exec/executor.ts'
import { riskDefaults, strategyDefaults } from '../src/risk/config.ts'
import { initRiskState, markToMarket } from '../src/risk/engine.ts'
import { decide as decideCycle, entryBookCheck, sizePair, switchingCost } from '../src/risk/portfolio.ts'
import { DAY } from '../src/types.ts'
import type { AccountState, AssetSnapshot, Book, ExecutionConfig, HeldPair, PairCandidate, Ranking, RiskState } from '../src/types.ts'

const NOW = Date.UTC(2026, 5, 10, 0, 10)
/** One pair at a time, so sizes are round numbers; several pairs are tested on their own below. */
const strategy = { ...strategyDefaults('mainnet'), maxPairs: 1 }, risk = riskDefaults('mainnet')
const execution: ExecutionConfig = { ...EXECUTION_DEFAULTS, repriceMs: 1_800_000, riskRepriceMs: 60_000, passiveAttempts: 3, maxEntryAttempts: 5, crossSlippage: 0.002, riskSlippage: 0.01, makerFee: 0.00015, takerFee: 0.00045 }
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
  long, short, apy30d: apy, apy7d: apy, apy24h: apy, expectedApy: apy, correlation: 0.8, spreadVol: 0.03, score: apy / 0.03, ...over,
})
const ranking = (...pairs: PairCandidate[]): Ranking => ({ at: NOW, pairs, excluded: [], universe: 5, oiUsd: Object.fromEntries(SNAPSHOTS.map((s) => [s.coin, s.oiUsd])) })
const account = (leg = 5_000): AccountState => ({
  at: NOW, equity: 10_000, maintenanceMargin: 100, openOrders: [],
  positions: leg ? [['L', leg / 100] as const, ['S', -leg / 100] as const].map(([coin, size]) => ({ coin, size, entryPx: 100, mark: 100, unrealizedPnl: 0 })) : [],
})
const held: HeldPair = { id: 'p', long: 'L', short: 'S', openedAt: NOW - DAY, sizes: { L: 50, S: -50 }, entryOiUsd: { L: 5e7, S: 5e7 }, equityAtOpen: 10_000, reason: '', pnl: 0, pnlAtDayHigh: 0 }
type Input = Parameters<typeof decideCycle>[0]
const decide = (over: Partial<Input> = {}) =>
  decideCycle({ ranking: ranking(), held: [held], heldNow: { p: pair('L', 'S', 0.2) }, busy: [], barred: [], account: account(over.held?.length === 0 ? 0 : 5_000), snapshots: SNAPSHOTS, riskState: fresh, strategy, risk, execution, ...over })
const flat = { held: [], heldNow: {} }
const opens = (d: ReturnType<typeof decide>) => d.open.map((o) => `${o.target.long}/${o.target.short}`)

test('size is the smallest of the limits, and says which', () => {
  const size = (over: Partial<Parameters<typeof sizePair>[0]> = {}) => sizePair({ candidate: pair('L', 'S', 0.3, { spreadVol: 0.03 }), equity: 10_000, riskState: fresh, snapshots: SNAPSHOTS, risk, maxPairs: 1, ...over })
  assert.deepEqual(size(), { legNotionalUsd: 5_000, limits: ['gross_leverage'] })
  const wild = size({ candidate: pair('L', 'S', 0.3, { spreadVol: 0.08 }) })
  near(wild.legNotionalUsd, 2_500) // 4 sigma x 8% x $2,500 = $800 = 8% of equity
  assert.deepEqual(wild.limits, ['spread_volatility'])
  const oi = size({ equity: 1e6, snapshots: swap(snap('S', { oiUsd: 6e6 })) })
  assert.deepEqual(oi, { legNotionalUsd: 60_000, limits: ['open_interest'] })
  const volume = size({ equity: 1e6, snapshots: swap(snap('L', { dayVolumeUsd: 6e6 })) })
  assert.deepEqual(volume, { legNotionalUsd: 15_000, limits: ['volume'] })
  assert.deepEqual(size({ riskState: down(0.11) }), { legNotionalUsd: 2_500, limits: ['gross_leverage', 'drawdown_derisk'] })
  assert.equal(size({ riskState: down(0.09) }).legNotionalUsd, 5_000)
  // Five pairs share the leverage equally; the volatility budget grows with independent pairs.
  near(size({ maxPairs: 5 }).legNotionalUsd, 1_000)
  near(size({ maxPairs: 4, candidate: pair('L', 'S', 0.3, { spreadVol: 0.2 }) }).legNotionalUsd, 500)
  for (const bad of [{ equity: NaN }, { equity: 0 }, { snapshots: [] }, { snapshots: swap(snap('S', { oiUsd: NaN })) }, { candidate: pair('L', 'S', 0.3, { spreadVol: NaN }) }])
    assert.equal(size(bad).legNotionalUsd, 0, JSON.stringify(bad))
})

test('from cash: enter the best pair that can be opened, else stay out', () => {
  const r = ranking(pair('L', 'X', 0.5), pair('L', 'Y', 0.3))
  const d = decide({ ...flat, ranking: r })
  assert.deepEqual([opens(d), d.open[0]!.target.legNotionalUsd], [['L/X'], 5_000])
  assert.deepEqual(opens(decide({ ...flat, ranking: r, snapshots: swap(snap('X', { atOiCap: true })) })), ['L/Y'])
  assert.deepEqual(opens(decide({ ...flat, ranking: r, barred: ['X'] })), ['L/Y'])
  assert.deepEqual(opens(decide({ ...flat, ranking: ranking(pair('L', 'X', 0.5)), snapshots: swap(snap('X', { fundingHourly: 0 })) })), [], 'funding has gone since the ranking')
  assert.deepEqual(opens(decide(flat)), [])
  assert.deepEqual(opens(decide({ ...flat, ranking: ranking(pair('L', 'X', 0.5)), account: { ...account(0), equity: 20 } })), []) // $10 legs
})

test('several pairs never share a coin, and pairs being worked keep their slot and coins', () => {
  const five = { ...strategy, maxPairs: 3 }
  const r = ranking(pair('L', 'X', 0.9), pair('L', 'Y', 0.8), pair('Z', 'X', 0.7), pair('Z', 'Y', 0.6), pair('Z', 'S', 0.5))
  const all = swap(snap('Z', { fundingHourly: 0 }))
  assert.deepEqual(opens(decide({ ...flat, ranking: r, strategy: five, snapshots: all })), ['L/X', 'Z/Y'])
  assert.deepEqual(opens(decide({ held: [], heldNow: {}, busy: [held], ranking: r, strategy: five, snapshots: all })), ['Z/X'], 'L and S are taken')
  assert.deepEqual(opens(decide({ held: [], heldNow: {}, busy: [held], ranking: r, snapshots: all })), [], 'the only slot is taken')
})

test('nothing is held or opened while in cash or halted', () => {
  for (const mode of ['cash', 'halted'] as const) {
    const d = decide({ ranking: ranking(pair('L', 'X', 0.5)), riskState: { ...fresh, mode }, strategy: { ...strategy, maxPairs: 3 } })
    assert.deepEqual([opens(d), d.close.map((c) => c.id)], [[], ['p']])
  }
})

test('rotate only when the extra funding covers the hurdle, on either side of it', () => {
  // All four legs trade, even though L is in both pairs. Half the fills are assumed to be maker.
  const cost = switchingCost(5_000, 5_000, risk, execution)
  near(cost, 20_000 * 0.00055)
  const breakEven = 0.2 + (strategy.rotationCostMultiple * cost * 365) / (5_000 * strategy.rotationHorizonDays)
  assert.deepEqual(decide({ ranking: ranking(pair('L', 'X', breakEven - 0.001)) }).close, [])
  const over = decide({ ranking: ranking(pair('L', 'X', breakEven + 0.001)) })
  assert.match(over.close[0]!.reason, /better pair: long L \/ short X/)
  assert.deepEqual(over.open, [], 'the slot is filled next cycle, once the old pair is closed')
})

test('only the weakest pair is swapped, and only when no slot is free', () => {
  const q: HeldPair = { ...held, id: 'q', long: 'X', short: 'Y', sizes: { X: 50, Y: -50 }, entryOiUsd: {} }
  const both = { ...account(), positions: [...account().positions, { coin: 'X', size: 50, entryPx: 100, mark: 100, unrealizedPnl: 0 }, { coin: 'Y', size: -50, entryPx: 100, mark: 100, unrealizedPnl: 0 }] }
  const input = { held: [held, q], heldNow: { p: pair('L', 'S', 0.3), q: pair('X', 'Y', 0.1) }, account: both, ranking: ranking(pair('X', 'Z', 0.95)), snapshots: swap(snap('X', { fundingHourly: 0 })) }
  assert.deepEqual(decide({ ...input, strategy: { ...strategy, maxPairs: 2 } }).close.map((c) => c.id), ['q'])
  const free = decide({ ...input, held: [held], strategy: { ...strategy, maxPairs: 2 } })
  assert.deepEqual([free.close, opens(free)], [[], ['X/Z']])
})

test('rotation compares dollars and score, not just the rate', () => {
  const small = pair('L', 'X', 0.8, { spreadVol: 0.08 }) // half the size
  assert.deepEqual(decide({ ranking: ranking(small), heldNow: { p: pair('L', 'S', 0.4, { score: 0 }) } }).close, [])
  assert.deepEqual(decide({ ranking: ranking(pair('L', 'X', 0.9, { score: 0.1 })) }).close, [])
})

test('a pair is kept while it pays anything, and left once it stops or its market thins out', () => {
  const now = (apy: number) => ({ heldNow: { p: pair('L', 'S', apy) } })
  assert.deepEqual(decide(now(0.02)).close, [], 'below the 9% entry floor is no reason to leave')
  assert.match(decide(now(-0.01)).close[0]!.reason, /fell to -1\.0% APY, under the 0\.0% exit floor/)
  const closed = (over: Partial<Input>) => decide(over).close.map((c) => c.id)
  assert.deepEqual(closed({ snapshots: swap(snap('S', { delisted: true })) }), ['p'])
  assert.deepEqual(closed({ snapshots: SNAPSHOTS.filter((s) => s.coin !== 'S') }), ['p'])
  assert.deepEqual(closed({ snapshots: swap(snap('S', { oiUsd: 3e7 })) }), ['p']) // down 40% since entry
  // Between half the entry floor and the floor: too small to enter, not a reason to leave.
  const thin = (oi: number, entry: number) => ({ held: [{ ...held, entryOiUsd: { L: 5e7, S: entry } }], snapshots: swap(snap('S', { oiUsd: oi })) })
  assert.deepEqual(closed(thin(4e6, 6e6)), [])
  assert.deepEqual(closed(thin(2.4e6, 4e6 - 1)), ['p'])
})

test('missing data for a held pair means hold; a missing leg means get out', () => {
  assert.deepEqual(decide({ heldNow: { p: null } }).close, [])
  assert.deepEqual(decide({ account: { ...account(), equity: NaN } }).close, [])
  const naked = account()
  naked.positions.pop()
  assert.deepEqual(decide({ account: naked }).close.map((c) => c.id), ['p'])
})

test('resize only outside the band, and never up in a drawdown or at the cap', () => {
  const resized = (over: Partial<Input>) => decide(over).resize.map((x) => x.target.legNotionalUsd)
  assert.deepEqual(resized({ account: account(4_100) }), [])
  assert.deepEqual(resized({ account: account(3_900) }), [5_000])
  assert.deepEqual(resized({ account: account(6_100) }), [5_000])
  assert.deepEqual(resized({ account: account(3_900), riskState: down(0.12) }), [])
  assert.deepEqual(resized({ account: account(6_100), riskState: down(0.12) }), [5_000])
  assert.deepEqual(resized({ account: account(3_900), snapshots: swap(snap('S', { atOiCap: true })) }), [])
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
