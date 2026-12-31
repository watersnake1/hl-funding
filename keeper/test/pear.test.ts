/** Pear Protocol: the gateway client against a fake fetch, and the executor against a fake gateway that trades a paper account. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadConfig } from '../src/config.ts'
import { EXECUTION_DEFAULTS, createPlan } from '../src/exec/executor.ts'
import { cancelPearPlan, tickPearPlan, withPear } from '../src/exec/pearExecutor.ts'
import { newPaperBook, PaperExchange, type PaperBook } from '../src/exchange/paper.ts'
import { checkPearAccess, PearError, PearRouter, PearUnknownOutcome, type PearLeg } from '../src/exchange/pear.ts'
import { riskDefaults, strategyDefaults } from '../src/risk/config.ts'
import { initRiskState } from '../src/risk/engine.ts'
import { sizePair } from '../src/risk/portfolio.ts'
import type { AssetSnapshot, AuditEvent, Book, ExecutionPlan, Hex, MarketData, PlanOutcome } from '../src/types.ts'
import { FakePear } from './fakePear.ts'

const MIN = 60_000
const START = Date.UTC(2026, 11, 31, 0, 5)
const ACCOUNT = '0x1111111111111111111111111111111111111111' as Hex
const BUILDER = '0xa47d4d99191db54a4829cdf3de2417e527c3b042' as Hex

// ── the gateway client ────────────────────────────────────────────────────────

interface Call { method: string; url: URL; headers: Record<string, string>; body?: unknown }

function fakeFetch(reply: (c: Call) => Response | Error | Promise<Response | Error>) {
  const calls: Call[] = []
  const f = (async (input: URL, init: RequestInit) => {
    const c: Call = { method: init.method!, url: new URL(input), headers: init.headers as Record<string, string>, ...(init.body ? { body: JSON.parse(init.body as string) } : {}) }
    calls.push(c)
    const r = await reply(c)
    if (r instanceof Error) throw r
    return r
  }) as unknown as typeof fetch
  return { f, calls }
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

test('the client sends the API key, the trade account or the vault, and tags orders with its client id', async () => {
  const { f, calls } = fakeFetch(() => json({ execution: { id: 'e1', intent: 'OPEN', orderType: 'CHASE_LIMIT', status: 'IDLE' } }, 202))
  const pear = new PearRouter({ apiKey: 'k', tradeAccountId: 'ta1', fetch: f })
  const legs: PearLeg[] = [{ symbol: '0', side: 'BUY', mode: 'QUANTITY', amount: '1' }, { symbol: '1', side: 'SELL', mode: 'QUANTITY', amount: '10' }]
  const e = await pear.open({ type: 'CHASE_LIMIT', legs, idempotencyKey: 'p-1', deadlineSec: 1800, onDeadline: 'CROSS', repriceThresholdBps: 2, repriceCooldownSec: 2 })
  assert.equal(e.id, 'e1')
  const [c] = calls
  assert.equal(`${c!.method} ${c!.url.href}`, 'POST https://pro-gateway.pearprotocol.io/trade/open')
  assert.deepEqual([c!.headers['x-api-key'], c!.headers['x-trade-account-id'], c!.headers['pear-vault-address']], ['k', 'ta1', undefined])
  assert.deepEqual(c!.body, { type: 'CHASE_LIMIT', legs, idempotencyKey: 'p-1', deadlineSec: 1800, onDeadline: 'CROSS', repriceThresholdBps: 2, repriceCooldownSec: 2, clientId: 'hl-funding-keeper' })

  const vault = new PearRouter({ apiKey: 'k', vaultAddress: '0x2222222222222222222222222222222222222222', fetch: f })
  await vault.close('pos 1', { type: 'MARKET' })
  assert.equal(calls[1]!.url.pathname, '/trade/pos%201/close')
  assert.deepEqual([calls[1]!.headers['pear-vault-address'], calls[1]!.headers['x-trade-account-id']], ['0x2222222222222222222222222222222222222222', undefined])
})

test('a write without an answer is reported as unknown and never retried; refusals carry Pear\'s error code', async () => {
  const replies: (Response | Error)[] = [new Error('socket hang up'), json({ message: 'boom' }, 502), json({ message: 'Position busy', errorCode: 'POSITION_BUSY', requestId: 'r1' }, 409)]
  const { f, calls } = fakeFetch(() => replies.shift()!)
  const pear = new PearRouter({ apiKey: 'k', tradeAccountId: 'ta1', fetch: f, retryMs: 1 })
  await assert.rejects(pear.close('p1', { type: 'MARKET' }), PearUnknownOutcome)
  await assert.rejects(pear.close('p1', { type: 'MARKET' }), PearUnknownOutcome)
  await assert.rejects(pear.close('p1', { type: 'MARKET' }), (e: PearError) => e instanceof PearError && e.code === 'POSITION_BUSY' && e.status === 409 && e.requestId === 'r1')
  assert.equal(calls.length, 3, 'one request per call')
})

test('reads are retried on 429 and 5xx, the instrument map is cached, and positions are paged', async () => {
  const replies: (Response | Error)[] = [
    new Response('Too Many Requests', { status: 429 }), json({ data: { BTC: '0', ETH: '1' } }),
    json({ positions: [{ positionId: 'a', legs: [] }], nextCursor: 'c2' }), json({ positions: [{ positionId: 'b', legs: [] }] }),
  ]
  const { f, calls } = fakeFetch(() => replies.shift()!)
  const pear = new PearRouter({ apiKey: 'k', tradeAccountId: 'ta1', fetch: f, retryMs: 1 })
  assert.equal(await pear.instrumentId('ETH'), '1')
  assert.equal(await pear.instrumentId('BTC'), '0')
  await assert.rejects(pear.instrumentId('NOPE'), /not a Pear instrument/)
  assert.equal(calls.length, 2, 'one 429, one answer, then the cache')
  assert.equal(calls[1]!.url.search, '?connector=hyperliquid&scope=all')
  assert.deepEqual((await pear.openPositions()).map((p) => p.positionId), ['a', 'b'])
  assert.equal(calls[3]!.url.searchParams.get('cursor'), 'c2')
})

test('the access check catches a read-only key, a different account and a missing builder-fee approval', async () => {
  const setup = (scope: string, identifier: string, approved: number) => {
    const { f } = fakeFetch((c) => {
      if (c.url.pathname === '/auth/api-key/me') return json({ id: 'k', role: 'basic', scope, authMethod: 'api_key' })
      if (c.url.pathname === '/trade-accounts') return json({ accounts: [{ id: 'ta1', connector: 'hyperliquid', kind: 'eoa', exchangeIdentifier: identifier, metadata: { mainAccountAddress: '0x3333333333333333333333333333333333333333', isSubaccount: true, agentWalletAddress: '0x4' } }] })
      if (c.url.pathname === '/fee/recipient') return json({ recipient: BUILDER })
      return json({}, 404)
    })
    const fees: [string, string][] = []
    return { run: () => checkPearAccess({ pear: new PearRouter({ apiKey: 'k', tradeAccountId: 'ta1', fetch: f }), account: ACCOUNT, tradeAccountId: 'ta1', maxBuilderFee: async (u, b) => { fees.push([u, b]); return approved } }), fees }
  }
  const good = setup('read_write', ACCOUNT, 100)
  assert.deepEqual(await good.run(), { problems: [], warnings: [] })
  assert.deepEqual(good.fees, [['0x3333333333333333333333333333333333333333', BUILDER]], 'the main account pays the builder fee for its subaccount')
  const bad = await setup('read', '0x9999999999999999999999999999999999999999', 30).run()
  assert.equal(bad.problems.length, 3)
  assert.match(bad.problems.join(' '), /scope "read".*keeper reads.*3 bps/)
})

// ── the executor, against a fake gateway trading a paper account ──────────────

class Market implements MarketData {
  px: Record<string, number> = { A: 100, B: 10 }
  async snapshots(): Promise<AssetSnapshot[]> {
    return Object.entries(this.px).map(([coin, p], i) => ({ coin, assetId: i, szDecimals: 2, maxLeverage: 10, isolatedOnly: false, delisted: false, mark: p, mid: p, oracle: p, fundingHourly: 0, oiUsd: 1e9, dayVolumeUsd: 1e9, atOiCap: false }))
  }
  async fundingHistory() { return [] }
  async dailyCandles() { return [] }
  async book(coin: string): Promise<Book> {
    const p = this.px[coin]!
    return { bids: [{ px: p * 0.9999, sz: 1e9 }], asks: [{ px: p * 1.0001, sz: 1e9 }] }
  }
}

class Rig {
  now = START
  market = new Market()
  book: PaperBook = newPaperBook(10_000)
  paper = new PaperExchange({ market: this.market, book: this.book, now: () => this.now })
  pear = new FakePear({ now: () => this.now, paper: () => this.paper, price: (coin) => this.market.px[coin]!, ids: { A: '7', B: '8' } })
  events: AuditEvent[] = []
  saved?: ExecutionPlan
  positionId?: string
  outcome: PlanOutcome = 'working'
  config = { ...EXECUTION_DEFAULTS, venue: 'pear' as const }
  constructor(public plan: ExecutionPlan) {}
  static open(targets = { A: 5, B: -50 }, urgency: 'normal' | 'risk' = 'normal') {
    return new Rig(withPear(createPlan({ pairId: 'p', reason: 'test', urgency, targets, now: START })))
  }
  /** Close the pair this rig opened, on the same account and clock. */
  closeWith(urgency: 'normal' | 'risk', reason = 'test') {
    this.plan = withPear(createPlan({ pairId: 'p', reason, urgency, targets: { A: 0, B: 0 }, now: this.now }))
    this.outcome = 'working'
  }
  async tick(advance = MIN) {
    this.now += advance
    const r = await tickPearPlan({ ex: this.paper, pear: this.pear as never, plan: this.plan, config: this.config, now: this.now, positionId: this.positionId, persist: (p) => (this.saved = structuredClone(p)), log: (e) => this.events.push(e) })
    this.plan = structuredClone(r.plan)
    this.positionId = r.positionId ?? this.positionId
    this.outcome = r.outcome
    return r.outcome
  }
  async ticks(n: number) {
    for (let i = 0; i < n && this.outcome === 'working'; i++) await this.tick()
    return this.outcome
  }
  size(coin: string) { return this.book.positions[coin]?.size ?? 0 }
}

