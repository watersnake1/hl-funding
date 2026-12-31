import assert from 'node:assert/strict'
import { test } from 'node:test'
import { newPaperBook, PaperExchange, type PaperBook } from '../src/exchange/paper.ts'
import { cancelPlan, cloidFor, createPlan, EXECUTION_DEFAULTS, tickPlan } from '../src/exec/executor.ts'
import type { AssetSnapshot, AuditEvent, Book, Exchange, ExecutionPlan, LimitOrder, MarketData, PlanOutcome } from '../src/types.ts'

const MIN = 60_000
const START = Date.UTC(2026, 11, 21, 0, 10)

/** Two coins, A at 100 and B at 10, with quotes the test moves by hand. */
class Market implements MarketData {
  quotes: Record<string, { bid: number; ask: number; size: number }> = { A: { bid: 100, ask: 100.1, size: 1000 }, B: { bid: 10, ask: 10.01, size: 10_000 } }
  capped = new Set<string>()
  async snapshots(): Promise<AssetSnapshot[]> {
    return Object.entries(this.quotes).map(([coin, q], i) => ({
      coin, assetId: i, szDecimals: 2, maxLeverage: 20, isolatedOnly: false, delisted: false, mark: (q.bid + q.ask) / 2, mid: (q.bid + q.ask) / 2, oracle: q.bid, fundingHourly: 0, oiUsd: 1e9, dayVolumeUsd: 1e9, atOiCap: this.capped.has(coin),
    }))
  }
  async fundingHistory() { return [] }
  async dailyCandles() { return [] }
  async book(coin: string): Promise<Book> {
    const q = this.quotes[coin]!
    return { bids: [{ px: q.bid, sz: q.size }], asks: [{ px: q.ask, sz: q.size }] }
  }
  move(coin: string, bid: number, ask: number, size = 1000) { this.quotes[coin] = { bid, ask, size } }
}

/** A paper account whose requests can be made to fail, and the loop that ticks one plan on it. */
class Rig {
  market = new Market()
  now = START
  events: AuditEvent[] = []
  sent: LimitOrder[] = []
  saved?: ExecutionPlan
  book: PaperBook = newPaperBook(10_000)
  paper = new PaperExchange({ market: this.market, book: this.book, now: () => this.now })
  /** What to do with the next place() instead of just placing. */
  onPlace?: (orders: LimitOrder[]) => 'lose' | 'lose answer' | 'die' | undefined
  hide = false
  ex: Exchange
  plan: ExecutionPlan
  outcome: PlanOutcome = 'working'

  constructor(targets: Record<string, number>, urgency: 'normal' | 'risk' = 'normal') {
    const rig = this
    this.plan = createPlan({ pairId: 'p1', reason: 'test', urgency, targets, now: this.now })
    this.ex = new Proxy(this.paper, {
      get(t, k) {
        if (k === 'place')
          return async (orders: LimitOrder[]) => {
            rig.sent.push(...orders)
            // Whatever is sent must already be on disk.
            for (const o of orders) assert.equal(rig.saved?.working[o.coin]?.cloid, o.cloid)
            const mode = rig.onPlace?.(orders)
            rig.onPlace = undefined
            if (mode === 'lose') throw new Error('timeout')
            const r = await t.place(orders)
            if (mode === 'lose answer') throw new Error('timeout')
            return r
          }
        const v = Reflect.get(t, k, t) as unknown
        return typeof v === 'function' ? v.bind(t) : v
      },
    }) as Exchange
  }

  async tick(advance = MIN) {
    this.now += advance
    const r = await tickPlan({ ex: this.ex, plan: this.plan, config: EXECUTION_DEFAULTS, now: this.now, persist: (p) => (this.saved = JSON.parse(JSON.stringify(p))), log: (e) => this.events.push(e) })
    this.plan = JSON.parse(JSON.stringify(r.plan))
    this.outcome = r.outcome
    return r.outcome
  }
  async ticks(n: number) {
    for (let i = 0; i < n && this.outcome === 'working'; i++) await this.tick()
    return this.outcome
  }
  size(coin: string) { return this.book.positions[coin]?.size ?? 0 }
  sentFor(coin: string) { return this.sent.filter((o) => o.coin === coin) }
}

