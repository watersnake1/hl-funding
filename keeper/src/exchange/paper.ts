import { HOUR } from '../types.ts'
import type { AccountState, AssetSnapshot, Book, Candle, Exchange, Fill, FundingPayment, FundingPoint, Hex, LimitOrder, MarketData, Network, PlaceResult, Position, Side, Transfer } from '../types.ts'
import { MIN_NOTIONAL, roundPx, roundSize } from './hyperliquid.ts'

export interface PaperOrder { oid: number; cloid: Hex; coin: string; side: Side; px: number; remaining: number; reduceOnly: boolean; at: number; matchedAt?: number }

/** Plain JSON: save it after each tick and pass it back to resume. */
export interface PaperBook {
  version: 1
  /** USDC, with realized P&L, fees and funding booked. Equity adds unrealized P&L. */
  cash: number
  positions: Record<string, { size: number; entryPx: number }>
  orders: PaperOrder[]
  fills: Fill[]
  funding: FundingPayment[]
  transfers: Transfer[]
  leverage: Record<string, number>
  /** Per coin: the last funding payment settled, and the size after each trade since, so each payment uses the size held at its time. */
  accrual: Record<string, { paidTo: number; sizes: { at: number; size: number }[] }>
  /** Client ids ever used; the exchange never reuses one either. */
  cloids: Hex[]
  nextId: number
  liquidatedAt?: number
}

export const newPaperBook = (cashUsd: number): PaperBook => ({
  version: 1, cash: cashUsd, positions: {}, orders: [], fills: [], funding: [], transfers: [], leverage: {}, accrual: {}, cloids: [], nextId: 1,
})

export interface PaperOptions {
  market: MarketData
  book: PaperBook
  network?: Network
  now?: () => number
  makerFee?: number
  takerFee?: number
  /** Called whenever the book has changed, to persist it. */
  onChange?: (book: PaperBook) => void
}

const EPS = 1e-9
const clean = (x: number) => (Math.abs(x) < EPS ? 0 : Number(x.toFixed(10)))
const DEFAULT_LEVERAGE = 20
const REFILL_MS = 30_000

/**
 * A simulated account trading against real quotes. Deliberately pessimistic: a resting order fills only
 * once the opposite side of the book reaches its price, and for no more than the size shown there.
 */
export class PaperExchange implements Exchange {
  readonly kind = 'paper' as const
  readonly network: Network
  readonly ledger: PaperBook
  readonly #m: MarketData
  readonly #now: () => number
  readonly #maker: number
  readonly #taker: number
  readonly #onChange?: (book: PaperBook) => void
  #lock: Promise<unknown> = Promise.resolve()

  constructor(o: PaperOptions) {
    this.#m = o.market
    this.ledger = o.book
    this.network = o.network ?? 'mainnet'
    this.#now = o.now ?? Date.now
    this.#maker = o.makerFee ?? 0.00015
    this.#taker = o.takerFee ?? 0.00045
    this.#onChange = o.onChange
  }