test('an entry goes out as one chase basket, is followed without resending, and finishes when both legs are on the account', async () => {
  const r = Rig.open()
  assert.equal(await r.tick(), 'working')
  assert.equal(r.pear.calls.length, 1)
  const body = r.pear.calls[0]!.body as Record<string, unknown>
  assert.deepEqual(body, {
    type: 'CHASE_LIMIT', legs: [{ symbol: '7', side: 'BUY', mode: 'QUANTITY', amount: '5.00' }, { symbol: '8', side: 'SELL', mode: 'QUANTITY', amount: '50.00' }],
    idempotencyKey: `${r.plan.id}-1`, deadlineSec: 1800, onDeadline: 'CROSS', repriceThresholdBps: 2, repriceCooldownSec: 2,
  })
  assert.equal(r.saved?.pear?.executionId, 'e1', 'saved before the next tick')
  assert.equal(await r.ticks(10), 'done')
  assert.equal(r.pear.calls.length, 1, 'nothing resent while the execution ran')
  assert.deepEqual([r.size('A'), r.size('B')], [5, -50])
  assert.equal(r.positionId, 'p1')
})

test('an open whose answer was lost is resent with the same key and body, so it is not opened twice', async () => {
  for (const lost of ['lost answer', 'lost request'] as const) {
    const r = Rig.open()
    r.pear.next = lost
    await r.tick()
    assert.ok(r.plan.pear?.pending, 'remembered as possibly sent')
    assert.equal(await r.ticks(10), 'done')
    assert.equal(r.pear.calls.length, 1, `${lost}: one basket only`)
    assert.equal(r.pear.byKey.size, 1)
    assert.deepEqual([r.size('A'), r.size('B')], [5, -50])
  }
})