test('entry starts post-only at the touch, on both legs at once, and finishes when both fill', async () => {
  const r = new Rig({ A: 5, B: -50 })
  await r.tick()
  assert.deepEqual(r.sent.map((o) => [o.coin, o.side, o.size, o.px, o.tif, o.reduceOnly]), [['A', 'buy', 5, 100, 'Alo', false], ['B', 'sell', 50, 10.01, 'Alo', false]])
  await r.ticks(10)
  assert.equal(r.sent.length, 2, 'nothing is re-sent while resting')
  r.market.move('A', 99.9, 100)
  r.market.move('B', 10.01, 10.02)
  assert.equal(await r.ticks(2), 'done')
  assert.deepEqual([r.size('A'), r.size('B')], [5, -50])
})

test('once the other leg has filled, crosses after one 30-minute wait, within the cap and for the unfilled part only', async () => {
  const r = new Rig({ A: 5, B: -50 })
  await r.tick()
  r.market.move('A', 99.9, 100, 2)
  r.market.move('B', 10.01, 10.02)
  await r.tick()
  assert.deepEqual([r.size('A'), r.size('B')], [2, -50])
  r.market.move('A', 101, 101.1)
  await r.ticks(28)
  assert.equal(r.sentFor('A').length, 1, 'still the first price at 29 minutes')
  assert.equal(await r.tick(), 'done')
  const second = r.sentFor('A')[1]!
  assert.deepEqual([second.size, second.tif], [3, 'Gtc'])
  assert.ok(second.px >= 101.1 && second.px <= 101.1 * 1.002)
  assert.equal(r.size('A'), 5)
  assert.ok(r.events.some((e) => e.kind === 'cancel' && /30 min/.test(e.reason)))
})

test('while both legs wait, three prices are posted as maker, then the spread is crossed', async () => {
  const r = new Rig({ A: 5, B: -50 })
  await r.tick()
  for (let i = 1; i <= 3; i++) {
    r.market.move('A', 100 + i, 100.1 + i)
    r.market.move('B', 10 - i / 2, 10.01 - i / 2)
    await r.ticks(30)
  }
  assert.equal(r.outcome, 'done')
  assert.deepEqual(r.sentFor('A').map((o) => o.tif), ['Alo', 'Alo', 'Alo', 'Gtc'])
  assert.deepEqual(r.sentFor('A').slice(0, 3).map((o) => o.px), [100, 101, 102], 'each at the best bid of its time')
  assert.ok(r.now - START <= 92 * MIN)
})

test('a timeout whose order did arrive is found by client id, not sent again', async () => {
  const r = new Rig({ A: 5, B: -50 })
  r.onPlace = () => 'lose answer'
  await r.tick()
  await r.ticks(5)
  assert.equal(r.sent.length, 2)
  r.market.move('A', 99.9, 100)
  r.market.move('B', 10.01, 10.02)
  assert.equal(await r.ticks(2), 'done')
  assert.deepEqual([r.size('A'), r.size('B')], [5, -50])
})

test('a timeout whose order filled at once is not sent again', async () => {
  const r = new Rig({ A: 5, B: -50 }, 'risk')
  r.onPlace = () => 'lose answer'
  await r.tick()
  assert.deepEqual([r.size('A'), r.size('B')], [5, -50])
  assert.equal(await r.ticks(3), 'done')
  assert.equal(r.sent.length, 2)
})

test('an order that never arrived is sent again only once it can no longer land', async () => {
  const r = new Rig({ A: 5, B: -50 })
  r.onPlace = () => 'lose'
  await r.tick()
  await r.tick(30_000)
  assert.equal(r.sent.length, 2, 'still waiting')
  await r.tick(31_000)
  assert.equal(r.sent.length, 4)
  assert.notEqual(r.sent[2]!.cloid, r.sent[0]!.cloid)
  assert.equal(r.sent[2]!.tif, 'Alo', 'a lost order does not use up a price')
})

