/**
 * Pear Protocol's gateway (https://docs.pear.garden/api-integration/overview), for sending the keeper's orders as
 * pair baskets. Only writes and Pear's own bookkeeping go through here: balances, positions, fills and funding are
 * still read from Hyperliquid, which holds the account Pear trades.
 *
 * Request and response shapes follow @pear-protocol/types 2.43 and @pear-protocol/core-sdk 2.30, read on 2026-12-31.
 * Nothing here has been run against the live gateway: there is no testnet.
 */
import type { Hex } from '../types.ts'

export const PEAR_GATEWAY = 'https://pro-gateway.pearprotocol.io'
export const PEAR_CLIENT_ID = 'hl-funding-keeper'

export type PearSide = 'BUY' | 'SELL'
export interface PearLeg { symbol: string; side: PearSide; mode: 'QUANTITY' | 'USD'; amount: string }

export interface ChaseSettings {
  deadlineSec: number
  onDeadline: 'CROSS' | 'CANCEL'
  repriceThresholdBps: number
  repriceCooldownSec: number
}

export type OpenBody = { type: 'CHASE_LIMIT'; legs: PearLeg[]; idempotencyKey: string } & ChaseSettings
export type AdjustBody = OpenBody
export type CloseBody = { type: 'MARKET' } | ({ type: 'CHASE_LIMIT' } & ChaseSettings)

export interface PearExecution {
  id: string
  intent: 'OPEN' | 'ADJUST' | 'CLOSE' | 'REVERSE'
  orderType: 'MARKET' | 'CHASE_LIMIT' | 'LIMIT'
  status: 'IDLE' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED' | 'FAILED'
  fulfillment?: 'NONE' | 'PENDING' | 'PARTIAL' | 'COMPLETE'
  position?: { id: string }
  stopCause?: string
  failure?: { message: string; code?: string }
  legs?: { instrumentId: string; side: PearSide; filledQuantity?: string; averageFillPrice?: string; error?: string; refusalReason?: string }[]
}

export interface PearPosition {
  positionId: string
  legs: { asset: string; side: 'LONG' | 'SHORT'; remaining: { quantity: string } }[]
  activeExecution?: { id: string; orderType: string; intent: string }
}

export interface PearTradeAccount {
  id: string
  connector: string
  kind: 'vault' | 'eoa'
  exchangeIdentifier: string
  metadata?: { agentWalletAddress?: string; isSubaccount?: boolean; mainAccountAddress?: string }
  deletedAt?: string
}

/** The gateway answered with an error. The request was handled and nothing more will come of it. */
export class PearError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string, readonly requestId?: string) {
    super(message)
  }
}

/** No answer to a write: it may or may not have been carried out. Look it up before sending anything else. */
export class PearUnknownOutcome extends Error {}

export interface PearOptions {
  apiKey: string
  /** The trade account to act for; ignored when `vaultAddress` is set. */
  tradeAccountId?: string
  /** Act as this Pear vault (header pear-vault-address). */
  vaultAddress?: Hex
  baseUrl?: string
  fetch?: typeof fetch
  /** Delay unit of the read retries, for tests. */
  retryMs?: number
  timeoutMs?: number
}

