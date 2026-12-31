import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HttpRequestError } from '@nktkas/hyperliquid'
import { privateKeyToAccount } from 'viem/accounts'
import { HyperliquidExchange, ledgerEffect, parseMode, RateLimiter, roundPx, roundSize, type HyperliquidOptions, type Transport } from '../src/exchange/hyperliquid.ts'
import { HOUR, type Hex, type LimitOrder } from '../src/types.ts'

const KEY = `0x${'11'.repeat(32)}` as Hex
const SIGNER = privateKeyToAccount(KEY).address.toLowerCase() as Hex
const ME = `0x${'22'.repeat(20)}` as Hex
const OTHER = `0x${'33'.repeat(20)}` as Hex
const CLOID = `0x${'4'.repeat(32)}` as Hex

type Payload = Record<string, unknown> & { type?: string; action?: Record<string, unknown> }
const perp = (o: object = {}) => ({ marginSummary: { accountValue: '1000.0' }, crossMaintenanceMarginUsed: '10.0', assetPositions: [], time: 1, ...o })
const defaults: Record<string, unknown> = {
  metaAndAssetCtxs: [
    { universe: [{ name: 'BTC', szDecimals: 5, maxLeverage: 40 }, { name: 'OLD', szDecimals: 0, maxLeverage: 3, isDelisted: true, onlyIsolated: true }] },
    [{ markPx: '100000', midPx: '100001', oraclePx: '100002', funding: '0.0000125', openInterest: '10', dayNtlVlm: '5' }, { markPx: '1', midPx: null, oraclePx: '1', funding: '0', openInterest: '3', dayNtlVlm: '0' }],
  ],
  perpsAtOpenInterestCap: ['BTC'],
  userAbstraction: 'disabled',
  openOrders: [],
  clearinghouseState: perp(),
  spotClearinghouseState: { balances: [{ coin: 'USDC', token: 0, total: '500.0', hold: '0' }] },
}

/** An exchange over canned answers. A function answer sees the request and may throw. */
function fake(answers: Record<string, unknown> = {}, o: Partial<HyperliquidOptions> = {}) {
  const calls: Payload[] = []
  const transport: Transport = {
    isTestnet: true,
    async request<T>(_endpoint: string, payload: unknown): Promise<T> {
      const p = payload as Payload
      calls.push(p)
      const kind = p.type ?? String(p.action?.type)
      const a = { ...defaults, ...answers }[kind]
      if (a === undefined) throw new Error(`no answer for ${kind}`)
      return (typeof a === 'function' ? (a as (p: Payload) => unknown)(p) : a) as T
    },
  }
  const warnings: string[] = []
  const ex = new HyperliquidExchange({ network: 'testnet', transport, limiter: new RateLimiter(), retryMs: 1, onWarn: (m) => warnings.push(m), ...o })
  return { ex, calls, warnings, count: (kind: string) => calls.filter((c) => (c.type ?? c.action?.type) === kind).length }
}
const order = (o: Partial<LimitOrder> = {}): LimitOrder => ({ coin: 'BTC', side: 'buy', size: 0.001, px: 100_000, reduceOnly: false, tif: 'Alo', cloid: CLOID, ...o })
const http = (status?: number) => new HttpRequestError(status ? { response: new Response('', { status }) } : { detail: 'timed out' })

test('prices never get more aggressive by rounding; sizes round to the lot', () => {
  assert.equal(roundPx(1.23456, 'buy', 0), 1.2345)
  assert.equal(roundPx(1.23456, 'sell', 0), 1.2346)
  assert.equal(roundPx(1.2345, 'sell', 0), 1.2345)
  assert.equal(roundPx(123456.7, 'sell', 5), 123457)
  assert.equal(roundPx(123456.7, 'buy', 5), 123456)
  assert.equal(roundPx(0.0001234567, 'sell', 0), 0.000124)
  assert.equal(roundPx(99999.6, 'sell', 0), 100000)
  assert.equal(roundPx(0.99999999, 'sell', 0), 1)
  assert.equal(roundPx(1.29, 'sell', 5), 1.3)
  assert.equal(roundSize(0.3 - 0.1, 1), 0.2)
  assert.equal(roundSize(-1.29, 1), -1.2)
  assert.equal(roundSize(0.04, 1), 0)
})

test('snapshots carry OI in USD, caps and restrictions', async () => {
  const [btc, old] = await fake().ex.snapshots()
  assert.deepEqual([btc!.oiUsd, btc!.atOiCap, btc!.isolatedOnly, btc!.delisted], [1_000_000, true, false, false])
  assert.deepEqual([old!.assetId, old!.mid, old!.isolatedOnly, old!.delisted], [1, null, true, true])
})