test('crash between saving and sending: the restart resumes from the saved plan', async () => {
  const r = new Rig({ A: 5, B: -50 })
  r.onPlace = () => 'lose'
  await r.tick()
  // The process died: only what persist() wrote survives.
  r.plan = JSON.parse(JSON.stringify(r.saved))
  assert.equal(r.plan.working.A!.cloid, cloidFor(r.plan.id, 'A', 1))
  await r.tick(30_000)
  assert.equal(r.sent.length, 2)
  await r.tick(31_000)
  r.market.move('A', 99.9, 100)
  r.market.move('B', 10.01, 10.02)
  assert.equal(await r.ticks(2), 'done')
  assert.deepEqual([r.size('A'), r.size('B')], [5, -50])
})

test('crash right after sending: the saved plan recognizes its live orders', async () => {
  const r = new Rig({ A: 5, B: -50 })
  await r.tick()
  const beforeAnswer = JSON.parse(JSON.stringify(r.plan)) as ExecutionPlan & { sent: Record<string, { confirmed: boolean }> }
  for (const s of Object.values(beforeAnswer.sent)) s.confirmed = false
  r.plan = beforeAnswer
  await r.ticks(3)
  assert.equal(r.sent.length, 2)
  assert.equal(r.book.orders.length, 2)
})

test('one leg fills and the other never does: ends flat, not with a naked leg', async () => {
  const r = new Rig({ A: 5, B: -50 })
  r.market.quotes.B!.size = 0
  await r.tick()
  r.market.move('A', 99.9, 100)
  assert.equal(await r.ticks(200), 'abandoned')
  assert.deepEqual([r.size('A'), r.size('B'), r.book.orders.length], [0, 0, 0])
  assert.deepEqual(r.plan.targets, { A: 0, B: 0 })
  assert.deepEqual(r.sentFor('B').map((o) => o.tif), ['Alo', 'Gtc', 'Gtc'])
  assert.ok(r.now - START < 95 * MIN)
})

test('one leg fills partly: the other is cut back to match', async () => {
  const r = new Rig({ A: 5, B: -50 })
  r.market.quotes.B!.size = 0
  await r.tick()
  r.market.move('A', 99.9, 100)
  r.market.move('B', 10.01, 10.02, 20)
  await r.tick()
  r.market.move('B', 10, 10.01, 0)
  assert.equal(await r.ticks(200), 'partial')
  assert.equal(r.size('B'), -20)
  assert.ok(Math.abs(r.size('A') * 99.95 - 20 * 10.005) < 1.1, `A ${r.size('A')}`)
  assert.deepEqual(r.plan.targets, { A: r.size('A'), B: -20 })
  assert.equal(r.book.orders.length, 0)
})

test('a post-only order refused for crossing is re-placed at the current touch', async () => {
  const r = new Rig({ A: 5, B: -50 })
  // The ask drops onto our price between reading the book and sending.
  r.onPlace = () => { r.market.move('A', 99.8, 99.9); return undefined }
  await r.tick()
  const a = r.sentFor('A')
  assert.deepEqual(a.map((o) => [o.px, o.tif]), [[100, 'Alo'], [99.8, 'Alo']])
  assert.equal(r.book.orders.length, 2)
})

test('reductions finish before anything is opened', async () => {
  const r = new Rig({ A: 5, B: 0 })
  await r.paper.place([{ coin: 'B', side: 'sell', size: 50, px: 9, reduceOnly: false, tif: 'Gtc', cloid: cloidFor('x', 'B', 1) }])
  await r.tick()
  assert.deepEqual(r.sent.map((o) => [o.coin, o.side, o.reduceOnly]), [['B', 'buy', true]])
  assert.equal(r.plan.phase, 'reduce')
  r.market.move('B', 9.99, 10)
  await r.tick()
  assert.equal(r.size('B'), 0)
  assert.equal(r.sent.at(-1)!.coin, 'A')
})

