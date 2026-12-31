import { ApiRequestError, ExchangeClient, HttpRequestError, HttpTransport, InfoClient, TransportError } from '@nktkas/hyperliquid'
import type { UserNonFundingLedgerUpdatesResponse } from '@nktkas/hyperliquid/api/info'
import { formatPrice, formatSize } from '@nktkas/hyperliquid/utils'
import { privateKeyToAccount } from 'viem/accounts'
import { DAY, HOUR } from '../types.ts'
import type { AccountState, AssetSnapshot, Book, Candle, Exchange, Fill, FundingPayment, FundingPoint, Hex, LimitOrder, Network, PlaceResult, Side, Transfer } from '../types.ts'

// ── prices and sizes ──────────────────────────────────────────────────────────

/** Hyperliquid refuses orders below this notional, except a reduce-only order that closes a whole position. */
export const MIN_NOTIONAL = 10

/**
 * The nearest valid price that is no more aggressive than `px`: buys round down, sells round up.
 * So a post-only price never crosses, and a crossing price never passes its cap. A touch price is
 * already on a tick, so a cap beyond the touch still reaches it.
 */
export function roundPx(px: number, side: Side, szDecimals: number): number {
  // Whole prices are always valid, but formatPrice cuts 123456.7 to 123450.
  if (px >= 100_000) return side === 'buy' ? Math.floor(px) : Math.ceil(px)
  const down = Number(formatPrice(px, szDecimals))
  if (side === 'buy' || down >= px) return down
  const decimals = Math.min(Math.max(6 - szDecimals, 0), Math.max(0, 4 - Math.floor(Math.log10(down))))
  return Number(formatPrice((down + 10 ** -decimals).toFixed(decimals), szDecimals))
}

/** Size rounded toward zero to the coin's lot; 0 if below one lot. The epsilon absorbs float noise (0.3 - 0.1). */
export function roundSize(size: number, szDecimals: number): number {
  const f = 10 ** szDecimals
  return Math.sign(size) * (Math.floor(Math.abs(size) * f + 1e-6) / f)
}

// ── rate limit ────────────────────────────────────────────────────────────────

const WINDOW = 60_000

/**
 * Hyperliquid allows 1200 weight a minute per IP. Bulk history may only use part of it, and waiting
 * priority calls always go first, so a daily refresh cannot starve the risk loop.
 */
export class RateLimiter {
  private spent: { t: number; w: number }[] = []
  private readonly waiting: Record<'priority' | 'bulk', { w: number; go: () => void }[]> = { priority: [], bulk: [] }
  private pausedUntil = 0
  private timer?: NodeJS.Timeout

  constructor(
    private readonly limits = { priority: 1100, bulk: 700 },
    private readonly now: () => number = Date.now,
  ) {}

  acquire(weight: number, bulk = false): Promise<void> {
    return new Promise((go) => {
      this.waiting[bulk ? 'bulk' : 'priority'].push({ w: weight, go })
      this.pump()
    })
  }

  /** Weight that is only known afterwards (rows returned); negative gives back an overestimate. */
  charge(weight: number) {
    if (weight) this.spent.push({ t: this.now(), w: weight })
  }

  pause(ms: number) {
    this.pausedUntil = Math.max(this.pausedUntil, this.now() + ms)
  }

  used(): number {
    const cut = this.now() - WINDOW
    this.spent = this.spent.filter((s) => s.t > cut)
    return this.spent.reduce((a, s) => a + s.w, 0)
  }

  private pump() {
    clearTimeout(this.timer)
    const { priority, bulk } = this.waiting
    while (priority.length || bulk.length) {
      const isPriority = priority.length > 0
      const next = (isPriority ? priority : bulk)[0]!
      const used = this.used()
      const wait = this.pausedUntil - this.now()
      if (wait > 0 || (used > 0 && used + next.w > (isPriority ? this.limits.priority : this.limits.bulk))) {
        const expiry = (this.spent[0]?.t ?? 0) + WINDOW - this.now()
        this.timer = setTimeout(() => this.pump(), Math.max(10, wait > 0 ? wait : Math.min(expiry, 1000)))
        return
      }
      ;(isPriority ? priority : bulk).shift()
      this.spent.push({ t: this.now(), w: next.w })
      next.go()
    }
  }
}