test('funding history pages past 500 rows, without gaps or repeats', async () => {
  const all = Array.from({ length: 1200 }, (_, i) => ({ coin: 'BTC', time: (i + 1) * HOUR, fundingRate: String(i), premium: '0' }))
  const { ex, count } = fake({ fundingHistory: (p: Payload) => all.filter((r) => r.time >= (p.startTime as number) && r.time <= (p.endTime as number)).slice(0, 500) })
  const got = await ex.fundingHistory('BTC', HOUR, 1150 * HOUR)
  assert.equal(got.length, 1149)
  assert.deepEqual([got[0]!.t, got.at(-1)!.t], [2 * HOUR, 1150 * HOUR])
  assert.equal(count('fundingHistory'), 3)
})

test('fills page past the cap, keep perps only, and tell our liquidations from others', async () => {
  const row = (i: number, o = {}) => ({ coin: 'BTC', px: '1', sz: '1', side: 'B', time: 1000 + Math.floor(i / 2), closedPnl: '0', hash: '0x1', oid: i, crossed: true, fee: '0.1', tid: i, feeToken: 'USDC', twapId: null, ...o })
  const all = [...Array.from({ length: 2300 }, (_, i) => row(i)), row(9000, { time: 9e6, coin: '@107' }), row(9001, { time: 9e6, liquidation: { liquidatedUser: OTHER } }), row(9002, { time: 9e6, liquidation: { liquidatedUser: ME } })]
  const { ex } = fake({ userFillsByTime: (p: Payload) => all.filter((r) => r.time >= (p.startTime as number)).slice(0, 2000) }, { accountAddress: ME })
  const got = await ex.fills(0)
  assert.equal(got.length, 2302)
  assert.deepEqual(got.slice(-2).map((f) => f.liquidation), [false, true])
})

test('candle volume becomes USD', async () => {
  const { ex } = fake({ candleSnapshot: [{ t: 0, T: 1, s: 'BTC', i: '1d', o: '1', h: '3', l: '1', c: '2', v: '10', n: 1 }] })
  assert.deepEqual(await ex.dailyCandles('BTC', 0, 5), [{ t: 0, o: 1, h: 3, l: 1, c: 2, volumeUsd: 20 }])
})

test('equity: standard mode ignores spot USDC, unified mode is the USDC total', async () => {
  assert.equal((await fake({}, { accountAddress: ME }).ex.account()).equity, 1000)
  assert.equal((await fake({ userAbstraction: 'default' }, { accountAddress: ME }).ex.account()).equity, 1000)
  const unified = await fake(
    { userAbstraction: 'unifiedAccount', spotClearinghouseState: { balances: [{ coin: 'USDC', token: 0, total: '3000.0', hold: '9' }, { coin: 'HYPE', token: 150, total: '5' }], tokenToAvailableAfterMaintenance: [[0, '2960.0']] } },
    { accountAddress: ME },
  ).ex.account()
  assert.deepEqual([unified.equity, unified.maintenanceMargin], [3000, 40])
})

test('refuses modes it cannot value', async () => {
  await assert.rejects(fake({ userAbstraction: 'portfolioMargin' }, { accountAddress: ME }).ex.account(), /portfolio margin/)
  await assert.rejects(fake({ userAbstraction: 'dexAbstraction' }, { accountAddress: ME }).ex.account(), /cannot measure/)
  await assert.rejects(fake({ userAbstraction: 'somethingNew' }, { accountAddress: ME }).ex.account(), /somethingNew/)
  assert.throws(() => parseMode('x'))
  await assert.rejects(fake({ spotClearinghouseState: { balances: [], tokenToAvailableAfterMaintenance: [[0, '1']] } }, { accountAddress: ME }).ex.account(), /shared collateral/)
})

test('open orders are read before positions', async () => {
  const { ex, calls } = fake({}, { accountAddress: ME })
  await ex.account()
  const kinds = calls.map((c) => c.type)
  assert.ok(kinds.indexOf('openOrders') < kinds.indexOf('clearinghouseState'))
})