test('risk exits cross from the first price, reprice every 2 minutes and never give up', async () => {
  const r = new Rig({ A: 0, B: 0 }, 'risk')
  await r.paper.place([{ coin: 'A', side: 'buy', size: 5, px: 101, reduceOnly: false, tif: 'Gtc', cloid: cloidFor('x', 'A', 1) }, { coin: 'B', side: 'sell', size: 50, px: 9, reduceOnly: false, tif: 'Gtc', cloid: cloidFor('x', 'B', 1) }])
  r.market.quotes.A!.size = 0
  await r.tick()
  assert.deepEqual(r.sent.map((o) => o.tif), ['Gtc', 'Gtc'])
  assert.ok(r.sentFor('A')[0]!.px >= 100 * 0.99)
  assert.equal(r.size('B'), 0)
  await r.ticks(40)
  assert.equal(r.outcome, 'working')
  assert.ok(r.sentFor('A').length >= 18, `${r.sentFor('A').length} prices in 40 minutes`)
  r.market.quotes.A!.size = 1000
  assert.equal(await r.ticks(3), 'done')
  assert.equal(r.size('A'), 0)
})

test('standing refusals back off and end the entry, with nothing left open', async () => {
  const r = new Rig({ A: 5, B: -50 })
  r.market.capped.add('A')
  await r.tick()
  assert.equal(await r.ticks(20), 'abandoned')
  assert.equal(r.sentFor('A').length, 0)
  assert.equal(r.book.orders.length, 0)
  assert.ok(r.now - START < 10 * MIN)
  assert.equal(r.events.filter((e) => /open interest cap/.test(e.reason)).length, 3)
})

test('insufficient margin is logged with its reason and not hammered', async () => {
  const r = new Rig({ A: 5000, B: -50_000 })
  assert.equal(await r.ticks(20), 'abandoned')
  assert.ok(r.sent.length <= 8, `${r.sent.length} orders`)
  assert.ok(r.events.some((e) => /Insufficient margin/.test(e.reason)))
})

test('a stale position read after a fill does not cause a second order', async () => {
  const r = new Rig({ A: 5, B: -50 }, 'risk')
  const real = r.paper.account.bind(r.paper)
  let stale = 2
  r.paper.account = async () => {
    const a = await real()
    return r.sent.length && stale-- > 0 ? { ...a, positions: [] } : a
  }
  await r.tick()
  assert.equal(r.sent.length, 2)
  assert.equal(await r.ticks(4), 'done')
  assert.equal(r.sent.length, 2)
  assert.deepEqual([r.size('A'), r.size('B')], [5, -50])
})

test('a failure in the middle of a tick is reported, and the plan keeps what was sent', async () => {
  const r = new Rig({ A: 5, B: -50 }, 'risk')
  const real = r.paper.account.bind(r.paper)
  r.paper.account = async () => { if (r.sent.length === 2) throw new Error('502'); return real() }
  assert.equal(await r.tick(), 'working')
  assert.deepEqual(Object.keys(r.plan.working), ['A', 'B'])
  assert.ok(r.events.some((e) => e.kind === 'error' && /502/.test(e.reason)))
  r.paper.account = real
  assert.equal(await r.ticks(3), 'done')
  assert.equal(r.sent.length, 2)
})

