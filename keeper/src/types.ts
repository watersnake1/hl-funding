/**
 * The contract between the keeper's parts. exchange/ and exec/ talk to Hyperliquid and work orders;
 * risk/ decides what to hold and when to get out, as pure functions; cycle.ts joins them.
 *
 * Units: times are UTC ms. Rates and thresholds are fractions (0.08 = 8%), never percent.
 * Funding is paid HOURLY, so APY = mean hourly rate * 24 * 365. `size` is in coins, signed (+ long, - short).
 */
export type Network = 'mainnet' | 'testnet'
export type Side = 'buy' | 'sell'
export type Hex = `0x${string}`

export const HOUR = 3_600_000
export const DAY = 86_400_000
/** UTC day of a timestamp, e.g. 2026-12-21. */
export const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10)

// ── market data ───────────────────────────────────────────────────────────────

export interface AssetSnapshot {
  coin: string
  assetId: number
  szDecimals: number
  maxLeverage: number
  /** Cannot be cross-margined, so its loss cannot be offset by the other leg. */
  isolatedOnly: boolean
  delisted: boolean
  mark: number
  mid: number | null
  oracle: number
  /** Current predicted hourly funding rate. */
  fundingHourly: number
  /** Open interest in USD (coins * mark). */
  oiUsd: number
  dayVolumeUsd: number
  /** Hyperliquid refuses position-increasing orders at the cap. */
  atOiCap: boolean
}

export interface FundingPoint { t: number; rate: number }
export interface Candle { t: number; o: number; h: number; l: number; c: number; volumeUsd: number }
export interface BookLevel { px: number; sz: number }
export interface Book { bids: BookLevel[]; asks: BookLevel[] }

export interface MarketData {
  snapshots(): Promise<AssetSnapshot[]>
  /** Every hourly payment in (startMs, endMs], oldest first. The API returns at most 500 rows a call: page until done.
   *  `bulk` marks calls that must not delay the risk loop; by default long windows are bulk. */
  fundingHistory(coin: string, startMs: number, endMs: number, bulk?: boolean): Promise<FundingPoint[]>
  dailyCandles(coin: string, startMs: number, endMs: number): Promise<Candle[]>
  book(coin: string): Promise<Book>
}

// ── account ───────────────────────────────────────────────────────────────────

export interface Position {
  coin: string
  size: number
  entryPx: number
  mark: number
  unrealizedPnl: number
}

export interface OpenOrder { oid: number; cloid?: Hex; coin: string; side: Side; px: number; remaining: number }

export interface AccountState {
  at: number
  /** Total account value in USD including unrealized P&L, whatever account mode (standard, unified) the wallet is in. */
  equity: number
  maintenanceMargin: number
  positions: Position[]
  openOrders: OpenOrder[]
}

/** The only order the system can express is a limit order. There is deliberately no market order type. */
export interface LimitOrder {
  coin: string
  side: Side
  size: number
  px: number
  reduceOnly: boolean
  /** post-only (rest at the touch) or good-til-cancelled (may cross the spread up to px). */
  tif: 'Alo' | 'Gtc'
  cloid: Hex
}

export type PlaceResult =
  | { status: 'resting'; oid: number }
  | { status: 'filled'; oid: number; filled: number; avgPx: number }
  | { status: 'rejected'; error: string }

export interface Fill {
  /** Unique trade id, for de-duplication. */
  tid: number
  oid: number
  cloid?: Hex
  at: number
  coin: string
  side: Side
  size: number
  px: number
  /** Positive = paid, negative = maker rebate. */
  fee: number
  closedPnl: number
  maker: boolean
  liquidation: boolean
  hash: string
}

/** One funding payment. `usd` is positive when received. */
export interface FundingPayment { at: number; coin: string; usd: number; rate: number; size: number }
/** A deposit (+) or withdrawal/transfer out (-). Moves equity without being profit or loss. */
export interface Transfer { at: number; usd: number; kind: string; hash: string }

export interface Exchange extends MarketData {
  readonly kind: 'live' | 'paper'
  readonly network: Network
  account(): Promise<AccountState>
  /** One result per order, in order. Throws only when the request itself fails; its outcome is then unknown. */
  place(orders: LimitOrder[]): Promise<PlaceResult[]>
  /** Cancel by client id. An order already filled or cancelled is not an error. */
  cancel(orders: { coin: string; cloid: Hex }[]): Promise<void>
  /** Cross margin at this leverage, before the first order in a coin. */
  setLeverage(coin: string, leverage: number): Promise<void>
  fills(sinceMs: number): Promise<Fill[]>
  funding(sinceMs: number): Promise<FundingPayment[]>
  transfers(sinceMs: number): Promise<Transfer[]>
  close(): Promise<void>
}