test('ledger updates are signed from the account and depend on its mode', () => {
  const send = (o: object) => ({ type: 'send' as const, user: ME, destination: ME, sourceDex: '', destinationDex: 'spot', token: 'USDC', amount: '10', usdcValue: '10', fee: '0', nativeTokenFee: '0', nonce: 1, feeToken: '', ...o })
  const std = (d: Parameters<typeof ledgerEffect>[0]) => ledgerEffect(d, ME, 'standard')
  const uni = (d: Parameters<typeof ledgerEffect>[0]) => ledgerEffect(d, ME, 'unified')
  const both = (d: Parameters<typeof ledgerEffect>[0]) => [std(d), uni(d)]
  assert.deepEqual(both({ type: 'deposit', usdc: '5' }), [5, 5])
  assert.deepEqual(both({ type: 'withdraw', usdc: '24', nonce: 1, fee: '1' }), [-25, -25])
  assert.deepEqual(both({ type: 'accountClassTransfer', usdc: '5', toPerp: true }), [5, null])
  assert.deepEqual(both({ type: 'accountClassTransfer', usdc: '5', toPerp: false }), [-5, null])
  assert.deepEqual(both(send({})), [-10, null])
  assert.deepEqual(both(send({ sourceDex: 'spot', destinationDex: '' })), [10, null])
  assert.deepEqual(both(send({ destinationDex: 'xyz' })), [-10, null])
  assert.deepEqual(both(send({ destination: OTHER, destinationDex: '', fee: '1', feeToken: 'USDC' })), [-11, -11])
  assert.deepEqual(both(send({ user: OTHER, sourceDex: 'spot', destinationDex: 'spot', fee: '1', feeToken: 'USDC' })), [null, 10])
  assert.deepEqual(both(send({ token: 'HYPE', destination: OTHER })), [null, null])
  assert.deepEqual(both({ type: 'internalTransfer', usdc: '7', user: OTHER, destination: ME, fee: '1' }), [7, 7])
  assert.deepEqual(both({ type: 'subAccountTransfer', usdc: '7', user: ME, destination: OTHER }), [-7, -7])
  assert.deepEqual(both({ type: 'spotTransfer', token: 'USDC', amount: '7', usdcValue: '7', user: ME, destination: OTHER, fee: '0', nativeTokenFee: '0', nonce: 1, feeToken: '' }), [null, -7])
  assert.deepEqual(both({ type: 'vaultDeposit', vault: OTHER, usdc: '7' }), [-7, -7])
  assert.deepEqual(both({ type: 'vaultDeposit', vault: ME, usdc: '7' }), [7, 7])
  assert.deepEqual(both({ type: 'vaultWithdraw', vault: ME, user: OTHER, requestedUsd: '10', commission: '1', closingCost: '0', basis: '5', netWithdrawnUsd: '9' }), [-10, -10])
  assert.deepEqual(both({ type: 'liquidation', liquidatedNtlPos: '1', accountValue: '1', leverageType: 'Cross', liquidatedPositions: [] }), [null, null])
  assert.deepEqual(both({ type: 'borrowLend', token: 'USDC', operation: 'supply', amount: '1', interestAmount: '0' }), [null, 'unknown'])
  assert.equal(std({ type: 'brandNew' } as never), 'unknown')
})

test('an unknown ledger update is reported, not dropped', async () => {
  const { ex, warnings } = fake({ userNonFundingLedgerUpdates: [{ time: 5, hash: '0x1', delta: { type: 'brandNew' } }] }, { accountAddress: ME })
  assert.deepEqual(await ex.transfers(0), [{ at: 5, usd: 0, kind: 'unhandled:brandNew', hash: '0x1' }])
  assert.match(warnings[0]!, /brandNew/)
})

test('without a key nothing is sent', async () => {
  const { ex, calls } = fake({}, { accountAddress: ME })
  await assert.rejects(ex.place([order()]), /HL_AGENT_KEY/)
  await assert.rejects(ex.cancel([{ coin: 'BTC', cloid: CLOID }]), /HL_AGENT_KEY/)
  await assert.rejects(ex.setLeverage('BTC', 3), /HL_AGENT_KEY/)
  await assert.rejects(fake().ex.account(), /no account/)
  assert.equal(calls.length, 0)
})

test('place reports each order separately, and checks what it can locally', async () => {
  const { ex, calls } = fake({ order: { status: 'ok', response: { type: 'order', data: { statuses: [{ resting: { oid: 7 } }, { error: 'Insufficient margin to place order. asset=0' }, { filled: { oid: 8, totalSz: '0.001', avgPx: '99999' } }] } } } }, { agentKey: KEY, accountAddress: ME })
  const r = await ex.place([order(), order({ size: 0.00005 }), order({ side: 'sell', px: 100_000.4 }), order({ size: 0.00005, reduceOnly: true }), order({ coin: 'NOPE' })])
  assert.deepEqual(r.map((x) => x.status), ['resting', 'rejected', 'rejected', 'filled', 'rejected'])
  assert.match((r[1] as { error: string }).error, /minimum value/)
  const sent = calls.find((c) => c.action)!
  const orders = sent.action!.orders as { p: string; s: string; b: boolean; c: string }[]
  assert.equal(orders.length, 3)
  assert.deepEqual([orders[1]!.b, orders[1]!.p], [false, '100001'])
  assert.ok((sent.expiresAfter as number) > Date.now())
})

