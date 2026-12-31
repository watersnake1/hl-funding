import assert from 'node:assert/strict'
import { test } from 'node:test'
import { newPaperBook, PaperExchange, type PaperBook } from '../src/exchange/paper.ts'
import { HOUR, type AssetSnapshot, type Book, type FundingPoint, type Hex, type LimitOrder, type MarketData } from '../src/types.ts'

const T0 = Date.UTC(2026, 11, 21, 10, 30)

class Market implements MarketData {
  bids = [{ px: 100, sz: 2 }, { px: 99, sz: 5 }]
  asks = [{ px: 101, sz: 2 }, { px: 102, sz: 5 }]
  mark = 100
  maxLeverage = 10
  rates: FundingPoint[] = []
  calls = 0
  async snapshots(): Promise<AssetSnapshot[]> {
    return [{ coin: 'X', assetId: 0, szDecimals: 2, maxLeverage: this.maxLeverage, isolatedOnly: false, delisted: false, mark: this.mark, mid: this.mark, oracle: this.mark, fundingHourly: 0, oiUsd: 1e9, dayVolumeUsd: 1e9, atOiCap: false }]
  }
  async fundingHistory(_c: string, from: number, to: number) {
    this.calls++
    await new Promise((r) => setTimeout(r, 1))
    return this.rates.filter((r) => r.t > from && r.t <= to)
  }
  async dailyCandles() { return [] }
  async book(): Promise<Book> { return { bids: this.bids, asks: this.asks } }
}

let n = 0
const order = (o: Partial<LimitOrder>): LimitOrder => ({ coin: 'X', side: 'buy', size: 1, px: 100, reduceOnly: false, tif: 'Gtc', cloid: `0x${(++n).toString(16).padStart(32, '0')}` as Hex, ...o })