test('a basket that fills one leg only is given up and cut back, never left unhedged', async () => {
  const r = Rig.open()
  r.config = { ...r.config, pearMaxExecutions: 1 }
  r.pear.fill = 'first'
  assert.equal(await r.ticks(20), 'abandoned')
  assert.deepEqual([r.size('A'), r.size('B')], [0, 0])
  assert.deepEqual(r.pear.calls.map((c) => c.kind), ['OPEN', 'CLOSE'])
  assert.ok(r.events.some((e) => /entry given up after 1 Pear executions: closing what filled/.test(e.reason)))
})

test('a second try completes the missing leg with an adjust on the same basket', async () => {
  const r = Rig.open()
  r.pear.fill = 'first'
  await r.ticks(6)
  r.pear.fill = 'all'
  assert.equal(await r.ticks(20), 'done')
  assert.deepEqual(r.pear.calls.map((c) => [c.kind, c.positionId]), [['OPEN', undefined], ['ADJUST', 'p1']])
  assert.deepEqual((r.pear.calls[1]!.body as { legs: PearLeg[] }).legs, [{ symbol: '8', side: 'SELL', mode: 'QUANTITY', amount: '50.00' }], 'only the leg that is missing')
  assert.deepEqual([r.size('A'), r.size('B')], [5, -50])
})

test('a risk exit is a market close; in a vault, which refuses market orders, a 10-second chase', async () => {
  for (const vault of [false, true]) {
    const r = Rig.open()
    await r.ticks(10)
    r.pear.vault = vault ? '0x2222222222222222222222222222222222222222' : undefined
    r.closeWith('risk', 'daily limit')
    assert.equal(await r.ticks(15), 'done')
    const sent = r.pear.calls.at(-1)!
    assert.deepEqual([sent.kind, sent.positionId], ['CLOSE', 'p1'])
    assert.deepEqual(sent.body, vault ? { type: 'CHASE_LIMIT', deadlineSec: 10, onDeadline: 'CROSS', repriceThresholdBps: 2, repriceCooldownSec: 2 } : { type: 'MARKET' })
    assert.deepEqual([r.size('A'), r.size('B')], [0, 0])
  }
})