  snapshots(): Promise<AssetSnapshot[]> { return this.#m.snapshots() }
  fundingHistory(coin: string, startMs: number, endMs: number, bulk?: boolean): Promise<FundingPoint[]> { return this.#m.fundingHistory(coin, startMs, endMs, bulk) }
  dailyCandles(coin: string, startMs: number, endMs: number): Promise<Candle[]> { return this.#m.dailyCandles(coin, startMs, endMs) }
  book(coin: string): Promise<Book> { return this.#m.book(coin) }

  /** Calls may overlap, but the book is changed by one at a time: otherwise a funding payment could be booked twice. */
  #exclusive<T>(f: () => Promise<T>): Promise<T> {
    const run = this.#lock.then(async () => {
      try {
        return await f()
      } finally {
        this.#onChange?.(this.ledger)
      }
    })
    this.#lock = run.catch(() => {})
    return run
  }

  // ── simulation ──

  /** Bring the book up to now: funding first (on the old sizes), then resting fills, then the margin check. */
  async #settle(): Promise<Map<string, AssetSnapshot>> {
    const assets = new Map((await this.#m.snapshots()).map((a) => [a.coin, a]))
    await this.#settleFunding(assets)
    const books = new Map<string, Book>()
    await Promise.all([...new Set(this.ledger.orders.map((o) => o.coin))].map(async (c) => books.set(c, await this.#m.book(c))))
    for (const o of this.ledger.orders) {
      // Reads come in bursts: the same displayed size must not fill the order again and again.
      if (o.matchedAt !== undefined && this.#now() - o.matchedAt < REFILL_MS) continue
      if (this.#match(o, books.get(o.coin)!, this.#maker, true).filled > 0) o.matchedAt = this.#now()
    }
    this.ledger.orders = this.ledger.orders.filter((o) => o.remaining > EPS)
    this.#checkMargin(assets)
    return assets
  }

  async #settleFunding(assets: Map<string, AssetSnapshot>) {
    const now = this.#now()
    await Promise.all(
      Object.entries(this.ledger.accrual).map(async ([coin, a]) => {
        const held = this.ledger.positions[coin]?.size ?? 0
        // Payments land on the hour; without an hour boundary since the last one there is nothing to ask for.
        if (Math.floor(now / HOUR) > Math.floor(a.paidTo / HOUR)) {
          for (const p of await this.#m.fundingHistory(coin, a.paidTo, now)) {
            if (p.t <= a.paidTo || p.t > now) continue
            const size = a.sizes.findLast((s) => s.at <= p.t)?.size ?? 0
            if (size !== 0) {
              // The exchange uses the oracle price at the payment; only the current one is known here.
              const usd = clean(-size * (assets.get(coin)?.oracle ?? 0) * p.rate)
              this.ledger.cash += usd
              this.ledger.funding.push({ at: p.t, coin, usd, rate: p.rate, size })
            }
            a.paidTo = p.t
          }
          const current = a.sizes.findLastIndex((s) => s.at <= a.paidTo)
          if (current > 0) a.sizes.splice(0, current)
        }
        // A payment can be published a little after its hour, so a closed coin is watched for two more hours.
        if (held === 0 && now - (a.sizes.at(-1)?.at ?? 0) > 2 * HOUR) delete this.ledger.accrual[coin]
      }),
    )
  }

  /** Fill what the book offers inside the order's limit. Resting orders get their own price, taking orders the book's. */
  #match(o: PaperOrder, book: Book, feeRate: number, maker: boolean): { filled: number; value: number } {
    let filled = 0
    let value = 0
    for (const level of o.side === 'buy' ? book.asks : book.bids) {
      if (o.reduceOnly) o.remaining = Math.min(o.remaining, this.#reducible(o))
      if (o.remaining <= EPS || (o.side === 'buy' ? level.px > o.px : level.px < o.px)) break
      const size = clean(Math.min(o.remaining, level.sz))
      if (size <= 0) continue
      const px = maker ? o.px : level.px
      this.#fill(o, size, px, feeRate, maker)
      o.remaining = clean(o.remaining - size)
      filled += size
      value += size * px
    }
    return { filled: clean(filled), value }
  }

  #reducible(o: { coin: string; side: Side }): number {
    const size = this.ledger.positions[o.coin]?.size ?? 0
    return (o.side === 'buy' ? size < 0 : size > 0) ? Math.abs(size) : 0
  }

  #fill(o: { oid: number; cloid?: Hex; coin: string; side: Side }, size: number, px: number, feeRate: number, maker: boolean, liquidation = false) {
    const b = this.ledger
    const at = this.#now()
    const cur = b.positions[o.coin] ?? { size: 0, entryPx: 0 }
    const signed = o.side === 'buy' ? size : -size
    const next = clean(cur.size + signed)
    const closing = Math.sign(cur.size) === -Math.sign(signed) ? Math.min(size, Math.abs(cur.size)) : 0
    const closedPnl = clean(closing * (px - cur.entryPx) * Math.sign(cur.size))
    const fee = clean(size * px * feeRate)
    b.cash += closedPnl - fee
    if (next === 0) delete b.positions[o.coin]
    else {
      const flipped = Math.sign(next) !== Math.sign(cur.size)
      const entryPx = flipped ? px : closing ? cur.entryPx : (cur.size * cur.entryPx + signed * px) / next
      b.positions[o.coin] = { size: next, entryPx }
    }
    const a = (b.accrual[o.coin] ??= { paidTo: at, sizes: [] })
    a.sizes.push({ at, size: next })
    const tid = b.nextId++
    b.fills.push({ tid, oid: o.oid, ...(o.cloid && { cloid: o.cloid }), at, coin: o.coin, side: o.side, size, px, fee, closedPnl, maker, liquidation, hash: `paper-${tid}` })
  }

  #positions(assets: Map<string, AssetSnapshot>): Position[] {
    return Object.entries(this.ledger.positions).map(([coin, p]) => {
      const mark = assets.get(coin)?.mark ?? p.entryPx
      return { coin, size: p.size, entryPx: p.entryPx, mark, unrealizedPnl: p.size * (mark - p.entryPx) }
    })
  }

  #margin(assets: Map<string, AssetSnapshot>) {
    const positions = this.#positions(assets)
    const equity = this.ledger.cash + positions.reduce((s, p) => s + p.unrealizedPnl, 0)
    const maintenance = positions.reduce((s, p) => s + (Math.abs(p.size) * p.mark) / (2 * (assets.get(p.coin)?.maxLeverage ?? 3)), 0)
    const initial = positions.reduce((s, p) => s + (Math.abs(p.size) * p.mark) / this.#leverage(p.coin, assets), 0)
    return { positions, equity, maintenance, initial }
  }

  #leverage(coin: string, assets: Map<string, AssetSnapshot>) {
    return Math.min(this.ledger.leverage[coin] ?? DEFAULT_LEVERAGE, assets.get(coin)?.maxLeverage ?? 1)
  }

  /** Below maintenance margin everything is closed at the mark. Below two thirds of it the liquidator keeps what is left, as on the exchange. */
  #checkMargin(assets: Map<string, AssetSnapshot>) {
    const { positions, equity, maintenance } = this.#margin(assets)
    if (!positions.length || equity >= maintenance) return
    this.ledger.liquidatedAt = this.#now()
    this.ledger.orders = []
    for (const p of positions) this.#fill({ oid: this.ledger.nextId++, coin: p.coin, side: p.size > 0 ? 'sell' : 'buy' }, Math.abs(p.size), p.mark, this.#taker, false, true)
    if (equity < (maintenance * 2) / 3) {
      this.ledger.fills.at(-1)!.fee += this.ledger.cash
      this.ledger.cash = 0
    }
  }

  // ── the Exchange contract ──

  account(): Promise<AccountState> {
    return this.#exclusive(async () => {
      const { positions, equity, maintenance } = this.#margin(await this.#settle())
      const openOrders = this.ledger.orders.map((o) => ({ oid: o.oid, cloid: o.cloid, coin: o.coin, side: o.side, px: o.px, remaining: o.remaining }))
      return { at: this.#now(), equity, maintenanceMargin: maintenance, positions, openOrders }
    })
  }