// ── ranking and portfolio decisions (risk/) ───────────────────────────────────

export interface PairCandidate {
  long: string
  short: string
  /** Funding of short minus long, annualized on one leg's notional: 30-day mean, 7-day mean, last 24 h. */
  apy30d: number
  apy7d: number
  apy24h: number
  /** What the engine expects to earn: a deliberately conservative blend of the three. */
  expectedApy: number
  /** Correlation of date-aligned daily returns. Positive = the legs hedge each other. */
  correlation: number
  /** Daily std dev of (long return - short return). */
  spreadVol: number
  score: number
}

export interface Ranking {
  at: number
  /** Best first. Only pairs that pass every entry filter. */
  pairs: PairCandidate[]
  /** Why each dropped coin was dropped, for the audit log. */
  excluded: { coin: string; reason: string }[]
  universe: number
  /** OI and volume when the ranking was made, so later cycles can see OI collapse. */
  oiUsd: Record<string, number>
}

/** The pair the keeper holds or is entering. */
export interface HeldPair {
  id: string
  long: string
  short: string
  openedAt: number
  /** Unrealized P&L of both legs at the last mark, and when the account last stood at its day high. */
  pnl: number
  pnlAtDayHigh: number
  /** Signed target sizes, updated on resize. */
  sizes: Record<string, number>
  /** OI of each leg at entry. */
  entryOiUsd: Record<string, number>
  equityAtOpen: number
  reason: string
  /** Pear's id for this basket, when it was opened through Pear. */
  pearPositionId?: string
}

export interface PairTarget { long: string; short: string; legNotionalUsd: number }

/** What one cycle wants done. Anything not mentioned is held. */
export interface CycleDecision {
  close: { id: string; reason: string }[]
  resize: { id: string; target: PairTarget; reason: string }[]
  open: { target: PairTarget; candidate: PairCandidate; reason: string }[]
  /** Why nothing more was done. */
  note: string
}

// ── risk state and verdicts (risk/) ───────────────────────────────────────────

/** Persisted. Performance is tracked as a flow-adjusted index (like a fund's unit price), so deposits and withdrawals are not P&L. */
export interface RiskState {
  units: number
  /** equity / units */
  index: number
  /** Highest index ever, the base of total drawdown. */
  highWater: number
  day: string
  dayOpen: number
  dayHigh: number
  /** cash: no new pair until the next UTC day. halted: no new pair until a person runs `resume`. */
  mode: 'active' | 'cash' | 'halted'
  modeReason?: string
  modeSince?: number
}

export interface Breach { rule: string; value: number; limit: number; detail: string }

export interface RiskVerdict {
  /**
   * none  carry on, apart from the pairs named in `close`
   * cash  close everything now and stay out until the next UTC day
   * halt  close everything now and stay out until a person resumes
   */
  action: 'none' | 'cash' | 'halt'
  /** Single pairs to close now. Their coins are barred for a while. */
  close: { id: string; reason: string }[]
  breaches: Breach[]
  metrics: { equity: number; index: number; dailyDrawdown: number; intradayDrawdown: number; totalDrawdown: number; marginRatio: number; grossLeverage: number }
}

// ── configuration ─────────────────────────────────────────────────────────────

export interface StrategyConfig {
  lookbackDays: number
  /** Entry floor for every funding measure. */
  minApy: number
  /** A held pair is closed when its expected APY falls below this. Lower than minApy, because leaving costs money too. */
  exitApy: number
  /** Pairs held at once, each with an equal share of the size limits. No coin is in two pairs. */
  maxPairs: number
  /** Coins of any pair closed by a risk limit are not traded again for this long. */
  cooldownHours: number
  minHistoryDays: number
  minCorrelation: number
  maxSpreadVol: number
  /** Days a new pair is assumed to be held when its extra funding is weighed against switching costs. */
  rotationHorizonDays: number
  /** Extra funding must be at least this multiple of the switching cost. */
  rotationCostMultiple: number
  /** Resize a held pair only when a leg is off target by more than this fraction. */
  resizeBand: number
}

