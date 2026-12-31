/** A stand-in for Pear's gateway that carries out baskets on a paper account a set time after they are sent. */
import { PearError, PearUnknownOutcome, type PearExecution, type PearLeg, type PearPosition } from '../src/exchange/pear.ts'
import type { Exchange, Hex } from '../src/types.ts'

const MIN = 60_000

export class FakePear {
  vault?: Hex
  calls: { kind: string; body?: unknown; positionId?: string }[] = []
  runs = new Map<string, { e: PearExecution; legs: { coin: string; qty: number }[]; at: number; positionId: string }>()
  byKey = new Map<string, string>()
  positions = new Map<string, string[]>()
  /** Legs filled when an execution finishes: all, or only the first. */
  fill: 'all' | 'first' = 'all'
  delay = 5 * MIN
  next?: 'lost request' | 'lost answer' | PearError
  closeRefusal?: PearError
  n = 0
  constructor(private readonly env: { now: () => number; paper: () => Exchange; price: (coin: string) => number; ids?: Record<string, string> }) {}

  async instrumentId(coin: string) { return this.env.ids?.[coin] ?? `#${coin}` }
  private coinOf(id: string) { return Object.entries(this.env.ids ?? {}).find(([, v]) => v === id)?.[0] ?? id.replace(/^#/, '') }
  async setLeverage() {}

  private start(kind: PearExecution['intent'], orderType: PearExecution['orderType'], legs: { coin: string; qty: number }[], key: string | undefined, positionId: string | undefined, body: unknown): PearExecution {
    const fail = this.next
    this.next = undefined
    if (fail === 'lost request') throw new PearUnknownOutcome('timeout')
    if (fail instanceof PearError) throw fail
    const known = key && this.byKey.get(key)
    if (known) return structuredClone(this.runs.get(known)!.e)
    this.calls.push({ kind, body, positionId })
    const id = `e${++this.n}`
    const pid = positionId ?? `p${this.n}`
    this.runs.set(id, { e: { id, intent: kind, orderType, status: 'ACTIVE' }, legs, at: this.env.now() + (orderType === 'MARKET' ? 0 : this.delay), positionId: pid })
    if (key) this.byKey.set(key, id)
    if (fail === 'lost answer') throw new PearUnknownOutcome('timeout')
    return structuredClone(this.runs.get(id)!.e)
  }
  private legs(legs: PearLeg[]) { return legs.map((l) => ({ coin: this.coinOf(l.symbol), qty: (l.side === 'BUY' ? 1 : -1) * Number(l.amount) })) }

  async open(body: { legs: PearLeg[]; idempotencyKey: string }) { return this.start('OPEN', 'CHASE_LIMIT', this.legs(body.legs), body.idempotencyKey, undefined, body) }
  async adjust(positionId: string, body: { legs: PearLeg[]; idempotencyKey: string }) { return this.start('ADJUST', 'CHASE_LIMIT', this.legs(body.legs), body.idempotencyKey, positionId, body) }
  async close(positionId: string, body: { type: 'MARKET' | 'CHASE_LIMIT' }) {
    if (this.closeRefusal) throw this.closeRefusal
    const acct = await this.env.paper().account()
    const legs = (this.positions.get(positionId) ?? []).map((coin) => ({ coin, qty: -(acct.positions.find((p) => p.coin === coin)?.size ?? 0) })).filter((l) => l.qty !== 0)
    return this.start('CLOSE', body.type, legs, undefined, positionId, body)
  }

  async execution(id: string): Promise<PearExecution> {
    const r = this.runs.get(id)!
    if (r.e.status === 'ACTIVE' && this.env.now() >= r.at) {
      const legs = this.fill === 'first' && r.e.intent !== 'CLOSE' ? r.legs.slice(0, 1) : r.legs
      for (const l of legs) {
        const p = this.env.price(l.coin)
        await this.env.paper().place([{ coin: l.coin, side: l.qty > 0 ? 'buy' : 'sell', size: Math.abs(l.qty), px: l.qty > 0 ? p * 1.01 : p * 0.99, reduceOnly: false, tif: 'Gtc', cloid: `0x${String(++this.n).padStart(32, '0')}` as Hex }])
      }
      const coins = new Set([...(this.positions.get(r.positionId) ?? []), ...legs.map((l) => l.coin)])
      this.positions.set(r.positionId, [...coins])
      r.e = { ...r.e, status: 'COMPLETED', fulfillment: legs.length === r.legs.length ? 'COMPLETE' : 'PARTIAL', position: { id: r.positionId } }
    }
    return structuredClone(r.e)
  }
  async cancelExecution(id: string) { const r = this.runs.get(id)!; r.e = { ...r.e, status: 'CANCELLED', stopCause: 'USER_CANCEL' } }
  async openPositions(): Promise<PearPosition[]> {
    const acct = await this.env.paper().account()
    return [...this.positions].map(([positionId, coins]) => {
      const active = [...this.runs.values()].find((r) => r.positionId === positionId && r.e.status === 'ACTIVE')
      return {
        positionId, legs: coins.map((asset) => { const q = acct.positions.find((p) => p.coin === asset)?.size ?? 0; return { asset, side: q >= 0 ? 'LONG' as const : 'SHORT' as const, remaining: { quantity: q >= 0 ? `+${q}` : `${q}` } } }),
        ...(active && { activeExecution: { id: active.e.id, orderType: active.e.orderType, intent: active.e.intent } }),
      }
    })
  }
}