const SYMBOLS_TTL = 6 * 3_600_000
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class PearRouter {
  readonly vault?: Hex
  readonly #o: Required<Pick<PearOptions, 'baseUrl' | 'retryMs' | 'timeoutMs'>> & PearOptions
  readonly #fetch: typeof fetch
  #symbols?: { at: number; map: Map<string, string> }

  constructor(o: PearOptions) {
    if (!o.apiKey) throw new Error('a Pear API key is needed (PEAR_API_KEY)')
    if (!o.tradeAccountId && !o.vaultAddress) throw new Error('a Pear trade account (PEAR_TRADE_ACCOUNT_ID) or vault (PEAR_VAULT_ADDRESS) is needed')
    this.#o = { baseUrl: PEAR_GATEWAY, retryMs: 500, timeoutMs: 20_000, ...o }
    this.#fetch = o.fetch ?? fetch
    this.vault = o.vaultAddress
  }

  async #request<T>(method: 'GET' | 'POST' | 'PUT', path: string, o: { body?: unknown; query?: Record<string, string>; account?: boolean } = {}): Promise<T> {
    const url = new URL(path, this.#o.baseUrl)
    for (const [k, v] of Object.entries(o.query ?? {})) url.searchParams.set(k, v)
    const headers: Record<string, string> = { 'x-api-key': this.#o.apiKey, accept: 'application/json' }
    if (o.account !== false) {
      if (this.vault) headers['pear-vault-address'] = this.vault
      else headers['x-trade-account-id'] = this.#o.tradeAccountId!
    }
    if (o.body !== undefined) headers['content-type'] = 'application/json'
    // Only reads are retried. A write without an answer is reported as unknown, never sent twice from here.
    const write = method !== 'GET'
    for (let attempt = 0; ; attempt++) {
      let res: Response
      try {
        res = await this.#fetch(url, { method, headers, body: o.body === undefined ? undefined : JSON.stringify(o.body), signal: AbortSignal.timeout(this.#o.timeoutMs) })
      } catch (e) {
        if (write) throw new PearUnknownOutcome(`no answer from Pear to ${method} ${path}: ${(e as Error).message}`)
        if (attempt >= 3) throw new PearError(`Pear did not answer ${method} ${path}: ${(e as Error).message}`, 0)
        await sleep(this.#o.retryMs * 2 ** attempt)
        continue
      }
      if (res.ok) return (res.status === 204 ? undefined : await res.json()) as T
      const text = await res.text().catch(() => '')
      let body: { message?: string; errorCode?: string; requestId?: string } = {}
      try { body = JSON.parse(text) } catch { /* a 429 is plain text */ }
      // A 5xx on a write may have been carried out before it failed.
      if (write && res.status >= 500) throw new PearUnknownOutcome(`Pear answered ${res.status} to ${method} ${path}: ${body.message ?? text.slice(0, 200)}`)
      if (!write && (res.status === 429 || res.status >= 500) && attempt < 3) {
        await sleep(this.#o.retryMs * 2 ** attempt * (res.status === 429 ? 8 : 1))
        continue
      }
      throw new PearError(`Pear refused ${method} ${path} (${res.status}${body.errorCode ? ` ${body.errorCode}` : ''}): ${body.message ?? text.slice(0, 200)}`, res.status, body.errorCode, body.requestId ?? res.headers.get('x-request-id') ?? undefined)
    }
  }

  /** Pear's instrument id for a Hyperliquid coin. Legs are sent by id, not ticker. */
  async instrumentId(coin: string): Promise<string> {
    if (!this.#symbols || Date.now() - this.#symbols.at > SYMBOLS_TTL) {
      const r = await this.#request<{ data: Record<string, string> }>('GET', '/instruments/symbol-to-id-map', { query: { connector: 'hyperliquid', scope: 'all' }, account: false })
      this.#symbols = { at: Date.now(), map: new Map(Object.entries(r.data)) }
    }
    const id = this.#symbols.map.get(coin)
    if (id === undefined) throw new PearError(`${coin} is not a Pear instrument on Hyperliquid`, 0, 'INSTRUMENT_UNAVAILABLE')
    return id
  }

  async open(body: OpenBody): Promise<PearExecution> {
    return (await this.#request<{ execution: PearExecution }>('POST', '/trade/open', { body: { ...body, clientId: PEAR_CLIENT_ID } })).execution
  }

  async adjust(positionId: string, body: AdjustBody): Promise<PearExecution> {
    return (await this.#request<{ execution: PearExecution }>('POST', `/trade/${encodeURIComponent(positionId)}/adjust`, { body: { ...body, clientId: PEAR_CLIENT_ID } })).execution
  }

  /** Close takes no idempotency key: after an unknown outcome, check the position's active execution first. */
  async close(positionId: string, body: CloseBody): Promise<PearExecution> {
    return (await this.#request<{ execution: PearExecution }>('POST', `/trade/${encodeURIComponent(positionId)}/close`, { body: { ...body, clientId: PEAR_CLIENT_ID } })).execution
  }

  async execution(id: string): Promise<PearExecution> {
    return (await this.#request<{ execution: PearExecution }>('GET', `/executions/${encodeURIComponent(id)}`)).execution
  }

  /** Stop working an execution and keep what filled. */
  async cancelExecution(id: string): Promise<void> {
    await this.#request('POST', `/executions/${encodeURIComponent(id)}/cancel`)
  }

  async openPositions(): Promise<PearPosition[]> {
    const out: PearPosition[] = []
    let cursor: string | undefined
    // Pages until nextCursor is absent, as the SDK says, never until a page comes back short.
    for (let page = 0; page < 50; page++) {
      const r = await this.#request<{ positions: PearPosition[]; nextCursor?: string }>('GET', '/positions/open', { query: cursor ? { cursor } : {} })
      out.push(...r.positions)
      if (!r.nextCursor) return out
      cursor = r.nextCursor
    }
    throw new PearError('Pear listed more than 50 pages of open positions', 0)
  }

  async setLeverage(coin: string, leverage: number): Promise<void> {
    const symbol = await this.instrumentId(coin)
    const r = await this.#request<{ results?: ({ symbol: string; kind: 'applied' } | { symbol: string; kind: 'failed'; reason: string })[] }>('PUT', '/leverage', { body: { symbol, leverage, marginMode: 'cross' } })
    const failed = r?.results?.find((x) => x.kind === 'failed')
    if (failed && failed.kind === 'failed') throw new PearError(`Pear could not set ${coin} to ${leverage}x cross: ${failed.reason}`, 0)
  }

  /** The address Pear's builder fee is paid to, which the account must have approved on Hyperliquid. */
  async feeRecipient(): Promise<Hex | undefined> {
    const r = await this.#request<{ recipient?: string }>('GET', '/fee/recipient', { query: { connector: 'hyperliquid' }, account: false })
    return r.recipient?.toLowerCase() as Hex | undefined
  }

  async tradeAccounts(): Promise<PearTradeAccount[]> {
    return (await this.#request<{ accounts: PearTradeAccount[] }>('GET', '/trade-accounts', { account: false })).accounts
  }

  async apiKeyInfo(): Promise<{ scope: string; role: string }> {
    return this.#request('GET', '/auth/api-key/me', { account: false })
  }
}

/** Pear's fee in tenths of a basis point (0.06%). The account must approve at least this for Pear's builder address. */
export const PEAR_MIN_BUILDER_FEE = 60

/**
 * What can be checked before trading through Pear: the API key may trade, the trade account is the one the keeper
 * reads, and Pear's builder fee is approved. Pear exposes no health endpoint, so these are the checks there are.
 */
export async function checkPearAccess(o: {
  pear: PearRouter
  /** The Hyperliquid account the keeper reads: the subaccount, or the vault's trading wallet. */
  account?: Hex
  tradeAccountId?: string
  maxBuilderFee: (user: Hex, builder: Hex) => Promise<number>
}): Promise<{ problems: string[]; warnings: string[] }> {
  const problems: string[] = [], warnings: string[] = []
  const key = await o.pear.apiKeyInfo()
  if (key.scope !== 'read_write' && key.scope !== 'trade') problems.push(`the Pear API key has scope "${key.scope}": it cannot place orders. Mint one with scope read_write`)
  if (o.pear.vault) {
    if (key.role !== 'vault') warnings.push(`the Pear API key's role is "${key.role}", not "vault": check it belongs to the vault's owner or trader`)
    return { problems, warnings }
  }
  const accounts = await o.pear.tradeAccounts()
  const mine = accounts.find((a) => a.id === o.tradeAccountId)
  if (!mine) return { problems: [...problems, `Pear trade account ${o.tradeAccountId} was not found for this API key`], warnings }
  if (mine.deletedAt) problems.push(`Pear trade account ${mine.id} was deleted on ${mine.deletedAt}`)
  if (mine.connector !== 'hyperliquid') problems.push(`Pear trade account ${mine.id} is on ${mine.connector}, not Hyperliquid`)
  if (o.account && mine.exchangeIdentifier.toLowerCase() !== o.account.toLowerCase())
    problems.push(`Pear trade account ${mine.id} trades ${mine.exchangeIdentifier}, but the keeper reads ${o.account}: they must be the same account`)
  const builder = await o.pear.feeRecipient()
  const payer = (mine.metadata?.mainAccountAddress ?? mine.exchangeIdentifier).toLowerCase() as Hex
  if (!builder) warnings.push('Pear did not name its builder address, so the fee approval could not be checked')
  else {
    const approved = await o.maxBuilderFee(payer, builder)
    if (approved < PEAR_MIN_BUILDER_FEE) problems.push(`${payer} has approved ${approved / 10} bps for Pear's builder ${builder}; Pear needs at least ${PEAR_MIN_BUILDER_FEE / 10} bps. Approve it in the Pear app or with approveBuilderFee`)
  }
  return { problems, warnings }
}