/** The limit is per IP, so every client of a network in this process shares one limiter. */
const limiters = new Map<Network, RateLimiter>()
const sharedLimiter = (n: Network) => limiters.get(n) ?? limiters.set(n, new RateLimiter()).get(n)!

// ── account modes and ledger ──────────────────────────────────────────────────

/**
 * How an account's collateral is held (Hyperliquid "account abstraction").
 * standard: perps have their own USDC balance; equity is the perp account value, spot USDC is separate.
 * unified: one USDC balance backs perps and spot. The API then reports it all, including unrealized
 * P&L, as the spot USDC total, and the perp account value is only the part in use as margin.
 */
export type AccountMode = 'standard' | 'unified'

const UNSUPPORTED: Record<string, string> = {
  portfolioMargin: 'portfolio margin (equity then depends on borrowed and supplied tokens)',
  dexAbstraction: 'the discontinued DEX abstraction mode',
}

export function parseMode(raw: string): AccountMode {
  if (raw === 'unifiedAccount') return 'unified'
  // "default" is an account that never chose: perp and spot balances are separate, as in "disabled".
  if (raw === 'disabled' || raw === 'default') return 'standard'
  throw new Error(`this account is in ${UNSUPPORTED[raw] ?? `an account mode this keeper does not know ("${raw}")`}, whose equity the keeper cannot measure correctly. Switch it to a standard or unified account in the Hyperliquid app, or trade from a separate subaccount.`)
}

type LedgerUpdate = UserNonFundingLedgerUpdatesResponse[number]

/**
 * A ledger update as a change of the equity `account()` reports, from `me`'s viewpoint.
 * null: does not touch that equity, or is P&L already counted in fills.
 * 'unknown': the keeper cannot tell, and says so instead of guessing.
 */
export function ledgerEffect(d: LedgerUpdate['delta'], me: string, mode: AccountMode): number | null | 'unknown' {
  const unified = mode === 'unified'
  const isMe = (a: string) => a.toLowerCase() === me.toLowerCase()
  const usdc = (token: string) => token === 'USDC'
  /** Out of the sender's pool (with its fee), into the receiver's; both when moving between own pools. */
  const move = (amount: number, fee: number, from: boolean, to: boolean) => (from ? -amount - fee : 0) + (to ? amount : 0) || null
  switch (d.type) {
    case 'deposit':
      return Number(d.usdc)
    case 'withdraw':
      return -Number(d.usdc) - Number(d.fee)
    case 'accountClassTransfer':
      return unified ? null : d.toPerp ? Number(d.usdc) : -Number(d.usdc)
    case 'internalTransfer':
      return move(Number(d.usdc), Number(d.fee), isMe(d.user), isMe(d.destination))
    case 'subAccountTransfer':
      return move(Number(d.usdc), 0, isMe(d.user), isMe(d.destination))
    case 'spotTransfer':
      return unified && usdc(d.token) ? move(Number(d.amount), usdc(d.feeToken) ? Number(d.fee) : 0, isMe(d.user), isMe(d.destination)) : null
    case 'send': {
      if (!usdc(d.token)) return null
      // Dex "" is the main perp account, "spot" the spot account, anything else a builder dex.
      const counted = (dex: string) => unified || dex === ''
      return move(Number(d.amount), usdc(d.feeToken) ? Number(d.fee) : 0, isMe(d.user) && counted(d.sourceDex), isMe(d.destination) && counted(d.destinationDex))
    }
    case 'vaultCreate':
      return isMe(d.vault) ? Number(d.usdc) : -Number(d.usdc) - Number(d.fee)
    case 'vaultDeposit':
      return isMe(d.vault) ? Number(d.usdc) : -Number(d.usdc)
    case 'vaultWithdraw':
      return isMe(d.vault) ? -Number(d.netWithdrawnUsd) - Number(d.commission) : Number(d.netWithdrawnUsd)
    case 'vaultDistribution':
      return (isMe(d.vault) ? -1 : 1) * Number(d.usdc) || null
    case 'vaultLeaderCommission':
      return isMe(d.user) ? Number(d.usdc) : null
    case 'rewardsClaim':
      // Rewards name their token when they are paid to the spot account; older ones, without it, went to perps.
      if (d.token !== '' && !usdc(d.token)) return null
      return d.token === '' || unified ? Number(d.amount) : null
    case 'liquidation':
      return null
    case 'spotGenesis':
    case 'cStakingTransfer':
    case 'deployGasAuction':
      return unified && usdc(d.token) ? 'unknown' : null
    case 'borrowLend':
      return unified && usdc(d.token) ? 'unknown' : null
    case 'activateDexAbstraction':
      return 'unknown'
    default:
      return 'unknown'
  }
}