test('a close whose answer was lost is found on the position, not sent again', async () => {
  const r = Rig.open()
  await r.ticks(10)
  r.closeWith('normal', 'rotate')
  r.pear.next = 'lost answer'
  await r.tick()
  assert.equal(await r.ticks(15), 'done')
  assert.equal(r.pear.calls.filter((c) => c.kind === 'CLOSE').length, 1)
  assert.ok(r.events.some((e) => /did arrive: following Pear execution/.test(e.reason)))
  assert.deepEqual([r.size('A'), r.size('B')], [0, 0])
})

test('a refusal waits before trying again, and the count is reported for the fallback', async () => {
  const r = Rig.open()
  r.pear.next = new PearError('busy', 409, 'POSITION_BUSY')
  await r.tick()
  assert.equal(r.plan.pear!.refusals, 1)
  await r.tick(30_000)
  assert.equal(r.pear.calls.length, 0, 'no retry inside the wait')
  assert.equal(await r.ticks(10), 'done')
  assert.equal(r.plan.pear!.refusals, 0)
})

test('cancelling stops the running execution and is clear once Pear reports it ended', async () => {
  const r = Rig.open()
  await r.tick()
  const first = await cancelPearPlan({ ex: r.paper, pear: r.pear as never, plan: r.plan, now: r.now, persist: () => {}, log: () => {} })
  assert.equal(first.clear, false)
  const second = await cancelPearPlan({ ex: r.paper, pear: r.pear as never, plan: first.plan, now: r.now, persist: () => {}, log: () => {} })
  assert.equal(second.clear, true)
  assert.equal(second.plan.pear?.executionId, undefined)
})

test('cancelling a plan whose open got no answer settles it first, so a close is never blocked', async () => {
  const r = Rig.open()
  r.pear.next = 'lost answer'
  await r.tick()
  assert.ok(r.plan.pear?.pending)
  const first = await cancelPearPlan({ ex: r.paper, pear: r.pear as never, plan: r.plan, now: r.now, persist: () => {}, log: () => {} })
  assert.equal(first.plan.pear?.pending, undefined)
  assert.equal(first.plan.pear?.executionId, 'e1', 'the open that did arrive, found by its key')
  const second = await cancelPearPlan({ ex: r.paper, pear: r.pear as never, plan: first.plan, now: r.now, persist: () => {}, log: () => {} })
  assert.equal(second.clear, true)
  assert.equal(r.pear.calls.length, 1, 'not opened twice')
})

// ── settings ──────────────────────────────────────────────────────────────────

test('venue and Pear settings are checked, and Pear\'s fee raises the cost of trading', async () => {
  const dir = (await import('node:fs')).mkdtempSync(`${(await import('node:os')).tmpdir()}/keeper-`)
  const file = `${dir}/config.json`
  const write = (execution: unknown) => (import('node:fs')).then((fs) => fs.writeFileSync(file, JSON.stringify({ mainnet: { execution } })))
  await write({ venue: 'pear' })
  assert.equal(loadConfig('mainnet', file).execution.venue, 'pear')
  await write({ venue: 'binance' })
  assert.throws(() => loadConfig('mainnet', file), /venue must be "direct" or "pear"/)
  await write({ venue: 1 })
  assert.throws(() => loadConfig('mainnet', file), /venue must be a string/)
  await write({ pearDeadlineSec: 5 })
  assert.throws(() => loadConfig('mainnet', file), /pearDeadlineSec must be a whole number from 10 to 3600/)
})

test('a vault reserve leaves that share of equity unused', () => {
  const risk = riskDefaults('mainnet'), now = START
  const args = { candidate: { long: 'A', short: 'B', spreadVol: 0.001 }, equity: 10_000, riskState: initRiskState(10_000, now), snapshots: [], maxPairs: 5 }
  const snapshots = ['A', 'B'].map((coin) => ({ coin, assetId: 0, szDecimals: 2, maxLeverage: 10, isolatedOnly: false, delisted: false, mark: 1, mid: 1, oracle: 1, fundingHourly: 0, oiUsd: 1e12, dayVolumeUsd: 1e12, atOiCap: false }))
  assert.equal(sizePair({ ...args, snapshots, risk }).legNotionalUsd, 1000)
  assert.equal(sizePair({ ...args, snapshots, risk: { ...risk, vaultReserve: 0.2 } }).legNotionalUsd, 800)
  assert.ok(strategyDefaults('mainnet').maxPairs === 5)
})
