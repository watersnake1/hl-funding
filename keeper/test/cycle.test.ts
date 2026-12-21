/** The whole keeper together: real risk engine, executor, paper exchange and audit log on a scripted market. */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { AuditLog, parseCsv, verifyJournal } from '../src/audit.ts'
import { loadConfig } from '../src/config.ts'
import { emptyState, Keeper, type KeeperState } from '../src/cycle.ts'
import { newPaperBook, PaperExchange, type PaperBook } from '../src/exchange/paper.ts'
import { resume } from '../src/risk/engine.ts'
import { DAY, HOUR, type AssetSnapshot, type Book, type Candle, type FundingPoint, type LimitOrder, type MarketData } from '../src/types.ts'

const T0 = Date.UTC(2026, 11, 1, 0, 6)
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

const COINS = () => ({ AAA: { px: 100, apy: -0.4, oi: 100e6 }, BBB: { px: 50, apy: 0.4, oi: 100e6 }, CCC: { px: 20, apy: -0.1, oi: 100e6 }, DDD: { px: 10, apy: 0.2, oi: 100e6 } })

function setup(t: { after: (f: () => void) => void }, over: { config?: object } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-'))
  const market = new Market(COINS())
  const config = { ...loadConfig('mainnet', '/nonexistent'), ...over.config }
  const audit = new AuditLog({ dataDir: dir, network: 'mainnet', kind: 'paper' })
  t.after(() => { audit.close(); rmSync(dir, { recursive: true }) })
  const placed: LimitOrder[] = []
  const world = {
    market, config, audit, placed, dir: audit.dir, saved: null as KeeperState | null, book: newPaperBook(10_000) as PaperBook, ex: null as unknown as PaperExchange, keeper: null as unknown as Keeper,
    /** A new process: only what was saved survives. */
    restart(state?: KeeperState) {
      world.book = structuredClone(world.book)
      world.ex = new PaperExchange({ market, book: world.book, now: () => market.now })
      const place = world.ex.place.bind(world.ex)
      world.ex.place = (o) => { placed.push(...o); return place(o) }
      world.keeper = new Keeper({ ex: world.ex, config, state: state ?? structuredClone(world.saved!), audit, save: (s) => { world.saved = structuredClone(s) }, now: () => market.now })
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
      // Hourly ticks through a quiet stretch.
      while (market.now < ms) { market.now = Math.min(ms, market.now + HOUR); await world.keeper.tick(); await world.keeper.settled() }
    },
    state: () => world.keeper.s,
    csv(name: string) {
      const [head, ...rows] = parseCsv(readFileSync(join(world.dir, name), 'utf8'))
      return rows.map((r) => Object.fromEntries(head!.map((h, i) => [h, r[i]!])))
    },
  }
  world.restart(emptyState(market.now))
  return world
}
type World = ReturnType<typeof setup>

const nextDay = (w: World) => Math.floor(w.market.now / DAY + 1) * DAY + 6 * MIN
const positions = async (w: World) => Object.fromEntries((await w.ex.account()).positions.map((p) => [p.coin, p.size]))
/** Move the long down so the pair loses this fraction of equity. */
function lose(w: World, fraction: number) {
  const { held, mark } = w.state()
  const legUsd = held!.sizes[held!.long]! * w.market.coins[held!.long]!.px
  w.market.coins[held!.long]!.px *= 1 - (fraction * mark.equity) / legUsd
}

