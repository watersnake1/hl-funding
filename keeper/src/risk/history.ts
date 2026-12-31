import { dayKey, HOUR } from '../types.ts'
import type { Candle, FundingPoint, MarketData } from '../types.ts'

/**
 * Remembers what has been downloaded, so an hourly refresh asks only for the newest funding payments, and for
 * candles once a UTC day. The first refresh costs minutes of rate limit; the ones after it, seconds a coin.
 */
export class CachedHistory implements MarketData {
  private readonly funding = new Map<string, { from: number; rows: FundingPoint[] }>()
  private readonly candles = new Map<string, { day: string; from: number; rows: Candle[] }>()

  constructor(private readonly source: MarketData) {}

  snapshots() { return this.source.snapshots() }
  book(coin: string) { return this.source.book(coin) }

  async fundingHistory(coin: string, startMs: number, endMs: number): Promise<FundingPoint[]> {
    const known = this.funding.get(coin)
    const usable = known && known.from <= startMs && known.rows.length ? known : undefined
    const last = usable?.rows.at(-1)!.t ?? startMs
    // Nothing new can have been paid since the last hour boundary.
    const fresh = usable && Math.floor(endMs / HOUR) * HOUR <= last ? [] : await this.source.fundingHistory(coin, last, endMs, true)
    const rows = [...(usable?.rows ?? []), ...fresh].filter((p) => p.t > startMs)
    this.funding.set(coin, { from: startMs, rows })
    return rows.filter((p) => p.t <= endMs)
  }

  async dailyCandles(coin: string, startMs: number, endMs: number): Promise<Candle[]> {
    const known = this.candles.get(coin)
    if (known && known.day === dayKey(endMs) && known.from <= startMs) return known.rows
    const rows = await this.source.dailyCandles(coin, startMs, endMs)
    this.candles.set(coin, { day: dayKey(endMs), from: startMs, rows })
    return rows
  }
}
