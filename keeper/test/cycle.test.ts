/** The whole keeper together: real risk engine, executor, paper exchange and audit log on a scripted market. */
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { AuditLog, parseCsv, verifyJournal } from '../src/audit.ts'
import { loadConfig } from '../src/config.ts'
import { emptyState, Keeper, type KeeperState } from '../src/cycle.ts'
import { newPaperBook, PaperExchange, type PaperBook } from '../src/exchange/paper.ts'
import { resume } from '../src/risk/engine.ts'
import { PearError, type PearRouter } from '../src/exchange/pear.ts'
import { FakePear } from './fakePear.ts'
import { DAY, HOUR, type AssetSnapshot, type AuditEvent, type Book, type Candle, type FundingPoint, type LimitOrder, type MarketData } from '../src/types.ts'

const T0 = Date.UTC(2026, 11, 1, 0, 3)
const MIN = 60_000

interface CoinSpec { px: number; apy: number; oi: number }

class Market implements MarketData {
  now = T0
  tick = 0
  /** With no wiggle the touch never moves, so passive orders never fill. */
  wiggle = true
  readonly coins: Record<string, CoinSpec>
  constructor(coins: Record<string, CoinSpec>) { this.coins = coins }
  /** Swings that widen for ten ticks and start over, so the market trades through most resting orders. */
  px(coin: string) { return this.coins[coin]!.px * (1 + (this.wiggle ? (this.tick % 2 ? 1 : -1) * 0.0006 * ((this.tick % 10) + 1) : 0)) }
  async snapshots(): Promise<AssetSnapshot[]> {
    return Object.entries(this.coins).map(([coin, c], i) => ({
      coin, assetId: i, szDecimals: 4, maxLeverage: 10, isolatedOnly: false, delisted: false, mark: this.px(coin), mid: this.px(coin), oracle: this.px(coin),
      fundingHourly: c.apy / 8760, oiUsd: c.oi, dayVolumeUsd: 50e6, atOiCap: false,
    }))
  }
  async fundingHistory(coin: string, start: number, end: number): Promise<FundingPoint[]> {
    const out = []
    for (let t = Math.floor(start / HOUR) * HOUR + HOUR; t <= end; t += HOUR) out.push({ t, rate: this.coins[coin]!.apy / 8760 })
    return out
  }
  async dailyCandles(coin: string, start: number, end: number): Promise<Candle[]> {
    const out = []
    // A market factor shared by all coins, plus a little of each coin's own.
    const own = coin.charCodeAt(0)
    for (let t = Math.ceil(start / DAY) * DAY; t <= end; t += DAY) {
      const d = t / DAY
      const c = 100 * (1 + 0.05 * Math.sin(d * 1.3) + 0.004 * Math.sin(d * own))
      out.push({ t, o: c, h: c, l: c, c, volumeUsd: 50e6 })
    }
    return out
  }
  async book(coin: string): Promise<Book> {
    const p = this.px(coin)
    return { bids: [{ px: p * 0.9998, sz: 1e6 }], asks: [{ px: p * 1.0002, sz: 1e6 }] }
  }
}

const COINS = () => ({
  AAA: { px: 100, apy: -0.4, oi: 100e6 }, BBB: { px: 50, apy: 0.4, oi: 100e6 }, CCC: { px: 20, apy: -0.1, oi: 100e6 }, DDD: { px: 10, apy: 0.2, oi: 100e6 },
  EEE: { px: 30, apy: -0.02, oi: 100e6 }, FFF: { px: 40, apy: 0.1, oi: 100e6 },
})