test('enters the best pair with post-only limit orders, holds it, and the books reconcile', async (t) => {
  const w = setup(t)
  await w.run(10)
  const { held, risk } = w.state()
  assert.equal(held?.long, 'AAA')
  assert.equal(held?.short, 'BBB')
  assert.equal(w.state().plan, null)
  assert.ok(w.placed.every((o) => o.tif === 'Alo'))
  const p = await positions(w)
  assert.ok(Math.abs(p.AAA! * 100 - 5000) < 20 && Math.abs(p.BBB! * 50 + 5000) < 20, JSON.stringify(p))
  assert.equal(risk!.lastEntryDay, '2026-12-01')

  const orders = w.placed.length
  await w.skipTo(nextDay(w) + 3 * HOUR)
  assert.equal(w.state().held?.id, held!.id, 'still the best pair: no rotation')
  assert.equal(w.placed.length, orders)
  const [day] = w.csv('pnl_daily.csv')
  assert.equal(day!.day, '2026-12-01')
  assert.ok(Number(day!.funding) > 5, 'about 40% + 40% APY on $5,000 for a day')
  assert.ok(Math.abs(Number(day!.unexplained)) < 0.5, `unexplained ${day!.unexplained}`)
  assert.deepEqual(verifyJournal(w.dir).problems, [])
})

test('an unfilled entry waits 30 minutes, then moves its price', async (t) => {
  const w = setup(t)
  w.market.wiggle = false
  await w.run(30)
  assert.equal(w.placed.length, 2, 'nothing is repriced before 30 minutes')
  await w.run(6)
  assert.equal(w.placed.length, 4)
  assert.ok(w.placed.slice(2).every((o) => o.tif === 'Gtc'))
  assert.equal(w.state().plan, null)
  assert.ok(w.state().held)
})

test('intraday stop on a later day moves to the best pair without the losing coins', async (t) => {
  const w = setup(t)
  await w.run(10)
  await w.skipTo(nextDay(w) + HOUR)
  lose(w, 0.056)
  await w.run(12)
  const { held, risk } = w.state()
  assert.equal(risk!.mode, 'active')
  assert.deepEqual([held?.long, held?.short], ['CCC', 'DDD'])
  assert.deepEqual(Object.keys(await positions(w)).sort(), ['CCC', 'DDD'])
  const [pair] = w.csv('pairs.csv')
  assert.match(pair!.close_reason!, /intraday_drawdown/)
  assert.ok(Number(pair!.net_pnl) < -500)
})

test('the same loss on the day of entry goes to cash, and the next daily cycle trades again', async (t) => {
  const w = setup(t)
  await w.run(10)
  lose(w, 0.056)
  await w.run(12)
  assert.equal(w.state().held, null)
  assert.equal(w.state().risk!.mode, 'cash')
  await w.skipTo(nextDay(w) - 10 * MIN)
  assert.equal(w.state().held, null)
  await w.skipTo(nextDay(w))
  await w.run(12)
  assert.equal(w.state().risk!.mode, 'active')
  assert.ok(w.state().held)
})

test('8% daily stop goes to cash even when a replacement exists', async (t) => {
  const w = setup(t)
  await w.run(10)
  await w.skipTo(nextDay(w) + HOUR)
  lose(w, 0.085)
  await w.run(12)
  assert.equal(w.state().held, null)
  assert.equal(w.state().risk!.mode, 'cash')
  assert.deepEqual(await positions(w), {})
  assert.match(w.csv('pairs.csv')[0]!.close_reason!, /daily_drawdown/)
})

test('total stop halts until a person resumes', async (t) => {
  const w = setup(t)
  await w.run(10)
  lose(w, 0.21)
  await w.run(12)
  assert.equal(w.state().risk!.mode, 'halted')
  assert.deepEqual(await positions(w), {})
  await w.skipTo(nextDay(w) + 2 * DAY)
  assert.equal(w.state().held, null)
  const s = structuredClone(w.saved!)
  s.risk = resume(s.risk!, w.market.now)
  w.restart(s)
  await w.skipTo(nextDay(w))
  await w.run(12)
  assert.ok(w.state().held, 'trades again after resume')
})