test('cancelPlan leaves nothing resting, and waits for an order that may still arrive', async () => {
  const r = new Rig({ A: 5, B: -50 })
  await r.tick()
  const stop = () => cancelPlan({ ex: r.ex, plan: r.plan, now: r.now, persist: (p) => (r.saved = p), log: (e) => r.events.push(e) })
  assert.equal((await stop()).clear, true)
  assert.equal(r.book.orders.length, 0)

  const lost = new Rig({ A: 5, B: -50 })
  lost.onPlace = () => 'lose'
  await lost.tick()
  const stopLost = async () => {
    const s = await cancelPlan({ ex: lost.ex, plan: lost.plan, now: lost.now, persist: () => {}, log: () => {} })
    lost.plan = s.plan
    return s.clear
  }
  assert.equal(await stopLost(), false)
  // It lands late after all.
  await lost.paper.place(lost.sent)
  assert.equal(await stopLost(), true)
  assert.equal(lost.book.orders.length, 0)
})

test('a remainder below the minimum order ends the plan at once', async () => {
  const r = new Rig({ A: 5, B: -50 })
  await r.tick()
  r.market.move('A', 99.9, 100, 4.95)
  r.market.move('B', 10.01, 10.02)
  assert.equal(await r.tick(), 'done')
  assert.equal(r.size('A'), 4.95)
  assert.equal(r.book.orders.length, 0)
})

test('random failures, crashes and prices: never overfilled, never two orders in a coin, never a naked leg', async () => {
  // Small seeded generator, so a failure can be reproduced.
  let seed = 7
  const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647)
  const seen: Record<string, number> = {}
  for (let run = 0; run < 40; run++) {
    const target = { A: 5, B: -50 }
    const dry = [0.5, 0.98, 0.995][run % 3]!
    const r = new Rig(target, 'normal')
    const real = r.paper.account.bind(r.paper)
    let last = await real()
    r.paper.account = async () => {
      const fresh = await real()
      const x = rnd()
      if (x < 0.02) throw new Error('502')
      const old = last
      last = fresh
      return x < 0.05 ? { ...fresh, positions: old.positions } : fresh
    }
    let late: LimitOrder[] | undefined
    for (let i = 0; i < 3000 && r.outcome === 'working'; i++) {
      for (const c of ['A', 'B']) {
        const q = r.market.quotes[c]!
        const f = 1 + (rnd() - 0.5) * 0.004
        const bid = Number((q.bid * f).toPrecision(4))
        r.market.move(c, bid, Number((bid * 1.001).toPrecision(5)), rnd() < (c === 'B' ? dry : 0.5) ? 0 : Math.round(rnd() * (c === 'A' ? 3 : 30) * 100) / 100)
      }
      const x = rnd()
      r.onPlace = (o) => (x < 0.05 ? 'lose answer' : x < 0.1 ? 'lose' : x < 0.13 ? ((late = o), 'lose') : undefined)
      await r.tick()
      if (rnd() < 0.05 && r.saved) r.plan = JSON.parse(JSON.stringify(r.saved))
      if (late) {
        await r.paper.place(late)
        late = undefined
      }
      const where = `run ${run} tick ${i}`
      assert.ok(r.size('A') >= 0 && r.size('A') <= target.A + 1e-9, `${where}: A ${r.size('A')}`)
      assert.ok(r.size('B') <= 0 && r.size('B') >= target.B - 1e-9, `${where}: B ${r.size('B')}`)
      for (const c of ['A', 'B']) assert.ok(r.book.orders.filter((o) => o.coin === c).length <= 1, where)
    }
    seen[r.outcome] = (seen[r.outcome] ?? 0) + 1
    const usd = (c: string) => Math.abs(r.size(c)) * r.market.quotes[c]!.bid
    assert.notEqual(r.outcome, 'working', `run ${run}`)
    assert.equal(r.book.orders.length, 0)
    if (r.outcome === 'abandoned') assert.equal(usd('A') + usd('B'), 0)
    else if (r.outcome === 'done') assert.ok((target.A - r.size('A')) * 101 < 12 && (r.size('B') - target.B) * 10.1 < 12, `run ${run}`)
    else assert.ok(Math.abs(usd('A') - usd('B')) < 25, `run ${run} ${r.outcome}: ${usd('A')} against ${usd('B')}`)
  }
  assert.ok(seen.done && seen.partial && seen.abandoned, JSON.stringify(seen))
})