/** Two pairs at a time: AAA/BBB and CCC/DDD qualify first, with EEE/FFF in reserve. */
function setup(t: { after: (f: () => void) => void }, maxPairs = 2) {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-'))
  const market = new Market(COINS())
  const config = loadConfig('mainnet', '/nonexistent')
  config.strategy.maxPairs = maxPairs
  const audit = new AuditLog({ dataDir: dir, network: 'mainnet', kind: 'paper' })
  t.after(() => { audit.close(); rmSync(dir, { recursive: true }) })
  const placed: LimitOrder[] = []
  const world = {
    market, config, audit, placed, dir: audit.dir, saved: null as KeeperState | null, book: newPaperBook(10_000) as PaperBook, ex: null as unknown as PaperExchange, keeper: null as unknown as Keeper, pear: undefined as FakePear | undefined,
    /** A new process: only what was saved survives. */
    restart(state?: KeeperState) {
      world.book = structuredClone(world.book)
      world.ex = new PaperExchange({ market, book: world.book, now: () => market.now })
      const place = world.ex.place.bind(world.ex)
      world.ex.place = (o) => { placed.push(...o); return place(o) }
      world.keeper = new Keeper({ ex: world.ex, config, state: state ?? structuredClone(world.saved!), audit, save: (s) => { world.saved = structuredClone(s) }, now: () => market.now, ...(world.pear && { pear: world.pear as unknown as PearRouter }) })
    },
    async run(minutes: number) {
      for (let i = 0; i < minutes; i++) {
        await world.keeper.tick()
        await world.keeper.settled()
        market.now += MIN
        market.tick++
      }
    },
    async skipTo(ms: number) {
      // Sparse ticks through a quiet stretch.
      while (market.now < ms) { market.now = Math.min(ms, market.now + 20 * MIN); await world.keeper.tick(); await world.keeper.settled() }
    },
    state: () => world.keeper.s,
    events: (kind: string): AuditEvent[] => readdirSync(join(world.dir, 'journal')).filter((f) => f.endsWith('.jsonl')).sort()
      .flatMap((f) => readFileSync(join(world.dir, 'journal', f), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as AuditEvent)).filter((e) => e.kind === kind),
    csv(name: string) {
      const [head, ...rows] = parseCsv(readFileSync(join(world.dir, name), 'utf8'))
      return rows.map((r) => Object.fromEntries(head!.map((h, i) => [h, r[i]!])))
    },
  }
  world.restart(emptyState(market.now))
  return world
}
type World = ReturnType<typeof setup>

const nextDay = (w: World) => Math.floor(w.market.now / DAY + 1) * DAY + 3 * MIN
const positions = async (w: World) => Object.fromEntries((await w.ex.account()).positions.map((p) => [p.coin, p.size]))
const held = (w: World) => w.state().slots.map(({ pair }) => `${pair.long}/${pair.short}`).sort()
const idle = (w: World) => w.state().slots.every((x) => !x.plan && !x.exit)
const slot = (w: World, long: string) => w.state().slots.find((x) => x.pair.long === long)!
/** Move a pair's long down so the account loses this fraction of equity. */
function lose(w: World, long: string, fraction: number) {
  const { pair } = slot(w, long)
  w.market.coins[long]!.px *= 1 - (fraction * w.state().mark.equity) / (pair.sizes[long]! * w.market.coins[long]!.px)
}

test('fills its slots with the best pairs, post-only, holds them, and the books reconcile', async (t) => {
  const w = setup(t)
  await w.run(15)
  assert.deepEqual(held(w), ['AAA/BBB', 'CCC/DDD'])
  assert.ok(idle(w))
  assert.ok(w.placed.every((o) => o.tif === 'Alo'))
  const p = await positions(w)
  // 1x over two pairs is $2,500 a leg.
  for (const [coin, px] of [['AAA', 100], ['BBB', -50], ['CCC', 20], ['DDD', -10]] as const) assert.ok(Math.abs(p[coin]! * px - 2500) < 20, `${coin} ${p[coin]}`)

  const orders = w.placed.length
  await w.skipTo(nextDay(w) + 3 * HOUR)
  assert.deepEqual(held(w), ['AAA/BBB', 'CCC/DDD'], 'still the best: nothing traded')
  assert.equal(w.placed.length, orders)
  const [day] = w.csv('pnl_daily.csv')
  assert.equal(day!.day, '2026-12-01')
  assert.ok(Number(day!.funding) > 6, '80% and 30% APY on $2,500 for a day')
  assert.ok(Math.abs(Number(day!.unexplained)) < 0.5, `unexplained ${day!.unexplained}`)
  assert.deepEqual(verifyJournal(w.dir).problems, [])
  // Every payment is booked to the pair that held the coin.
  assert.ok(w.csv('funding.csv').every((f) => f.pair_id!.includes(f.coin!)))
})

test('it decides again every hour, just after the funding payment', async (t) => {
  const w = setup(t)
  await w.skipTo(T0 + 5 * HOUR)
  const decisions = w.events('decision').filter((e) => /pairs kept/.test(e.reason))
  // The first refresh ran past the hour here, so it was done again rather than used late.
  assert.deepEqual(decisions.map((e) => new Date(e.at).getUTCHours()), [1, 2, 3, 4])
  assert.ok(decisions.every((e) => e.at % HOUR >= 2 * MIN))
})

test('unfilled entries are re-posted as maker every 30 minutes, then cross', async (t) => {
  const w = setup(t, 1)
  w.market.wiggle = false
  await w.run(30)
  assert.equal(w.placed.length, 2, 'nothing is repriced before 30 minutes')
  await w.run(50)
  assert.deepEqual(w.placed.map((o) => o.tif), Array(6).fill('Alo'))
  await w.run(20)
  assert.deepEqual(w.placed.slice(6).map((o) => o.tif), ['Gtc', 'Gtc'])
  assert.ok(idle(w) && held(w).length === 1)
})