function setup(cash = 10_000, book: PaperBook = newPaperBook(cash)) {
  const market = new Market()
  const clock = { t: T0 }
  return { market, clock, book, ex: new PaperExchange({ market, book, now: () => clock.t }) }
}
const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`)

test('a crossing limit walks the book up to its price and rests the remainder', async () => {
  const { ex, book } = setup()
  const [r] = await ex.place([order({ size: 10, px: 101.5 })])
  assert.equal(r!.status, 'resting')
  const a = await ex.account()
  assert.deepEqual([a.positions[0]!.size, a.openOrders[0]!.remaining, a.openOrders[0]!.px], [2, 8, 101.5])
  near(book.cash, 10_000 - 2 * 101 * 0.00045)
  const [full] = await setup().ex.place([order({ size: 3, px: 103 })])
  assert.ok(full!.status === 'filled' && full!.filled === 3)
  near((full as { avgPx: number }).avgPx, (2 * 101 + 102) / 3)
})

test('a resting order fills only when the opposite touch reaches it, at its own price, as maker', async () => {
  const { ex, market, clock, book } = setup()
  await ex.place([order({ size: 3, px: 100, tif: 'Alo' })])
  clock.t += 60_000
  market.asks = [{ px: 100.5, sz: 9 }]
  assert.equal((await ex.account()).positions.length, 0)
  clock.t += 60_000
  market.asks = [{ px: 99.9, sz: 2 }]
  assert.equal((await ex.account()).positions[0]!.size, 2)
  assert.equal((await ex.fills(0)).length, 1, 'the same quote is not filled twice in one burst of reads')
  const f = book.fills[0]!
  assert.deepEqual([f.px, f.maker, f.size], [100, true, 2])
  near(f.fee, 200 * 0.00015)
})

test('refuses what the exchange refuses', async () => {
  const { ex } = setup(100)
  const error = async (o: LimitOrder) => { const [r] = await ex.place([o]); return r?.status === 'rejected' ? r.error : r!.status }
  assert.match(await error(order({ px: 101, tif: 'Alo' })), /immediately matched, bbo was 100@101/)
  assert.match(await error(order({ size: 0.09 })), /minimum value/)
  assert.match(await error(order({ size: 1, reduceOnly: true })), /increase position/)
  assert.match(await error(order({ size: 11, px: 100 })), /Insufficient margin/)
  const o = order({ size: 0.5 })
  assert.equal(await error(o), 'resting')
  assert.match(await error(o), /duplicate/)
  await assert.rejects(ex.setLeverage('X', 11), /Invalid leverage/)
})

test('closing a whole position below $10 is allowed, a partial close is not; reduce-only never flips', async () => {
  const { ex, market } = setup()
  await ex.place([order({ size: 2, px: 101 })])
  market.bids = [{ px: 100, sz: 1.95 }]
  await ex.place([order({ side: 'sell', size: 5, px: 100, reduceOnly: true })])
  assert.equal((await ex.account()).positions[0]!.size, 0.05)
  await ex.cancel((await ex.account()).openOrders.map((o) => ({ coin: 'X', cloid: o.cloid! })))
  market.bids = [{ px: 100, sz: 9 }]
  const [partial] = await ex.place([order({ side: 'sell', size: 0.03, px: 100, reduceOnly: true })])
  assert.equal(partial!.status, 'rejected')
  const [whole] = await ex.place([order({ side: 'sell', size: 0.05, px: 100, reduceOnly: true })])
  assert.equal(whole!.status, 'filled')
  assert.equal((await ex.account()).positions.length, 0)
})

test('cash, fees and P&L add up, and transfers are not P&L', async () => {
  const { ex, market, book } = setup()
  await ex.place([order({ side: 'sell', size: 2, px: 100 })])
  market.mark = 90
  near((await ex.account()).equity, 10_000 + 20 - 200 * 0.00045)
  market.asks = [{ px: 90, sz: 9 }]
  await ex.place([order({ side: 'buy', size: 2, px: 90, reduceOnly: true })])
  await ex.transfer(-1000)
  const a = await ex.account()
  const fees = book.fills.reduce((s, f) => s + f.fee, 0)
  near(a.equity, 9000 + book.fills.reduce((s, f) => s + f.closedPnl, 0) - fees)
  near(book.fills[1]!.closedPnl, 20)
  assert.equal((await ex.transfers(0))[0]!.usd, -1000)
})

test('funding uses the size held at each payment and is never paid twice, even across a restart', async () => {
  const { ex, market, clock, book } = setup()
  const at = (h: number) => Math.floor(T0 / HOUR) * HOUR + h * HOUR + 50
  await ex.place([order({ side: 'sell', size: 2, px: 100 })])
  market.rates = [{ t: at(0), rate: 0.01 }, { t: at(1), rate: 0.001 }]
  clock.t = at(1) + 1000
  // Overlapping reads must not both book it.
  await Promise.all([ex.account(), ex.funding(0), ex.fills(0)])
  assert.equal(book.funding.length, 1)
  near(book.funding[0]!.usd, 2 * 100 * 0.001)

  // Halved after the 12:00 payment, which is only published later; then a restart.
  clock.t = at(2) + 5000
  market.asks = [{ px: 101, sz: 1 }]
  await ex.place([order({ side: 'buy', size: 1, px: 101, reduceOnly: true })])
  market.rates.push({ t: at(2), rate: 0.002 }, { t: at(3), rate: 0.003 })
  clock.t = at(3) + 1000
  const again = new PaperExchange({ market, book: JSON.parse(JSON.stringify(book)) as PaperBook, now: () => clock.t })
  const paid = await again.funding(0)
  assert.deepEqual(paid.map((p) => p.size), [-2, -2, -1])
  near(paid[1]!.usd, 2 * 100 * 0.002)
  near(paid[2]!.usd, 100 * 0.003)
  assert.equal((await again.funding(0)).length, 3)
})

test('a payment published after the position was closed is still booked', async () => {
  const { ex, market, clock } = setup()
  const at = (Math.floor(T0 / HOUR) + 1) * HOUR
  await ex.place([order({ size: 1, px: 101 })])
  clock.t = at + 2000
  await ex.place([order({ side: 'sell', size: 1, px: 100, reduceOnly: true })])
  market.rates = [{ t: at + 60, rate: 0.001 }]
  clock.t = at + 60_000
  const paid = await ex.funding(0)
  assert.equal(paid.length, 1)
  near(paid[0]!.usd, -0.1)
})

test('below maintenance margin the account is liquidated', async () => {
  const { ex, market, book } = setup(100)
  await ex.setLeverage('X', 10)
  market.asks = [{ px: 101, sz: 50 }]
  await ex.place([order({ size: 9, px: 101 })])
  const before = await ex.account()
  near(before.maintenanceMargin, (9 * 100) / 20)
  market.mark = 94
  const after = await ex.account()
  assert.equal(after.positions.length, 0)
  assert.ok(book.liquidatedAt)
  assert.ok(book.fills.at(-1)!.liquidation)
  assert.ok(after.equity >= 0)
  near(after.equity, 100 + book.fills.reduce((s, f) => s + f.closedPnl - f.fee, 0))
})
