import assert from 'node:assert/strict'
import { test } from 'node:test'
import { riskDefaults, strategyDefaults } from '../src/risk/config.ts'
import { rankPairs, refreshRanking, toSeries } from '../src/risk/signals.ts'
import type { CoinHistory } from '../src/risk/signals.ts'
import { CachedHistory } from '../src/risk/history.ts'
import { DAY, HOUR } from '../src/types.ts'
import type { AssetSnapshot, FundingPoint, MarketData } from '../src/types.ts'

const NOW = Date.UTC(2026, 5, 10, 0, 10)
const TODAY = Date.UTC(2026, 5, 10)
const strategy = strategyDefaults('mainnet'), risk = riskDefaults('mainnet')
const near = (a: number, b: number, tolerance = 1e-9) => assert.ok(Math.abs(a - b) < tolerance, `${a} is not ${b}`)
const hourly = (apy: number) => apy / 8760

const snap = (coin: string, over: Partial<AssetSnapshot> = {}): AssetSnapshot => ({
  coin, assetId: 0, szDecimals: 2, maxLeverage: 10, isolatedOnly: false, delisted: false, mark: 100, mid: 100, oracle: 100,
  fundingHourly: 0, oiUsd: 5e7, dayVolumeUsd: 5e7, atOiCap: false, ...over,
})
/** `ret(k)` is the return on the day k days ago (1 = yesterday); `apy(h)` the annualized rate paid h hours ago. */
function history(coin: string, apy: number | ((hoursAgo: number) => number), ret: (daysAgo: number) => number, days = 30): CoinHistory {
  const funding = [], candles = []
  for (let h = days * 24 - 1; h >= 0; h--) funding.push({ t: TODAY - h * HOUR + 37, rate: hourly(typeof apy === 'number' ? apy : apy(h)) })
  let c = 100
  for (let k = days; k >= 1; k--) candles.push({ t: TODAY - k * DAY, o: c, h: c, l: c, c: (c *= 1 + ret(k)), volumeUsd: 1e7 })
  candles.push({ t: TODAY, o: c, h: c, l: c, c: c * 3, volumeUsd: 1 }) // today's unfinished candle, with a wild price
  return { coin, funding, candles }
}
const wave = (k: number) => 0.02 * Math.sin(k * 1.7)
const other = (k: number) => 0.02 * Math.sin(k * 0.9 + 1)
const rank = (histories: CoinHistory[], over: Partial<Parameters<typeof rankPairs>[0]> = {}) =>
  rankPairs({ histories, snapshots: histories.map((h) => snap(h.coin)), strategy, risk, now: NOW, ...over })

test('funding is annualized from hourly payments, and the higher-funding coin is shorted', () => {
  const { pairs } = rank([history('HIGH', 0.5, wave), history('LOW', 0.1, wave)])
  assert.equal(pairs.length, 1)
  assert.deepEqual([pairs[0]!.long, pairs[0]!.short], ['LOW', 'HIGH'])
  near(pairs[0]!.apy30d, 0.4)
  near(pairs[0]!.expectedApy, 0.4)
})

test('expected funding is the worst of the three windows, and each must clear the floor', () => {
  const fading = history('FADE', (h) => (h < 24 ? 0.2 : h < 168 ? 0.4 : 3), wave)
  const flat = history('FLAT', 0, wave)
  const p = rank([fading, flat]).pairs[0]!
  near(p.apy24h, 0.2)
  near(p.apy7d, (24 * 0.2 + 144 * 0.4) / 168)
  assert.ok(p.apy30d > 2)
  near(p.expectedApy, 0.2)
  assert.equal(rank([history('FADE', (h) => (h < 24 ? 0.08 : 3), wave), flat]).pairs.length, 0)
})

test('the better hedge ranks first, through its lower spread volatility', () => {
  const loose = { ...strategy, minCorrelation: -1 }
  const { pairs } = rank([history('BASE', 0, wave), history('SAME', 0.3, wave), history('INVERSE', 0.3, (k) => -wave(k))], { strategy: loose })
  assert.equal(pairs[0]!.short, 'SAME')
  near(pairs[0]!.correlation, 1, 1e-6)
  near(pairs[0]!.spreadVol, 0, 1e-6)
  const inverse = pairs.find((p) => p.short === 'INVERSE')!
  near(inverse.correlation, -1, 1e-6)
  near(pairs[0]!.score, 0.3 / 0.01, 1e-6) // volatility is floored at 1% a day
  near(inverse.score, 0.3 / inverse.spreadVol, 1e-9)
  assert.ok(!rank([history('BASE', 0, wave), history('INVERSE', 0.3, (k) => -wave(k))]).pairs.length)
})

test('returns are matched by date for a coin listed later', () => {
  // Same moves on the same dates; matching by array position instead would give a correlation near zero.
  const p = rank([history('OLD', 0, wave, 30), history('NEW', 0.3, wave, 22)]).pairs[0]!
  near(p.correlation, 1, 1e-6)
  assert.ok(rank([history('OLD', 0, other, 30), history('NEW', 0.3, wave, 22)]).pairs.every((q) => q.correlation < 0.9))
})

test('a new listing is compared over the hours both coins existed', () => {
  // OLD paid 100% APY before NEW was listed and 0 since: against NEW it is worth 0, not the difference of two different months.
  const p = rank([history('OLD', (h) => (h >= 22 * 24 ? 1 : 0), wave, 30), history('NEW', 0.3, wave, 22)]).pairs[0]!
  near(p.apy30d, 0.3)
})