export interface RiskConfig {
  dailyDrawdown: number
  intradayDrawdown: number
  totalDrawdown: number
  /** Halve new positions once total drawdown passes this. */
  deriskDrawdown: number
  /** Both legs' notional over equity. */
  maxGrossLeverage: number
  /** Size so a move of this many daily standard deviations of the spread, in independent pairs, costs no more than dailyDrawdown. */
  volStressSigmas: number
  /** Leverage setting sent to the exchange (margin headroom, not position size). */
  exchangeLeverage: number
  /** Close out when maintenance margin / equity passes this. */
  maxMarginRatio: number
  minOiUsd: number
  minDayVolumeUsd: number
  /** Leg notional as a fraction of the coin's open interest / 24 h volume. */
  maxShareOfOi: number
  maxShareOfVolume: number
  /** Leave a pair when a leg's OI has fallen by this fraction since entry. */
  oiCollapse: number
  /** Widest bid/ask spread accepted at entry, as a fraction of mid. */
  maxBookSpread: number
  /** Share of equity never put to work, for a vault's redemptions. 0 outside a vault. */
  vaultReserve: number
}

export interface ExecutionConfig {
  /** Reprice an unfilled limit order after this long (user's rule: 30 minutes). */
  repriceMs: number
  /** The same for risk exits, which are priced through the spread from the start. */
  riskRepriceMs: number
  /** Prices posted as maker before crossing the spread. Once the other leg has filled, only one, so no leg waits long unhedged. */
  passiveAttempts: number
  /** Give up on an ENTRY after this many prices. Exits never give up. */
  maxEntryAttempts: number
  /** How far past the touch a crossing limit may go: normal reprices, and risk exits. */
  crossSlippage: number
  riskSlippage: number
  makerFee: number
  takerFee: number
  /** Where orders go: signed here and sent to Hyperliquid, or sent as baskets through Pear Protocol. */
  venue: 'direct' | 'pear'
  /** Pear's fee on each open and close, on top of Hyperliquid's (0.06% retail). */
  pearFee: number
  /** A Pear chase order rests post-only, follows the touch, and crosses after this many seconds. */
  pearDeadlineSec: number
  /** The same for risk exits in a vault, which cannot send market orders. Elsewhere risk exits are market orders. */
  pearRiskDeadlineSec: number
  pearRepriceBps: number
  pearRepriceCooldownSec: number
  /** Executions tried before an entry is given up and cut back to a matched pair. */
  pearMaxExecutions: number
}

export interface KeeperConfig {
  network: Network
  strategy: StrategyConfig
  risk: RiskConfig
  execution: ExecutionConfig
  /** Decide every this many hours, this many minutes past the hour, so the hour's funding payment is in. */
  cycleHours: number
  cycleMinute: number
  tickMs: number
}

// ── execution (exec/) ─────────────────────────────────────────────────────────

/**
 * Work the account from where it is to `targets` with limit orders. Persisted before any order is sent.
 * Progress is always read from the exchange's positions, never assumed, so a restart resumes safely.
 */
export interface ExecutionPlan {
  id: string
  pairId: string
  reason: string
  urgency: 'normal' | 'risk'
  createdAt: number
  /** Signed size to end at for each coin; 0 closes it. Coins not listed are left alone. */
  targets: Record<string, number>
  /** Reductions finish before anything is opened, so gross exposure never doubles during a rotation. */
  phase: 'reduce' | 'increase' | 'unwind'
  working: Record<string, { cloid: Hex; side: Side; px: number; size: number; placedAt: number; attempt: number }>
  attempts: Record<string, number>
  /** Present when the plan is worked through Pear (exec/pearExecutor.ts) instead of order by order. */
  pear?: PearWork
}

export interface PearWork {
  /** Executions started, so each gets its own idempotency key. */
  executions: number
  /** The execution being followed. */
  executionId?: string
  /** A request sent without an answer: it may have been carried out. */
  pending?: { kind: 'open' | 'adjust' | 'close'; key?: string; at: number; body: unknown; positionId?: string }
  positionId?: string
  /** Refusals in a row, and when the next try is allowed. */
  refusals: number
  retryAt: number
  /** The entry was given up and the targets cut back to what filled. */
  unwound?: boolean
}

export type PlanOutcome =
  | 'working'
  /** Every target reached (to within the exchange's minimum order). */
  | 'done'
  /** Entry gave up; whatever filled was cut back to an equal, hedged pair. `plan.targets` holds the final sizes. */
  | 'partial'
  /** Entry gave up with nothing usable; the account is flat in these coins. */
  | 'abandoned'

// ── audit log ─────────────────────────────────────────────────────────────────

export interface AuditEvent {
  at: number
  kind: 'start' | 'stop' | 'ranking' | 'decision' | 'risk' | 'plan' | 'order' | 'cancel' | 'fill' | 'funding' | 'transfer' | 'pair_open' | 'pair_close' | 'daily' | 'mode' | 'warn' | 'error'
  reason: string
  pairId?: string
  planId?: string
  data?: Record<string, unknown>
}