// ── the exchange ──────────────────────────────────────────────────────────────

/** The one SDK method the clients need; tests pass a fake. */
export interface Transport {
  isTestnet: boolean
  request<T>(endpoint: 'info' | 'exchange', payload: unknown, signal?: AbortSignal): Promise<T>
}

export interface HyperliquidOptions {
  network: Network
  agentKey?: Hex
  accountAddress?: Hex
  vaultAddress?: Hex
  onWarn?: (message: string) => void
  transport?: Transport
  limiter?: RateLimiter
  /** Delay unit of the read retries, for tests. */
  retryMs?: number
}

export interface AccessReport {
  ok: boolean
  network: Network
  signer?: Hex
  /** Whose positions are traded: the vault or subaccount if set, else the account. */
  trading?: Hex
  via?: 'account key' | 'agent'
  agentName?: string
  /** When the agent's approval ends. undefined: not applicable or not reported by the exchange. */
  expiresAt?: number
  mode?: AccountMode
  equity?: number
  problems: string[]
  warnings: string[]
}

/** An order that has not landed within this long is refused by the exchange, so a timed-out request cannot surprise us later. */
export const ORDER_EXPIRY_MS = 30_000
const MODE_TTL = 60_000
const SNAPSHOT_TTL = 3_000
const TIME_PAGE = 500