test('only completed daily candles count', () => {
  const s = toSeries(history('A', 0, wave), strategy, NOW)
  assert.ok(typeof s === 'object')
  assert.equal(s.returns.length, 29)
  near(s.returns.at(-1)!, wave(1), 1e-9) // yesterday, not today's tripled price
})

test('short or patchy histories are excluded with a reason', () => {
  const gap = history('GAP', 0.3, wave)
  gap.funding = gap.funding.slice(0, -100)
  const r = rank([history('A', 0, wave), history('YOUNG', 0.3, wave, 20), gap])
  assert.equal(r.universe, 1)
  assert.match(r.excluded.find((x) => x.coin === 'YOUNG')!.reason, /only 20 days/)
  assert.match(r.excluded.find((x) => x.coin === 'GAP')!.reason, /gaps/)
})

test('one absurd funding rate neither tops the ranking on size alone nor flattens the rest', () => {
  const { pairs } = rank([history('BASE', 0, wave), history('WILD', 50, (k) => wave(k) + other(k)), history('GOOD', 1.2, wave)])
  assert.equal(pairs[0]!.short, 'GOOD') // both are capped at 100%, so the better hedge wins
  assert.equal(pairs[0]!.expectedApy, 1)
})

test('illiquid, capped, isolated and delisted coins are left out, but the held pair is still measured', () => {
  const histories = ['A', 'B', 'C', 'D', 'E', 'F'].map((c, i) => history(c, i / 5, wave))
  const snapshots = [snap('A'), snap('B', { oiUsd: 4.9e6 }), snap('C', { dayVolumeUsd: 1e6 }), snap('D', { atOiCap: true }), snap('E', { isolatedOnly: true }), snap('F', { delisted: true })]
  const r = rank(histories, { snapshots, held: [{ id: 'p', long: 'A', short: 'B' }] })
  assert.equal(r.pairs.length, 0)
  assert.deepEqual(r.excluded.map((x) => x.coin), ['B', 'C', 'D', 'E', 'F'])
  near(r.held.p!.apy30d, 0.2)
  assert.equal(rank(histories, { snapshots, held: [{ id: 'p', long: 'A', short: 'GONE' }] }).held.p, null)
})

function market(over: { fail?: string[]; coins?: string[] } = {}) {
  const coins = over.coins ?? ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'SMALL']
  const loaded: string[] = []
  const get = (coin: string) => history(coin, coins.indexOf(coin) / 10, wave)
  const m: MarketData = {
    snapshots: async () => coins.map((c) => snap(c, c === 'SMALL' ? { oiUsd: 1e6 } : {})),
    fundingHistory: async (coin) => {
      loaded.push(coin)
      if (over.fail?.includes(coin)) throw new Error('429')
      return get(coin).funding
    },
    dailyCandles: async (coin) => get(coin).candles,
    book: async () => ({ bids: [], asks: [] }),
  }
  return { m, loaded }
}

test('refreshRanking loads only what passes the liquidity filter, plus the held coins', async () => {
  const a = market()
  const r = await refreshRanking({ market: a.m, strategy, risk, now: NOW })
  assert.ok(!a.loaded.includes('SMALL'))
  assert.equal(r.universe, 10)
  assert.deepEqual(r.held, {})
  assert.equal(r.pairs[0]!.short, 'J')
  assert.equal(r.oiUsd.A, 5e7)
  const b = market()
  const held = (await refreshRanking({ market: b.m, strategy, risk, now: NOW, held: [{ id: 'p', long: 'A', short: 'SMALL' }] })).held.p
  assert.ok(b.loaded.includes('SMALL'))
  near(held!.apy30d, 1)
})

test('a few failed loads are excluded with a reason; many stop the ranking', async () => {
  const r = await refreshRanking({ market: market({ fail: ['J'] }).m, strategy, risk, now: NOW })
  assert.match(r.excluded.find((x) => x.coin === 'J')!.reason, /failed to load: 429/)
  assert.ok(r.pairs.every((p) => p.short !== 'J'))
  await assert.rejects(refreshRanking({ market: market({ fail: ['H', 'I', 'J'] }).m, strategy, risk, now: NOW }), /3 of 10 coins/)
  await assert.rejects(refreshRanking({ market: market({ coins: [] }).m, strategy, risk, now: NOW }), /no markets/)
})

test('the history cache asks only for new payments, and gives the same answer as asking for everything', async () => {
  const asked: [number, number][] = []
  let candles = 0
  const at = (end: number): FundingPoint[] => Array.from({ length: 800 }, (_, i) => ({ t: TODAY + (i - 760) * HOUR + 37, rate: i })).filter((p) => p.t <= end)
  const cache = new CachedHistory({
    snapshots: async () => [], book: async () => ({ bids: [], asks: [] }),
    fundingHistory: async (_, start, end) => { asked.push([start, end]); return at(end).filter((p) => p.t > start) },
    dailyCandles: async () => { candles++; return [] },
  })
  for (const h of [0, 1, 1, 3, 26]) {
    const now = NOW + h * HOUR, start = now - 31 * DAY
    assert.deepEqual(await cache.fundingHistory('A', start, now), at(now).filter((p) => p.t > start))
    await cache.dailyCandles('A', start, now)
  }
  assert.equal(asked.length, 4) // the repeat within the hour cost nothing
  assert.ok(asked.slice(1).every(([start, end]) => end - start < 25 * HOUR))
  assert.equal(candles, 2) // once a UTC day
})
