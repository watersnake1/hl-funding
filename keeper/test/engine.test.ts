import assert from 'node:assert/strict'
import { test } from 'node:test'
import { riskDefaults, strategyDefaults, validateRiskConfig, validateStrategyConfig } from '../src/risk/config.ts'
import { applyFlows, applyVerdict, assessRisk, canOpen, initRiskState, markPairs, markToMarket, resume, startNewCycle, suspectReading, totalDrawdown } from '../src/risk/engine.ts'
import { DAY, HOUR } from '../src/types.ts'
import type { AccountState, AssetSnapshot, HeldPair, RiskState, Transfer } from '../src/types.ts'

const NOON = Date.UTC(2026, 5, 10, 12)
const risk = riskDefaults('mainnet')
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`)
const flow = (usd: number): Transfer => ({ at: NOON, usd, kind: 'deposit', hash: '0x' })
const snap = (coin: string, over: Partial<AssetSnapshot> = {}): AssetSnapshot => ({
  coin, assetId: 0, szDecimals: 2, maxLeverage: 10, isolatedOnly: false, delisted: false, mark: 100, mid: 100, oracle: 100,
  fundingHourly: 0.00001, oiUsd: 5e7, dayVolumeUsd: 5e7, atOiCap: false, ...over,
})
const held: HeldPair = { id: 'p', long: 'A', short: 'B', openedAt: NOON - DAY, sizes: { A: 40, B: -40 }, entryOiUsd: { A: 5e7, B: 5e7 }, equityAtOpen: 10_000, reason: '', pnl: 0, pnlAtDayHigh: 0 }
const account = (equity: number, sizes: Record<string, number> = { A: 40, B: -40 }, maintenanceMargin = 400): AccountState => ({
  at: NOON, equity, maintenanceMargin, openOrders: [], positions: Object.entries(sizes).map(([coin, size]) => ({ coin, size, entryPx: 100, mark: 100, unrealizedPnl: 0 })),
})
const snapshots = [snap('A'), snap('B', { fundingHourly: 0.00003 })]
const assess = (state: RiskState, over: Partial<Parameters<typeof assessRisk>[0]> = {}) =>
  assessRisk({ state, account: account(state.units * state.index), held: [held], snapshots, risk, working: new Set(), ...over })
/** Equity path within one day. */
const path = (...equities: number[]) => equities.reduce((s, e, i) => markToMarket(s, e, NOON + i * 60_000), initRiskState(equities[0]!, NOON))

test('a deposit or withdrawal is neither profit nor drawdown, even when prices moved since the last mark', () => {
  let s = path(10_000)
  // $5,000 out, and the pair lost $100 in the same minute: the exchange reports 4,900.
  s = applyFlows(s, [flow(-5_000)], 4_900 + 5_000)
  s = markToMarket(s, 4_900, NOON + 60_000)
  near(s.index, 0.99)
  near(totalDrawdown(s), 0.01)
  s = markToMarket(applyFlows(s, [flow(20_000)], 4_900), 24_900, NOON + 120_000)
  near(s.index, 0.99)
  near(s.highWater, 1)
  assert.equal(assess(s).action, 'none')
})

test('emptying and refilling the account keeps the index', () => {
  let s = path(10_000, 9_500)
  s = markToMarket(applyFlows(s, [flow(-9_500)], 9_500), 0, NOON + HOUR)
  near(s.index, 0.95)
  s = markToMarket(applyFlows(s, [flow(3_000)], 0), 3_000, NOON + 2 * HOUR)
  near(s.index, 0.95)
  near(s.units, 3_000 / 0.95)
})

test('the new UTC day opens at the last mark of the old one', () => {
  let s = markToMarket(path(10_000), 10_500, Date.UTC(2026, 5, 10, 23, 59))
  s = markToMarket(s, 9_600, Date.UTC(2026, 5, 11, 0, 1)) // gapped down over midnight
  assert.equal(s.day, '2026-06-11')
  near(s.dayOpen, 1.05)
  near(s.dayHigh, 1.05)
  assert.equal(assess(s).action, 'cash') // 8.6% down on the day
  // Keeper off for three days: the loss is still seen.
  s = markToMarket(path(10_000), 9_100, NOON + 3 * DAY)
  near(s.dayOpen, 1)
})

const closes = (v: ReturnType<typeof assess>) => v.close.map((c) => `${c.id}: ${c.reason}`)

test('each rung of the ladder', () => {
  const quiet = assess(path(10_000, 9_510))
  assert.deepEqual([quiet.action, quiet.close], ['none', []])
  for (const s of [path(10_000, 9_500), path(10_000, 11_000, 10_400), path(10_000, 9_201)]) {
    const v = assess(s)
    assert.deepEqual([v.action, closes(v)], ['none', ['p: intraday_drawdown']])
  }
  assert.equal(assess(path(10_000, 9_200)).action, 'cash')
  const halt = assess(path(10_000, 8_000))
  assert.equal(halt.action, 'halt')
  assert.deepEqual(halt.breaches.map((b) => b.rule), ['total_drawdown', 'daily_drawdown', 'intraday_drawdown'])
})

test('an intraday fall closes the pair that caused it, not the one that has lost most since it was opened', () => {
  const other: HeldPair = { ...held, id: 'q', long: 'C', short: 'D', sizes: { C: 10, D: -10 }, entryOiUsd: {} }
  const at = (e: number, p: number, q: number): AccountState => ({ ...account(e), positions: [
    { coin: 'A', size: 40, entryPx: 100, mark: 100, unrealizedPnl: p }, { coin: 'B', size: -40, entryPx: 100, mark: 100, unrealizedPnl: 0 },
    { coin: 'C', size: 10, entryPx: 100, mark: 100, unrealizedPnl: q }, { coin: 'D', size: -10, entryPx: 100, mark: 100, unrealizedPnl: 0 },
  ] })
  // p was already down $900 this morning. q is the one that falls today.
  let s = path(10_000), pairs = markPairs([held, other], at(10_000, -900, 100), s, s)
  const next = markToMarket(s, 9_450, NOON + HOUR)
  pairs = markPairs(pairs, at(9_450, -880, -470), s, next)
  const v = assessRisk({ state: next, account: at(9_450, -880, -470), held: pairs, snapshots: ['A', 'B', 'C', 'D'].map((c) => snap(c)), risk, working: new Set() })
  assert.deepEqual([v.action, closes(v)], ['none', ['q: intraday_drawdown']])
  // Over midnight, falls are measured from the last mark of the old day.
  const morning = markToMarket(next, 9_440, NOON + DAY)
  assert.equal(markPairs(pairs, at(9_440, -890, -470), next, morning)[0]!.pnlAtDayHigh, -880)
})

test('a slow decline reaches the halt without any bad day', () => {
  let s = initRiskState(10_000, NOON)
  let e = 10_000, i = 0
  while (assess(s).action === 'none' && i < 50) s = markToMarket(s, (e *= 0.98), NOON + ++i * DAY)
  assert.equal(assess(s).action, 'halt')
  near(1 - s.index, 1 - 0.98 ** 12)
})

test('an intraday stop does not fire again on the pairs that remain, but the daily limit still counts the whole loss', () => {
  let s = path(10_000, 9_450)
  s = applyVerdict(s, assess(s), NOON)
  assert.equal(s.mode, 'active')
  assert.deepEqual(assess(s).close, [])
  s = markToMarket(s, 9_190, NOON + HOUR) // only 2.8% more
  assert.equal(assess(s).action, 'cash')
})

test('closing a pair for another reason does not reset the intraday limit', () => {
  const s = path(10_000, 9_600)
  const v = assess(s, { snapshots: [snap('A', { delisted: true }), snap('B')] })
  assert.deepEqual(closes(v), ['p: delisted'])
  assert.equal(applyVerdict(s, v, NOON).dayHigh, 1)
})

test('cash lasts until the next UTC day', () => {
  let s = path(10_000, 9_100)
  s = applyVerdict(s, assess(s), NOON)
  assert.equal(s.mode, 'cash')
  assert.match(s.modeReason!, /9\.0% since the day opened/)
  assert.equal(canOpen(s).ok, false)
  assert.equal(startNewCycle(s, NOON + HOUR).mode, 'cash') // same day: the loss still counts
  // Still closing: repeat the exit. Flat: nothing left to do.
  assert.equal(assess(s).action, 'cash')
  assert.equal(assess(s, { held: [], account: account(9_100, {}) }).action, 'none')
  const next = startNewCycle(markToMarket(s, 9_100, NOON + DAY), NOON + DAY)
  assert.equal(next.mode, 'active')
  assert.equal(next.modeReason, undefined)
  assert.equal(assess(next).action, 'none')
  assert.equal(canOpen(next).ok, true)
})

test('a halt latches until a person resumes, then drawdowns restart from there', () => {
  let s = path(10_000, 7_900)
  s = applyVerdict(s, assess(s), NOON)
  assert.equal(s.mode, 'halted')
  s = startNewCycle(markToMarket(s, 7_900, NOON + 5 * DAY), NOON + 5 * DAY)
  assert.equal(s.mode, 'halted')
  assert.equal(canOpen(s).ok, false)
  assert.equal(assess(s, { held: [], account: account(7_900, {}) }).action, 'none')
  s = resume(s, NOON + 5 * DAY)
  assert.equal(s.mode, 'active')
  near(totalDrawdown(s), 0)
  assert.equal(assess(s).action, 'none')
  const cash: RiskState = { ...path(10_000, 9_000), mode: 'cash' }
  assert.equal(resume(cash, NOON), cash)
})

test('a halt can still follow a cash stop, but cash never softens a halt', () => {
  const s: RiskState = { ...path(10_000, 7_900), mode: 'cash' }
  assert.equal(assess(s, { held: [], account: account(7_900, {}) }).action, 'halt')
  const halted: RiskState = { ...s, mode: 'halted' }
  assert.equal(applyVerdict(halted, { ...assess(path(10_000, 9_100)) }, NOON).mode, 'halted')
})

test('an unreadable or empty account is flagged, not treated as a wipe-out', () => {
  for (const equity of [0, NaN, -5, Infinity]) {
    const before = path(10_000)
    const s = markToMarket(before, equity, NOON + 60_000)
    assert.equal(s, before)
    const v = assess(s, { account: account(equity, {}) })
    assert.equal(v.action, 'none')
    assert.deepEqual(v.breaches.map((b) => b.rule), ['warn_bad_data'])
  }
  assert.throws(() => initRiskState(0, NOON))
  assert.throws(() => initRiskState(NaN, NOON))
  // A real 60% loss is not "bad data".
  assert.equal(assess(path(10_000, 4_000)).action, 'halt')
  // One bad price must not switch off the drawdown limits.
  const broken = account(9_000)
  broken.positions[0]!.mark = NaN
  assert.equal(assess(path(10_000, 9_000), { account: broken }).action, 'cash')
})

test('suspectReading catches a balance that vanished or a transfer not yet reported', () => {
  const previous = account(10_000)
  const ask = (equity: number, flowsUsd = 0, mark = 100) => {
    const current = account(equity)
    current.positions[1]!.mark = mark
    return suspectReading({ previous, current, snapshots, flowsUsd })
  }
  assert.equal(ask(5_000), true)
  assert.equal(ask(5_000, -5_000), false)
  assert.equal(ask(10_000, 5_000), true)
  assert.equal(ask(9_200, 0, 120), false) // the short rose 20%: $800 lost for real
  assert.equal(ask(0), true)
})

test('margin and leverage limits', () => {
  const s = path(10_000)
  assert.equal(assess(s, { account: account(10_000, undefined, 3_600) }).breaches[0]!.rule, 'margin_ratio')
  assert.equal(assess(s, { account: account(10_000, { A: 60, B: -60 }), held: [{ ...held, sizes: { A: 60, B: -60 } }] }).action, 'none')
  const v = assess(s, { account: account(10_000, { A: 80, B: -80 }), held: [{ ...held, sizes: { A: 80, B: -80 } }] })
  assert.deepEqual([v.action, v.breaches[0]!.rule], ['cash', 'gross_leverage'])
})

test('a leg that vanished or shrank gets that pair closed, unless its orders are being worked', () => {
  const s = path(10_000)
  for (const sizes of [{ A: 40 }, { B: -40 }, {}, { A: 40, B: -20 }, { A: 40, B: 40 }] as Record<string, number>[]) {
    const v = assess(s, { account: account(10_000, sizes) })
    assert.deepEqual([v.action, closes(v)], ['none', ['p: leg_mismatch']], JSON.stringify(sizes))
    assert.deepEqual(assess(s, { account: account(10_000, sizes), working: new Set(['p']) }).close, [])
  }
  assert.deepEqual(assess(s, { account: account(10_000, { A: 38, B: -41 }) }).close, [])
})

test('open interest collapse and delisting close the pair; reversed funding only warns', () => {
  const s = path(10_000)
  assert.deepEqual(assess(s, { snapshots: [snap('A'), snap('B', { oiUsd: 3.1e7 })] }).close, [])
  assert.deepEqual(closes(assess(s, { snapshots: [snap('A'), snap('B', { oiUsd: 3e7 })] })), ['p: oi_collapse'])
  assert.deepEqual(closes(assess(s, { snapshots: [snap('A', { delisted: true }), snap('B')] })), ['p: delisted'])
  const v = assess(s, { snapshots: [snap('A'), snap('B', { fundingHourly: -0.001 })] })
  assert.deepEqual([v.action, v.close, v.breaches[0]!.rule], ['none', [], 'warn_funding_reversed'])
  assert.equal(assess(s, { snapshots: [snap('A')] }).breaches[0]!.rule, 'warn_no_snapshot')
})

test('the defaults are valid and bad settings are refused', () => {
  for (const network of ['mainnet', 'testnet'] as const) {
    validateRiskConfig(riskDefaults(network))
    validateStrategyConfig(strategyDefaults(network))
  }
  assert.throws(() => validateRiskConfig({ ...risk, intradayDrawdown: 0.08 }), /intradayDrawdown must be below/)
  assert.throws(() => validateRiskConfig({ ...risk, dailyDrawdown: 8 }), /dailyDrawdown must be above 0/)
  assert.throws(() => validateRiskConfig({ ...risk, dailyDrawdown: 0.25 }), /dailyDrawdown must be below totalDrawdown/)
  assert.throws(() => validateRiskConfig({ ...risk, deriskDrawdown: 0.2 }), /deriskDrawdown/)
  assert.throws(() => validateRiskConfig({ ...risk, maxShareOfOi: NaN }), /maxShareOfOi/)
  assert.throws(() => validateRiskConfig({ ...risk, exchangeLeverage: 1, maxGrossLeverage: 2 }), /exchangeLeverage/)
  assert.throws(() => validateStrategyConfig({ ...strategyDefaults('mainnet'), minApy: 9 * 10 }), /minApy/)
})