test('a deposit and a withdrawal are neither profit nor drawdown', async (t) => {
  const w = setup(t)
  await w.run(10)
  const before = w.state().risk!
  await w.ex.transfer(-3000)
  await w.run(3)
  assert.ok(Math.abs(w.state().risk!.index - before.index) < 0.002)
  assert.ok(w.state().held)
  await w.ex.transfer(9000)
  await w.run(3)
  assert.ok(Math.abs(w.state().risk!.index - before.index) < 0.002)
  assert.equal(w.csv('transfers.csv').length, 2)
})

test('a restart in the middle of an entry finishes it without doubling up', async (t) => {
  const w = setup(t)
  w.market.wiggle = false
  await w.run(4)
  assert.equal(w.placed.length, 2)
  w.restart()
  await w.run(5)
  assert.equal(w.placed.length, 2)
  w.market.wiggle = true
  await w.run(6)
  const p = await positions(w)
  assert.ok(Math.abs(p.AAA! * 100 - 5000) < 20, JSON.stringify(p))
  assert.equal(new Set(w.csv('trades.csv').map((r) => r.pair_id)).size, 1)
})

test('stopping cancels resting orders; running again carries on', async (t) => {
  const w = setup(t)
  w.market.wiggle = false
  await w.run(4)
  await w.keeper.stop()
  assert.equal((await w.ex.account()).openOrders.length, 0)
  w.restart()
  w.market.wiggle = true
  await w.run(8)
  assert.equal(w.state().plan, null)
  assert.deepEqual(Object.keys(await positions(w)).sort(), ['AAA', 'BBB'])
})

test('a leg closed behind the keeper gets the other leg out', async (t) => {
  const w = setup(t)
  await w.run(10)
  const size = w.state().held!.sizes.AAA!
  await w.ex.place([{ coin: 'AAA', side: 'sell', size, px: 90, reduceOnly: true, tif: 'Gtc', cloid: `0x${'f'.repeat(32)}` }])
  await w.run(6)
  assert.deepEqual(await positions(w), {})
  assert.equal(w.state().held, null)
})

test('open interest collapse leaves the pair', async (t) => {
  const w = setup(t)
  await w.run(10)
  await w.skipTo(nextDay(w) + HOUR)
  w.market.coins.BBB!.oi = 50e6
  await w.run(12)
  assert.deepEqual([w.state().held?.long, w.state().held?.short], ['CCC', 'DDD'])
})

test('rotates at the daily cycle when another pair is worth the switch, and only then', async (t) => {
  const w = setup(t)
  await w.run(10)
  Object.assign(w.market.coins.AAA!, { apy: 0 })
  Object.assign(w.market.coins.BBB!, { apy: 0.1 })
  Object.assign(w.market.coins.CCC!, { apy: -0.5 })
  Object.assign(w.market.coins.DDD!, { apy: 0.5 })
  await w.run(60)
  assert.equal(w.state().held?.long, 'AAA', 'nothing rotates between daily cycles')
  await w.skipTo(nextDay(w))
  await w.run(15)
  assert.deepEqual([w.state().held?.long, w.state().held?.short], ['CCC', 'DDD'])
  assert.deepEqual(Object.keys(await positions(w)).sort(), ['CCC', 'DDD'])
})

test('will not trade beside a position it did not open', async (t) => {
  const w = setup(t)
  await w.ex.place([{ coin: 'DDD', side: 'buy', size: 50, px: 11, reduceOnly: false, tif: 'Gtc', cloid: `0x${'e'.repeat(32)}` }])
  await w.run(10)
  assert.equal(w.state().held, null)
  assert.deepEqual(Object.keys(await positions(w)), ['DDD'])
})

test('a failed refresh is retried, and risk checks go on meanwhile', async (t) => {
  const w = setup(t)
  const real = w.market.fundingHistory.bind(w.market)
  w.market.fundingHistory = async () => { throw new Error('offline') }
  await w.run(5)
  assert.equal(w.state().cycleDay, null)
  w.market.fundingHistory = real
  await w.run(20)
  assert.ok(w.state().held)
})