  place(orders: LimitOrder[]): Promise<PlaceResult[]> {
    return this.#exclusive(async () => {
      const assets = await this.#settle()
      const out: PlaceResult[] = []
      for (const o of orders) out.push(await this.#place(o, assets))
      return out
    })
  }

  async #place(o: LimitOrder, assets: Map<string, AssetSnapshot>): Promise<PlaceResult> {
    const reject = (error: string): PlaceResult => ({ status: 'rejected', error })
    const a = assets.get(o.coin)
    if (!a || a.delisted) return reject(`${o.coin} is not tradable`)
    if (!(o.px > 0) || !Number.isFinite(o.px)) return reject(`invalid price ${o.px}`)
    if (this.ledger.cloids.includes(o.cloid)) return reject(`duplicate client order id ${o.cloid}`)
    const px = roundPx(o.px, o.side, a.szDecimals)
    let size = roundSize(o.size, a.szDecimals)
    if (!(size > 0)) return reject(`size ${o.size} is below one lot`)
    const reducible = this.#reducible(o)
    if (o.reduceOnly && reducible === 0) return reject('Reduce only order would increase position.')
    const closesAll = o.reduceOnly && size >= reducible - EPS
    if (o.reduceOnly) size = Math.min(size, reducible)
    if (px * size < MIN_NOTIONAL && !closesAll) return reject('Order must have minimum value of $10.')
    const added = Math.max(0, size - reducible)
    if (added > 0) {
      if (a.atOiCap) return reject('Order would increase open interest while open interest is capped')
      const { equity, initial } = this.#margin(assets)
      const resting = this.ledger.orders.filter((r) => !r.reduceOnly).reduce((s, r) => s + (r.remaining * r.px) / this.#leverage(r.coin, assets), 0)
      if (initial + resting + (added * px) / this.#leverage(o.coin, assets) > equity) return reject('Insufficient margin to place order.')
    }
    const book = await this.#m.book(o.coin)
    const bid = book.bids[0]?.px
    const ask = book.asks[0]?.px
    if (o.tif === 'Alo' && (o.side === 'buy' ? ask !== undefined && px >= ask : bid !== undefined && px <= bid)) {
      return reject(`Post only order would have immediately matched, bbo was ${bid}@${ask}.`)
    }
    const order: PaperOrder = { oid: this.ledger.nextId++, cloid: o.cloid, coin: o.coin, side: o.side, px, remaining: size, reduceOnly: o.reduceOnly, at: this.#now() }
    this.ledger.cloids.push(o.cloid)
    const { filled, value } = this.#match(order, book, this.#taker, false)
    if (order.remaining > EPS) {
      if (filled > 0) order.matchedAt = order.at
      this.ledger.orders.push(order)
      return { status: 'resting', oid: order.oid }
    }
    return { status: 'filled', oid: order.oid, filled, avgPx: value / filled }
  }

  cancel(orders: { coin: string; cloid: Hex }[]): Promise<void> {
    return this.#exclusive(async () => {
      await this.#settle()
      const ids = new Set(orders.map((o) => o.cloid))
      this.ledger.orders = this.ledger.orders.filter((o) => !ids.has(o.cloid))
    })
  }

  setLeverage(coin: string, leverage: number): Promise<void> {
    return this.#exclusive(async () => {
      const a = (await this.#m.snapshots()).find((x) => x.coin === coin)
      if (!a) throw new Error(`${coin} is not a perp`)
      if (!Number.isInteger(leverage) || leverage < 1 || leverage > a.maxLeverage) throw new Error(`Invalid leverage ${leverage} for ${coin} (maximum ${a.maxLeverage})`)
      if (a.isolatedOnly) throw new Error(`${coin} cannot be cross-margined`)
      this.ledger.leverage[coin] = leverage
    })
  }

  fills(sinceMs: number): Promise<Fill[]> {
    return this.#exclusive(async () => {
      await this.#settle()
      return this.ledger.fills.filter((f) => f.at >= sinceMs).map((f) => ({ ...f }))
    })
  }

  funding(sinceMs: number): Promise<FundingPayment[]> {
    return this.#exclusive(async () => {
      await this.#settle()
      return this.ledger.funding.filter((f) => f.at >= sinceMs).sort((a, b) => a.at - b.at).map((f) => ({ ...f }))
    })
  }

  transfers(sinceMs: number): Promise<Transfer[]> {
    return this.#exclusive(async () => this.ledger.transfers.filter((t) => t.at >= sinceMs).map((t) => ({ ...t })))
  }

  /** Simulate a deposit (+) or withdrawal (-). */
  transfer(usd: number): Promise<void> {
    return this.#exclusive(async () => {
      await this.#settle()
      this.ledger.cash += usd
      this.ledger.transfers.push({ at: this.#now(), usd, kind: usd >= 0 ? 'deposit' : 'withdraw', hash: `paper-${this.ledger.nextId++}` })
    })
  }

  orderStatus(cloid: Hex): Promise<{ found: false } | { found: true; oid: number; status: string }> {
    return this.#exclusive(async () => {
      const open = this.ledger.orders.find((o) => o.cloid === cloid)
      if (open) return { found: true as const, oid: open.oid, status: 'open' }
      const fill = this.ledger.fills.find((f) => f.cloid === cloid)
      if (fill) return { found: true as const, oid: fill.oid, status: 'filled' }
      return { found: false as const }
    })
  }

  async close(): Promise<void> {}
}