const num = (s: string | null | undefined) => Number(s ?? NaN)
const side = (s: 'A' | 'B'): Side => (s === 'B' ? 'buy' : 'sell')
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class HyperliquidExchange implements Exchange {
  readonly kind = 'live' as const
  readonly network: Network
  /** The address that signs; undefined without a key. */
  readonly signer?: Hex
  readonly #info: InfoClient
  readonly #trade?: ExchangeClient
  readonly #account?: Hex
  readonly #vault?: Hex
  readonly #limiter: RateLimiter
  readonly #warn: (m: string) => void
  readonly #retryMs: number
  #snapshot?: { at: number; data: Promise<AssetSnapshot[]> }
  #assets?: Map<string, { id: number; szDecimals: number }>
  #mode?: { at: number; mode: AccountMode }
  #closed = false

  constructor(o: HyperliquidOptions) {
    this.network = o.network
    const transport: Transport = o.transport ?? new HttpTransport({ isTestnet: o.network === 'testnet' })
    if (transport.isTestnet !== (o.network === 'testnet')) throw new Error(`transport does not match network ${o.network}`)
    this.#info = new InfoClient({ transport })
    this.#limiter = o.limiter ?? sharedLimiter(o.network)
    this.#warn = o.onWarn ?? ((m) => console.warn(m))
    this.#retryMs = o.retryMs ?? 500
    this.#vault = o.vaultAddress
    if (o.agentKey) {
      const wallet = privateKeyToAccount(o.agentKey)
      this.signer = wallet.address.toLowerCase() as Hex
      this.#trade = new ExchangeClient({ wallet, transport, defaultVaultAddress: o.vaultAddress })
    }
    this.#account = o.accountAddress ?? this.signer
  }

  /** The address whose balances and positions are traded. */
  get address(): Hex | undefined {
    return this.#vault ?? this.#account
  }

  #user(): Hex {
    if (!this.address) throw new Error('no account: set HL_ACCOUNT_ADDRESS (and HL_AGENT_KEY to trade), or run in paper mode')
    return this.address
  }

  #client(): ExchangeClient {
    if (!this.#trade) throw new Error('no signing key: set HL_AGENT_KEY to trade, or run in paper mode')
    return this.#trade
  }

  /**
   * An idempotent call with retries on 429, 5xx and network failures. `rows` prices the extra weight
   * of list endpoints: estimated before the call, corrected after it. Never used for place().
   */
  async #read<T>(weight: number, call: () => Promise<T>, o: { bulk?: boolean; estRows?: number; perRows?: number } = {}): Promise<T> {
    const extra = (n: number) => Math.ceil(n / (o.perRows ?? 20))
    const estimate = extra(o.estRows ?? 0)
    for (let attempt = 0; ; attempt++) {
      if (this.#closed) throw new Error('exchange is closed')
      await this.#limiter.acquire(weight + estimate, o.bulk)
      try {
        const r = await call()
        if (o.estRows !== undefined && Array.isArray(r)) this.#limiter.charge(extra(r.length) - estimate)
        return r
      } catch (e) {
        const status = e instanceof HttpRequestError ? e.response?.status : undefined
        const retry = e instanceof TransportError && (status === undefined || status === 429 || status >= 500)
        if (!retry || attempt >= 4) throw e
        const delay = this.#retryMs * 2 ** attempt * (status === 429 ? 8 : 1) * (1 + Math.random() / 4)
        if (status === 429) this.#limiter.pause(delay)
        else await sleep(delay)
      }
    }
  }

  // ── market data ──

  async #loadAssets() {
    if (!this.#assets) await this.snapshots()
    return this.#assets!
  }

  async #asset(coin: string) {
    const a = (await this.#loadAssets()).get(coin)
    if (!a) throw new Error(`${coin} is not a perp on Hyperliquid ${this.network}`)
    return a
  }

  /** Overlapping and back-to-back callers share one request. */
  snapshots(): Promise<AssetSnapshot[]> {
    if (this.#snapshot && Date.now() - this.#snapshot.at < SNAPSHOT_TTL) return this.#snapshot.data
    const s = { at: Date.now(), data: this.#fetchSnapshots() }
    this.#snapshot = s
    s.data.catch(() => { if (this.#snapshot === s) this.#snapshot = undefined })
    return s.data
  }

  async #fetchSnapshots(): Promise<AssetSnapshot[]> {
    const [[meta, ctxs], capped] = await Promise.all([this.#read(20, () => this.#info.metaAndAssetCtxs()), this.#read(20, () => this.#info.perpsAtOpenInterestCap())])
    if (meta.universe.length !== ctxs.length) throw new Error('metaAndAssetCtxs: universe and contexts do not line up')
    const caps = new Set(capped)
    this.#assets = new Map(meta.universe.map((u, i) => [u.name, { id: i, szDecimals: u.szDecimals }]))
    return meta.universe.map((u, i) => {
      const c = ctxs[i]!
      return {
        coin: u.name,
        assetId: i,
        szDecimals: u.szDecimals,
        maxLeverage: u.maxLeverage,
        isolatedOnly: Boolean(u.onlyIsolated || u.marginMode),
        delisted: Boolean(u.isDelisted),
        mark: num(c.markPx),
        mid: c.midPx === null ? null : num(c.midPx),
        oracle: num(c.oraclePx),
        fundingHourly: num(c.funding),
        oiUsd: num(c.openInterest) * num(c.markPx),
        dayVolumeUsd: num(c.dayNtlVlm),
        atOiCap: caps.has(u.name),
      }
    })
  }

  /** Time-ranged lists come oldest first and capped (500 or 2000 rows): continue from the last time until a short page. */
  async #pages<T extends { time: number }>(fetch: (from: number) => Promise<T[]>, from: number, key: (r: T) => string): Promise<T[]> {
    const seen = new Map<string, T>()
    for (;;) {
      const page = await fetch(from)
      const before = seen.size
      for (const r of page) seen.set(key(r), r)
      if (page.length < TIME_PAGE || seen.size === before) return [...seen.values()].sort((a, b) => a.time - b.time)
      from = page.at(-1)!.time
    }
  }

  async fundingHistory(coin: string, startMs: number, endMs: number, bulk = endMs - startMs > 48 * HOUR): Promise<FundingPoint[]> {
    const rows = await this.#pages(
      (from) => this.#read(20, () => this.#info.fundingHistory({ coin, startTime: from, endTime: endMs }), { bulk, estRows: Math.min(TIME_PAGE, (endMs - from) / HOUR) }),
      startMs + 1,
      (r) => String(r.time),
    )
    return rows.filter((r) => r.time > startMs && r.time <= endMs).map((r) => ({ t: r.time, rate: num(r.fundingRate) }))
  }

  async dailyCandles(coin: string, startMs: number, endMs: number): Promise<Candle[]> {
    const rows = await this.#read(20, () => this.#info.candleSnapshot({ coin, interval: '1d', startTime: startMs, endTime: endMs }), { bulk: true, estRows: (endMs - startMs) / DAY, perRows: 60 })
    return rows
      .filter((r) => r.t >= startMs && r.t <= endMs)
      .map((r) => ({ t: r.t, o: num(r.o), h: num(r.h), l: num(r.l), c: num(r.c), volumeUsd: num(r.v) * num(r.c) }))
      .sort((a, b) => a.t - b.t)
  }

  async book(coin: string): Promise<Book> {
    const b = await this.#read(2, () => this.#info.l2Book({ coin }))
    if (!b) throw new Error(`${coin} has no order book on Hyperliquid ${this.network}`)
    const levels = (xs: { px: string; sz: string }[]) => xs.map((l) => ({ px: num(l.px), sz: num(l.sz) }))
    return { bids: levels(b.levels[0]), asks: levels(b.levels[1]) }
  }

  // ── account ──

  async #accountMode(user: Hex): Promise<AccountMode> {
    if (!this.#mode || Date.now() - this.#mode.at > MODE_TTL) {
      this.#mode = { at: Date.now(), mode: parseMode(await this.#read(20, () => this.#info.userAbstraction({ user }))) }
    }
    return this.#mode.mode
  }

  async account(): Promise<AccountState> {
    const user = this.#user()
    const [mode, assets] = await Promise.all([this.#accountMode(user), this.#loadAssets()])
    // Orders strictly before positions: an order that fills in between is then missing from both
    // the open orders and the unfilled remainder, instead of from the position.
    const orders = await this.#read(20, () => this.#info.openOrders({ user }))
    const [perp, spot] = await Promise.all([this.#read(2, () => this.#info.clearinghouseState({ user })), this.#read(2, () => this.#info.spotClearinghouseState({ user }))])

    const afterMaintenance = spot.tokenToAvailableAfterMaintenance?.find(([token]) => token === 0)?.[1]
    let equity: number
    let maintenanceMargin: number
    if (mode === 'unified') {
      equity = num(spot.balances.find((b) => b.coin === 'USDC')?.total ?? '0')
      // USDC total minus what is available after maintenance covers builder dexes too, which share this collateral.
      maintenanceMargin = Math.max(num(perp.crossMaintenanceMarginUsed), afterMaintenance === undefined ? 0 : equity - num(afterMaintenance))
    } else {
      if (afterMaintenance !== undefined) throw new Error('the exchange reports shared collateral for an account in standard mode: equity cannot be measured safely')
      equity = num(perp.marginSummary.accountValue)
      const isolated = perp.assetPositions.filter((a) => a.position.leverage.type === 'isolated')
      maintenanceMargin = num(perp.crossMaintenanceMarginUsed) + isolated.reduce((s, a) => s + num(a.position.positionValue) / (2 * a.position.maxLeverage), 0)
    }
    if (!Number.isFinite(equity) || !Number.isFinite(maintenanceMargin)) throw new Error('the exchange returned an unreadable account value')
    return {
      at: perp.time,
      equity,
      maintenanceMargin,
      positions: perp.assetPositions
        .map(({ position: p }) => ({ coin: p.coin, size: num(p.szi), entryPx: num(p.entryPx), mark: num(p.positionValue) / Math.abs(num(p.szi)), unrealizedPnl: num(p.unrealizedPnl) }))
        .filter((p) => p.size !== 0),
      openOrders: orders
        .filter((o) => assets.has(o.coin))
        .map((o) => ({ oid: o.oid, ...(o.cloid && { cloid: o.cloid.toLowerCase() as Hex }), coin: o.coin, side: side(o.side), px: num(o.limitPx), remaining: num(o.sz) })),
    }
  }

  async fills(sinceMs: number): Promise<Fill[]> {
    const user = this.#user()
    const assets = await this.#loadAssets()
    const rows = await this.#pages((from) => this.#read(20, () => this.#info.userFillsByTime({ user, startTime: from }), { estRows: 20 }), Math.max(0, Math.floor(sinceMs)), (r) => String(r.tid))
    return rows
      .filter((r) => assets.has(r.coin))
      .map((r) => ({
        tid: r.tid,
        oid: r.oid,
        ...(r.cloid && { cloid: r.cloid.toLowerCase() as Hex }),
        at: r.time,
        coin: r.coin,
        side: side(r.side),
        size: num(r.sz),
        px: num(r.px),
        fee: num(r.fee),
        closedPnl: num(r.closedPnl),
        maker: !r.crossed,
        // Counterparties of a liquidation carry the field too.
        liquidation: r.liquidation !== undefined && (r.liquidation.liquidatedUser === undefined || r.liquidation.liquidatedUser.toLowerCase() === user),
        hash: r.hash,
      }))
  }

  async funding(sinceMs: number): Promise<FundingPayment[]> {
    const user = this.#user()
    const assets = await this.#loadAssets()
    const rows = await this.#pages((from) => this.#read(20, () => this.#info.userFunding({ user, startTime: from }), { estRows: 20 }), Math.max(0, Math.floor(sinceMs)), (r) => `${r.time} ${r.delta.coin}`)
    return rows.filter((r) => assets.has(r.delta.coin)).map((r) => ({ at: r.time, coin: r.delta.coin, usd: num(r.delta.usdc), rate: num(r.delta.fundingRate), size: num(r.delta.szi) }))
  }

  async transfers(sinceMs: number): Promise<Transfer[]> {
    const user = this.#user()
    const mode = await this.#accountMode(user)
    const rows = await this.#pages(
      (from) => this.#read(20, () => this.#info.userNonFundingLedgerUpdates({ user, startTime: from }), { estRows: 20 }),
      Math.max(0, Math.floor(sinceMs)),
      (r) => `${r.time} ${r.hash} ${JSON.stringify(r.delta)}`,
    )
    return rows.flatMap((r) => {
      const usd = ledgerEffect(r.delta, user, mode)
      if (usd === null) return []
      if (usd !== 'unknown') return [{ at: r.time, usd, kind: r.delta.type, hash: r.hash }]
      this.#warn(`ledger update "${r.delta.type}" at ${new Date(r.time).toISOString()} is not understood: equity may have moved without a recorded transfer (${JSON.stringify(r.delta)})`)
      return [{ at: r.time, usd: 0, kind: `unhandled:${r.delta.type}`, hash: r.hash }]
    })
  }

  /** What the exchange knows about one order, by client id. Not part of the Exchange contract; useful by hand. */
  async orderStatus(cloid: Hex): Promise<{ found: false } | { found: true; oid: number; status: string }> {
    const r = await this.#read(2, () => this.#info.orderStatus({ user: this.#user(), oid: cloid }))
    return r.status === 'order' ? { found: true, oid: r.order.order.oid, status: r.order.status } : { found: false }
  }

  // ── trading ──

  async place(orders: LimitOrder[]): Promise<PlaceResult[]> {
    const client = this.#client()
    const assets = await this.#loadAssets()
    const results: (PlaceResult | undefined)[] = orders.map(() => undefined)
    const send: { i: number; order: { a: number; b: boolean; p: string; s: string; r: boolean; t: { limit: { tif: 'Alo' | 'Gtc' } }; c: Hex } }[] = []
    orders.forEach((o, i) => {
      const asset = assets.get(o.coin)
      if (!asset) return void (results[i] = { status: 'rejected', error: `${o.coin} is not a perp on Hyperliquid ${this.network}` })
      if (!(o.px > 0) || !Number.isFinite(o.px)) return void (results[i] = { status: 'rejected', error: `invalid price ${o.px}` })
      const size = roundSize(o.size, asset.szDecimals)
      if (!(size > 0)) return void (results[i] = { status: 'rejected', error: `size ${o.size} is below one lot` })
      const px = roundPx(o.px, o.side, asset.szDecimals)
      if (!o.reduceOnly && px * size < MIN_NOTIONAL) return void (results[i] = { status: 'rejected', error: `order value $${(px * size).toFixed(2)} is below the minimum value of $${MIN_NOTIONAL}` })
      send.push({ i, order: { a: asset.id, b: o.side === 'buy', p: formatPrice(px, asset.szDecimals), s: formatSize(size, asset.szDecimals), r: o.reduceOnly, t: { limit: { tif: o.tif } }, c: o.cloid } })
    })
    if (send.length) {
      await this.#limiter.acquire(1)
      let raw: unknown
      try {
        raw = await client.order({ orders: send.map((s) => s.order), grouping: 'na' }, { expiresAfter: Date.now() + ORDER_EXPIRY_MS })
      } catch (e) {
        // The SDK throws if any order was refused, but the response still says what happened to each.
        // Every other error leaves the outcome unknown, so it is thrown on and never retried here.
        if (!(e instanceof ApiRequestError)) throw e
        raw = e.response
      }
      const r = raw as { status?: string; response?: string | { data?: { statuses?: unknown[] } } }
      const statuses = typeof r.response === 'object' ? r.response.data?.statuses : undefined
      send.forEach(({ i }, k) => {
        if (r.status === 'err') results[i] = { status: 'rejected', error: String(r.response) }
        // Pre-validation answers a whole batch with one error.
        else results[i] = parseStatus(statuses?.length === send.length ? statuses[k] : statuses?.length === 1 && hasError(statuses[0]) ? statuses[0] : undefined)
      })
    }
    return results as PlaceResult[]
  }

  async cancel(orders: { coin: string; cloid: Hex }[]): Promise<void> {
    if (!orders.length) return
    const client = this.#client()
    const cancels = await Promise.all(orders.map(async (o) => ({ asset: (await this.#asset(o.coin)).id, cloid: o.cloid })))
    try {
      // Cancelling twice is harmless, so unlike place() this may be retried.
      await this.#read(1, () => client.cancelByCloid({ cancels }))
    } catch (e) {
      if (!(e instanceof ApiRequestError)) throw e
      const r = e.response as { status?: string; response?: string | { data?: { statuses?: unknown[] } } }
      const statuses = typeof r.response === 'object' ? (r.response.data?.statuses ?? []) : [{ error: String(r.response) }]
      const bad = statuses.filter(hasError).map((s) => s.error).filter((m) => !/never placed, already canceled, or filled/i.test(m))
      if (bad.length) throw new Error(`cancel refused: ${bad.join('; ')}`)
    }
  }

  /** The largest builder fee `user` has approved for `builder`, in tenths of a basis point (60 = 0.06%). */
  async maxBuilderFee(user: Hex, builder: Hex): Promise<number> {
    return this.#read(20, () => this.#info.maxBuilderFee({ user, builder }))
  }

  async setLeverage(coin: string, leverage: number): Promise<void> {
    const client = this.#client()
    const { id } = await this.#asset(coin)
    await this.#read(1, () => client.updateLeverage({ asset: id, isCross: true, leverage }))
  }

  async close(): Promise<void> {
    this.#closed = true
  }

  // ── access check ──

  /** Whether the configured key may trade the configured account, until when, and in which mode. Sends nothing signed. */
  /** `signerOptional`: orders go through Pear, so the keeper's own key only serves as a fallback for risk exits. */
  async verifyAccess(o: { signerOptional?: boolean } = {}): Promise<AccessReport> {
    const problems: string[] = []
    const warnings: string[] = []
    const out: AccessReport = { ok: false, network: this.network, signer: this.signer, trading: this.address, problems, warnings }
    const account = this.#account
    if (!account) {
      problems.push('no key or account configured: set HL_AGENT_KEY and HL_ACCOUNT_ADDRESS')
      return out
    }
    const role = (user: Hex) => this.#read(60, () => this.#info.userRole({ user }))
    const accountRole = await role(account)
    if (accountRole.role === 'missing') problems.push(`account ${account} does not exist on ${this.network}: deposit USDC there first`)
    if (accountRole.role === 'agent') problems.push(`${account} is an API wallet of ${accountRole.data.user}, not an account: set HL_ACCOUNT_ADDRESS=${accountRole.data.user}`)

    if (!this.signer) (o.signerOptional ? warnings : problems).push(o.signerOptional ? 'HL_AGENT_KEY is not set: if Pear refuses a risk exit, the keeper cannot close the pair itself' : 'HL_AGENT_KEY is not set: the account can be read but not traded')
    else if (this.signer === account) {
      out.via = 'account key'
      warnings.push('the key is the account itself, so it can also withdraw: an approved API wallet is safer')
    } else {
      out.via = 'agent'
      const listed = (await this.#read(20, () => this.#info.extraAgents({ user: account }))).find((a) => a.address.toLowerCase() === this.signer)
      if (listed) {
        out.agentName = listed.name
        if (listed.validUntil !== null) out.expiresAt = listed.validUntil
        if (out.expiresAt !== undefined && out.expiresAt <= Date.now()) problems.push(`the API wallet's approval expired on ${new Date(out.expiresAt).toISOString()}: approve a new one`)
        else if (out.expiresAt !== undefined && out.expiresAt - Date.now() < 7 * DAY) warnings.push(`the API wallet's approval expires on ${new Date(out.expiresAt).toISOString()}`)
      } else {
        // An unnamed agent is not in the list, but its role still names its master.
        const r = await role(this.signer)
        if (r.role !== 'agent' || r.data.user.toLowerCase() !== account) problems.push(`the key's address ${this.signer} is not an approved API wallet of ${account} on ${this.network}`)
        else warnings.push('the exchange does not report when this API wallet expires')
      }
    }

    if (this.#vault) {
      const r = await role(this.#vault)
      if (r.role === 'subAccount') {
        if (r.data.master.toLowerCase() !== account) problems.push(`subaccount ${this.#vault} belongs to ${r.data.master}, not ${account}`)
      } else if (r.role === 'vault') {
        const v = await this.#read(20, () => this.#info.vaultDetails({ vaultAddress: this.#vault! }))
        if (v?.leader.toLowerCase() !== account) problems.push(`${account} does not lead vault ${this.#vault}`)
      } else problems.push(`HL_VAULT_ADDRESS ${this.#vault} is not a subaccount or vault on ${this.network}`)
    }

    try {
      const state = await this.account()
      out.mode = await this.#accountMode(this.#user())
      out.equity = state.equity
      if (state.equity <= 0) {
        const spot = await this.#read(2, () => this.#info.spotClearinghouseState({ user: this.#user() }))
        const usdc = num(spot.balances.find((b) => b.coin === 'USDC')?.total ?? '0')
        warnings.push(usdc > 0 ? `no USDC in the perp account; $${usdc.toFixed(2)} is in spot and must be transferred to perps to trade` : 'the account holds no USDC')
      }
    } catch (e) {
      problems.push((e as Error).message)
    }
    out.ok = problems.length === 0
    return out
  }
}

const hasError = (s: unknown): s is { error: string } => typeof s === 'object' && s !== null && typeof (s as { error?: unknown }).error === 'string'

function parseStatus(s: unknown): PlaceResult {
  if (hasError(s)) return { status: 'rejected', error: s.error }
  const o = s as { resting?: { oid: number }; filled?: { oid: number; totalSz: string; avgPx: string } } | undefined
  if (o?.resting) return { status: 'resting', oid: o.resting.oid }
  if (o?.filled) return { status: 'filled', oid: o.filled.oid, filled: num(o.filled.totalSz), avgPx: num(o.filled.avgPx) }
  throw new Error(`unexpected order response, outcome unknown: ${JSON.stringify(s)}`)
}