test('one error for a whole batch applies to all of it', async () => {
  const run = async (answer: unknown) => (await fake({ order: answer }, { agentKey: KEY }).ex.place([order(), order()])).map((r) => (r.status === 'rejected' ? r.error : r.status))
  assert.deepEqual(await run({ status: 'err', response: 'User or API Wallet does not exist.' }), Array(2).fill('User or API Wallet does not exist.'))
  assert.deepEqual(await run({ status: 'ok', response: { type: 'order', data: { statuses: [{ error: 'Price must be divisible by tick size.' }] } } }), Array(2).fill('Price must be divisible by tick size.'))
})

test('place is never retried; reads and cancels are', async () => {
  const placing = fake({ order: () => { throw http() } }, { agentKey: KEY })
  await assert.rejects(placing.ex.place([order()]), /timed out/)
  assert.equal(placing.count('order'), 1)

  let failures = 2
  const flaky = (answer: unknown) => () => { if (failures-- > 0) throw http(failures ? 502 : undefined); return answer }
  const reading = fake({ l2Book: flaky({ levels: [[{ px: '1', sz: '2' }], []] }) })
  assert.deepEqual(await reading.ex.book('BTC'), { bids: [{ px: 1, sz: 2 }], asks: [] })
  assert.equal(reading.count('l2Book'), 3)

  failures = 1
  const cancelling = fake({ cancelByCloid: flaky({ status: 'ok', response: { type: 'cancel', data: { statuses: ['success'] } } }) }, { agentKey: KEY })
  await cancelling.ex.cancel([{ coin: 'BTC', cloid: CLOID }])
  assert.equal(cancelling.count('cancelByCloid'), 2)

  const refused = fake({ l2Book: () => { throw http(422) } })
  await assert.rejects(refused.ex.book('BTC'))
  assert.equal(refused.count('l2Book'), 1)
})

test('cancelling an order that is already gone is fine; other refusals are not', async () => {
  const cancel = (error: string) => fake({ cancelByCloid: { status: 'ok', response: { type: 'cancel', data: { statuses: ['success', { error }] } } } }, { agentKey: KEY }).ex.cancel([{ coin: 'BTC', cloid: CLOID }, { coin: 'BTC', cloid: CLOID }])
  await cancel('Order was never placed, already canceled, or filled. asset=0')
  await assert.rejects(cancel('Something else'), /Something else/)
})

test('verifyAccess recognizes an approved agent, an expired one, and a stranger', async () => {
  const roles = (signer: object) => (p: Payload) => (p.user === SIGNER ? signer : { role: 'user' })
  const run = (extraAgents: unknown, role: object = { role: 'missing' }) => fake({ userRole: roles(role), extraAgents }, { agentKey: KEY, accountAddress: ME }).ex.verifyAccess()
  const soon = Date.now() + 90 * 86_400_000
  const good = await run([{ address: SIGNER, name: 'keeper', validUntil: soon }])
  assert.deepEqual([good.ok, good.via, good.expiresAt, good.mode, good.equity], [true, 'agent', soon, 'standard', 1000])
  assert.match((await run([{ address: SIGNER, name: 'keeper', validUntil: 1 }])).problems[0]!, /expired/)
  assert.equal((await run([], { role: 'agent', data: { user: ME } })).ok, true)
  assert.match((await run([])).problems[0]!, /not an approved/)
  const alone = await fake({ userRole: { role: 'agent', data: { user: ME } } }, { agentKey: KEY }).ex.verifyAccess()
  assert.match(alone.problems[0]!, new RegExp(`HL_ACCOUNT_ADDRESS=${ME}`))
})

test('the limiter keeps room for priority calls and serves them first', async () => {
  let now = 0
  const limiter = new RateLimiter({ priority: 100, bulk: 50 }, () => now)
  const done: string[] = []
  const go = (name: string, w: number, bulk: boolean) => limiter.acquire(w, bulk).then(() => done.push(name))
  void go('bulk1', 40, true)
  void go('bulk2', 40, true)
  void go('risk1', 40, false)
  await new Promise((r) => setTimeout(r, 30))
  assert.deepEqual(done, ['bulk1', 'risk1'], 'a waiting bulk call does not hold up a priority call')
  void go('risk2', 40, false)
  now = 60_001
  await new Promise((r) => setTimeout(r, 1100))
  assert.equal(done[2], 'risk2')
  assert.equal(limiter.used(), 40)
  now = 130_000
  await new Promise((r) => setTimeout(r, 1100))
  assert.equal(done[3], 'bulk2')
})