test('an intraday stop closes only the pair that fell, bars its coins for a day, and refills the slot', async (t) => {
  const w = setup(t)
  await w.run(15)
  await w.skipTo(nextDay(w) + HOUR)
  await w.run(10) // past this hour's decision
  lose(w, 'AAA', 0.056)
  await w.run(5)
  assert.deepEqual(held(w), ['CCC/DDD'])
  assert.equal(w.state().risk!.mode, 'active')
  const [pair] = w.csv('pairs.csv')
  assert.match(pair!.close_reason!, /intraday_drawdown/)
  assert.ok(Number(pair!.net_pnl) < -500)
  const stopped = w.market.now
  await w.run(75)
  assert.deepEqual(held(w), ['CCC/DDD', 'EEE/FFF'], 'AAA and BBB pay more, but are barred')
  await w.skipTo(stopped + DAY)
  assert.ok(!held(w).includes('AAA/BBB'))
  await w.run(200)
  assert.ok(held(w).includes('AAA/BBB'), 'allowed again, and worth rotating to')
})

test('8% daily stop closes everything until the next UTC day', async (t) => {
  const w = setup(t)
  await w.run(15)
  await w.skipTo(nextDay(w) + HOUR)
  lose(w, 'AAA', 0.085)
  await w.run(5)
  assert.deepEqual(await positions(w), {})
  assert.equal(w.state().risk!.mode, 'cash')
  assert.equal(w.csv('pairs.csv').length, 2)
  await w.skipTo(nextDay(w) - 10 * MIN)
  assert.deepEqual(held(w), [])
  await w.skipTo(nextDay(w))
  await w.run(20)
  assert.equal(w.state().risk!.mode, 'active')
  assert.deepEqual(held(w), ['EEE/FFF'], 'the coins just stopped out of are still barred')
})

test('total stop halts until a person resumes', async (t) => {
  const w = setup(t)
  await w.run(15)
  lose(w, 'AAA', 0.21)
  await w.run(5)
  assert.equal(w.state().risk!.mode, 'halted')
  assert.deepEqual(await positions(w), {})
  await w.skipTo(nextDay(w) + 2 * DAY)
  assert.deepEqual(held(w), [])
  const s = structuredClone(w.saved!)
  s.risk = resume(s.risk!, w.market.now)
  w.restart(s)
  await w.skipTo(w.market.now + 2 * HOUR)
  assert.equal(held(w).length, 2, 'trades again after resume')
})

test('a deposit and a withdrawal are neither profit nor drawdown', async (t) => {
  const w = setup(t)
  await w.run(15)
  const before = w.state().risk!
  for (const usd of [-3000, 9000]) {
    await w.ex.transfer(usd)
    await w.run(3)
    assert.ok(Math.abs(w.state().risk!.index - before.index) < 0.002)
  }
  assert.equal(held(w).length, 2)
  assert.equal(w.csv('transfers.csv').length, 2)
})

test('a restart in the middle of two entries finishes both without doubling up', async (t) => {
  const w = setup(t)
  w.market.wiggle = false
  await w.run(4)
  assert.equal(w.placed.length, 4)
  w.restart()
  await w.run(5)
  assert.equal(w.placed.length, 4)
  w.market.wiggle = true
  await w.run(12)
  const p = await positions(w)
  assert.ok(Math.abs(p.AAA! * 100 - 2500) < 20 && Math.abs(p.DDD! * 10 + 2500) < 20, JSON.stringify(p))
  assert.equal(new Set(w.csv('trades.csv').map((r) => r.pair_id)).size, 2)
})

test('stopping cancels every resting order; running again carries on', async (t) => {
  const w = setup(t)
  w.market.wiggle = false
  await w.run(4)
  await w.keeper.stop()
  assert.equal((await w.ex.account()).openOrders.length, 0)
  w.restart()
  w.market.wiggle = true
  await w.run(12)
  assert.ok(idle(w))
  assert.equal(Object.keys(await positions(w)).length, 4)
})

test('a leg closed behind the keeper gets the other leg out, and leaves the other pair alone', async (t) => {
  const w = setup(t)
  await w.run(15)
  await w.ex.place([{ coin: 'AAA', side: 'sell', size: slot(w, 'AAA').pair.sizes.AAA!, px: 90, reduceOnly: true, tif: 'Gtc', cloid: `0x${'f'.repeat(32)}` }])
  await w.run(6)
  assert.deepEqual(Object.keys(await positions(w)).sort(), ['CCC', 'DDD'])
  assert.deepEqual(held(w), ['CCC/DDD'])
})

test('open interest collapse closes that pair', async (t) => {
  const w = setup(t)
  await w.run(15)
  w.market.coins.BBB!.oi = 50e6
  await w.run(5)
  assert.deepEqual(held(w), ['CCC/DDD'])
})

test('swaps the weakest pair when another is worth the switch, the hour it happens', async (t) => {
  const w = setup(t)
  await w.run(15)
  await w.skipTo(T0 + 2 * HOUR)
  Object.assign(w.market.coins.EEE!, { apy: -0.35 })
  Object.assign(w.market.coins.FFF!, { apy: 0.55 })
  // The market reports the new rates for the whole month, so the next refresh of an uncached keeper sees them.
  w.restart()
  await w.run(150)
  assert.deepEqual(held(w), ['AAA/BBB', 'EEE/FFF'])
  assert.match(w.csv('pairs.csv')[0]!.close_reason!, /better pair/)
})

test('will not open beside a position it did not open', async (t) => {
  const w = setup(t)
  await w.ex.place([{ coin: 'FFF', side: 'buy', size: 50, px: 50, reduceOnly: false, tif: 'Gtc', cloid: `0x${'e'.repeat(32)}` }])
  await w.run(10)
  assert.deepEqual(held(w), [])
  assert.deepEqual(Object.keys(await positions(w)), ['FFF'])
})

test('a failed refresh is retried, and risk checks go on meanwhile', async (t) => {
  const w = setup(t)
  const real = w.market.fundingHistory.bind(w.market)
  w.market.fundingHistory = async () => { throw new Error('offline') }
  await w.run(5)
  assert.equal(w.state().cycle, null)
  w.market.fundingHistory = real
  await w.run(25)
  assert.equal(held(w).length, 2)
})

test('flatten closes everything, opens nothing, and keeps its 30-minute clock across a restart', async (t) => {
  const w = setup(t, 1)
  await w.run(15)
  w.market.wiggle = false
  w.keeper.closeAll('closed by hand')
  await w.run(70)
  await w.keeper.stop()
  w.restart()
  w.keeper.closeAll('closed by hand')
  const orders = w.placed.length
  await w.run(24)
  assert.deepEqual(await positions(w), {}, 'crossed 90 minutes after the first request')
  assert.deepEqual(w.placed.slice(orders).filter((o) => o.tif === 'Gtc').length, 2)
  await w.run(70)
  assert.deepEqual(held(w), [])
  assert.equal(w.csv('pairs.csv').length, 1)
})

test('flatten --now crosses at once', async (t) => {
  const w = setup(t)
  await w.run(15)
  w.market.wiggle = false
  w.keeper.closeAll('closed by hand', 'risk')
  await w.run(2)
  assert.deepEqual(await positions(w), {})
})

test('through Pear: each pair opens as one basket, and a risk exit Pear keeps refusing is closed directly', async (t) => {
  const w = setup(t, 1)
  w.config.execution.venue = 'pear'
  w.pear = new FakePear({ now: () => w.market.now, paper: () => w.ex, price: (coin) => w.market.px(coin) })
  w.restart(emptyState(w.market.now))
  await w.run(20)
  assert.deepEqual(held(w), ['AAA/BBB'])
  assert.ok(idle(w))
  assert.deepEqual(w.pear.calls.map((c) => c.kind), ['OPEN'])
  assert.equal(slot(w, 'AAA').pair.pearPositionId, 'p1', 'the basket id is kept on the pair')
  const p = await positions(w)
  assert.ok(Math.abs(p.AAA! * 100 - 5000) < 50 && Math.abs(p.BBB! * 50 + 5000) < 50, `1x over one pair is $5,000 a leg: ${JSON.stringify(p)}`)

  w.pear.closeRefusal = new PearError('Pear refused POST /trade/p1/close (503 VENUE_DOWN)', 503, 'VENUE_DOWN')
  await w.skipTo(nextDay(w) + HOUR)
  lose(w, 'AAA', 0.085)
  await w.run(15)
  assert.deepEqual(await positions(w), {}, 'closed with the keeper\'s own orders')
  assert.equal(w.state().risk!.mode, 'cash')
  assert.ok(w.events('risk').some((e) => /Pear refused the risk exit 3 times in a row; closing it directly instead/.test(e.reason)))
  assert.ok(w.events('warn').filter((e) => /Pear refused the risk exit/.test(e.reason)).length >= 3)
})
