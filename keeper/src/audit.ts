import { createHash } from 'node:crypto'
import { closeSync, existsSync, fsyncSync, ftruncateSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, unlinkSync, writeSync } from 'node:fs'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { dayKey } from './types.ts'
import type { AuditEvent, Fill, FundingPayment, HeldPair, Hex, Network, Position, Ranking, RiskVerdict, Transfer } from './types.ts'

// ── P&L arithmetic (pure) ─────────────────────────────────────────────────────

/**
 * On Hyperliquid a fill's closedPnl is the price gain alone, before fees; fees are reported beside it.
 * (The docs say otherwise; checked against real fills on both networks.) Fees are therefore subtracted once, here.
 */
export interface LegPnl {
  coin: string
  entrySize: number
  entryPx: number
  exitSize: number
  exitPx: number
  pricePnl: number
  funding: number
  fees: number
}
export interface PairPnl { long: LegPnl; short: LegPnl; pricePnl: number; funding: number; fees: number; net: number }

const total = <T>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0)

/** Realized P&L of one pair trade from its own fills and funding. */
export function pairPnl(o: { long: string; short: string; fills: Fill[]; funding: FundingPayment[] }): PairPnl {
  const leg = (coin: string, entry: 'buy' | 'sell'): LegPnl => {
    const fills = o.fills.filter((f) => f.coin === coin)
    const average = (xs: Fill[]) => {
      const size = total(xs, (f) => f.size)
      return { size, px: size > 0 ? total(xs, (f) => f.size * f.px) / size : 0 }
    }
    const entries = average(fills.filter((f) => f.side === entry))
    const exits = average(fills.filter((f) => f.side !== entry))
    return {
      coin,
      entrySize: entries.size,
      entryPx: entries.px,
      exitSize: exits.size,
      exitPx: exits.px,
      pricePnl: total(fills, (f) => f.closedPnl),
      funding: total(o.funding.filter((f) => f.coin === coin), (f) => f.usd),
      fees: total(fills, (f) => f.fee),
    }
  }
  const long = leg(o.long, 'buy')
  const short = leg(o.short, 'sell')
  const pricePnl = long.pricePnl + short.pricePnl
  const funding = long.funding + short.funding
  const fees = long.fees + short.fees
  return { long, short, pricePnl, funding, fees, net: pricePnl + funding - fees }
}

export interface DayInput {
  /** UTC day; fills, funding and transfers outside it are ignored. */
  day: string
  /** Equity and total unrealized P&L at the start and end of the day. */
  open: { equity: number; unrealized: number }
  close: { equity: number; unrealized: number }
  fills: Fill[]
  funding: FundingPayment[]
  transfers: Transfer[]
}
export interface DayPnl {
  day: string
  openEquity: number
  closeEquity: number
  transfers: number
  /** Realized price gains plus the change in unrealized ones. */
  pricePnl: number
  funding: number
  fees: number
  net: number
  /** Equity change that transfers, prices, funding and fees do not account for. Should be about zero. */
  unexplained: number
}

export function dayPnl(o: DayInput): DayPnl {
  const today = <T extends { at: number }>(xs: T[]) => xs.filter((x) => dayKey(x.at) === o.day)
  const transfers = total(today(o.transfers), (t) => t.usd)
  const pricePnl = total(today(o.fills), (f) => f.closedPnl) + o.close.unrealized - o.open.unrealized
  const funding = total(today(o.funding), (f) => f.usd)
  const fees = total(today(o.fills), (f) => f.fee)
  const net = pricePnl + funding - fees
  return { day: o.day, openEquity: o.open.equity, closeEquity: o.close.equity, transfers, pricePnl, funding, fees, net, unexplained: o.close.equity - o.open.equity - transfers - net }
}

// ── files ─────────────────────────────────────────────────────────────────────

const errno = (e: unknown) => (e as NodeJS.ErrnoException).code
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
const GENESIS = '0'.repeat(64)

function writeAll(path: string, flags: string, text: string) {
  const fd = openSync(path, flags, 0o600)
  try {
    const data = Buffer.from(text)
    for (let at = 0; at < data.length; ) at += writeSync(fd, data, at)
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}

/** Write, flush, then rename: a crash leaves either the old file or the new one, never half of one. */
export function saveJson(path: string, value: { version: number } | Ranking) {
  writeAll(`${path}.tmp`, 'w', `${JSON.stringify(value, null, 1)}\n`)
  renameSync(`${path}.tmp`, path)
}

export function loadJson<T extends { version: number }>(path: string, version: T['version']): T | undefined {
  if (!existsSync(path)) return undefined
  let value: T
  try {
    value = JSON.parse(readFileSync(path, 'utf8')) as T
  } catch (e) {
    throw new Error(`${path} is not readable JSON: ${(e as Error).message}`)
  }
  if (value.version !== version) throw new Error(`${path} has version ${String(value.version)}, this keeper needs ${version}`)
  return value
}

export const csvField = (v: unknown): string => {
  const s = v === undefined || v === null ? '' : String(v)
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) {
      if (c !== '"') field += c
      else if (text[i + 1] === '"') {
        field += '"'
        i++
      } else quoted = false
    } else if (c === '"') quoted = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n') {
      row.push(field.replace(/\r$/, ''))
      rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  return rows
}

/** An append-only table. A row cut short by a crash is dropped on opening, so it can be recorded again. */
class CsvFile {
  readonly rows: Record<string, string>[]
  constructor(private readonly path: string, private readonly columns: string[]) {
    let text = existsSync(path) ? readFileSync(path, 'utf8') : ''
    if (text && !text.endsWith('\n')) {
      const keep = text.slice(0, text.lastIndexOf('\n') + 1)
      const fd = openSync(path, 'r+')
      ftruncateSync(fd, Buffer.byteLength(keep))
      closeSync(fd)
      text = keep
    }
    const [header, ...rows] = parseCsv(text)
    if (!header) writeAll(path, 'a', `${columns.join(',')}\n`)
    else if (header.join() !== columns.join()) throw new Error(`${path} has other columns than this keeper writes: move it aside`)
    this.rows = rows.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i] ?? ''])))
  }
  append(rows: Record<string, unknown>[]) {
    if (rows.length) writeAll(this.path, 'a', rows.map((r) => `${this.columns.map((c) => csvField(r[c])).join(',')}\n`).join(''))
  }
}

// ── the hash-chained journal ──────────────────────────────────────────────────

const journalFiles = (dir: string) => (existsSync(join(dir, 'journal')) ? readdirSync(join(dir, 'journal')).filter((f) => /^\d{4}-\d\d-\d\d\.jsonl$/.test(f)).sort() : [])

/**
 * Check that no journal line was edited, removed, inserted or reordered. Lines cut off the end are
 * caught by journal/HEAD, which records the last line written. This detects changes; it cannot stop
 * someone who rewrites the whole chain, so copy HEAD elsewhere if that matters.
 */
export function verifyJournal(dir: string): { ok: boolean; lines: number; problems: string[] } {
  const problems: string[] = []
  let prev = GENESIS
  let seq = 0
  const headPath = join(dir, 'journal', 'HEAD')
  const head = existsSync(headPath) ? (JSON.parse(readFileSync(headPath, 'utf8')) as { seq: number; hash: string }) : undefined
  for (const file of journalFiles(dir)) {
    const lines = readFileSync(join(dir, 'journal', file), 'utf8').split('\n')
    if (lines.pop() !== '') problems.push(`${file}: the last line is incomplete`)
    lines.forEach((line, i) => {
      const at = `${file}:${i + 1}`
      let e: { seq?: number; prev?: string } = {}
      try {
        e = JSON.parse(line) as typeof e
      } catch {
        problems.push(`${at}: not valid JSON`)
      }
      if (e.prev !== prev) problems.push(`${at}: does not follow the line before it (that line, or this one, was changed or removed)`)
      if (e.seq !== seq + 1) problems.push(`${at}: sequence number ${String(e.seq)}, expected ${seq + 1}`)
      seq = e.seq ?? seq + 1
      prev = sha256(line)
      if (head && head.seq === seq && head.hash !== prev) problems.push(`${at}: does not match journal/HEAD`)
    })
  }
  if (head && head.seq > seq) problems.push(`the journal ends at line ${seq}, but ${head.seq} were written: lines are missing from the end`)
  if (!head && seq > 0) problems.push('journal/HEAD is missing')
  return { ok: problems.length === 0, lines: seq, problems }
}

// ── single instance ───────────────────────────────────────────────────────────

/** Kernel start time of a process, so a recycled pid is not mistaken for a running keeper. Linux only. */
function processStart(pid: number): string | undefined {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
    return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]
  } catch {
    return undefined
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return errno(e) === 'EPERM'
  }
}

/** Returns the release function. Throws if another live keeper holds the lock; a dead one's is taken over. */
export function acquireLock(path: string): () => void {
  const mine = JSON.stringify({ pid: process.pid, start: processStart(process.pid), host: hostname() })
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      writeAll(path, 'wx', mine)
      return () => {
        if (existsSync(path) && readFileSync(path, 'utf8') === mine) unlinkSync(path)
      }
    } catch (e) {
      if (errno(e) !== 'EEXIST') throw e
    }
    let held: string
    try {
      held = readFileSync(path, 'utf8')
    } catch (e) {
      if (errno(e) === 'ENOENT') continue
      throw e
    }
    let owner: { pid?: number; start?: string; host?: string } = {}
    try {
      owner = JSON.parse(held) as typeof owner
    } catch {
      // Cut short by a crash while it was being written.
    }
    if (owner.pid !== undefined) {
      if (owner.host !== hostname()) throw new Error(`${path} is held by pid ${owner.pid} on ${owner.host ?? 'another machine'}: delete it only if that keeper is gone`)
      if (isAlive(owner.pid) && (owner.start === undefined || owner.start === processStart(owner.pid))) throw new Error(`another keeper (pid ${owner.pid}) is already running on this account`)
    }
    // Move the dead lock aside in one step; if someone else already replaced it, put theirs back.
    const aside = `${path}.${process.pid}.stale`
    try {
      renameSync(path, aside)
    } catch (e) {
      if (errno(e) === 'ENOENT') continue
      throw e
    }
    if (readFileSync(aside, 'utf8') !== held) renameSync(aside, path)
    else unlinkSync(aside)
  }
  throw new Error(`could not take the lock ${path}`)
}

// ── the log ───────────────────────────────────────────────────────────────────

const TRADES = ['time', 'pair_id', 'plan_id', 'coin', 'side', 'size', 'px', 'notional', 'fee', 'closed_pnl', 'maker', 'liquidation', 'oid', 'cloid', 'tid', 'tx_hash']
const FUNDING = ['time', 'pair_id', 'coin', 'usd', 'rate', 'size']
const TRANSFERS = ['time', 'kind', 'usd', 'tx_hash']
const EQUITY = ['time', 'equity', 'index', 'daily_drawdown', 'intraday_drawdown', 'total_drawdown', 'margin_ratio', 'gross_leverage', 'positions']
const DAILY = ['day', 'open_equity', 'close_equity', 'net_transfers', 'price_pnl', 'funding', 'fees', 'net_pnl', 'return', 'index', 'total_drawdown', 'unexplained']
const PAIRS = [
  'pair_id', 'long', 'short', 'opened', 'closed', 'long_size', 'long_entry_px', 'long_exit_px', 'short_size', 'short_entry_px', 'short_exit_px',
  'price_pnl', 'funding', 'fees', 'net_pnl', 'equity_at_open', 'return', 'open_reason', 'close_reason',
]

export type RecordedFill = Fill & { pairId?: string; planId?: string }
export type RecordedFunding = FundingPayment & { pairId?: string }
export interface AuditTarget { dataDir: string; network: Network; kind: 'live' | 'paper'; account?: string }

export const auditDir = (t: AuditTarget) =>
  join(t.dataDir, `${t.network}-${t.kind}-${t.kind === 'paper' || !t.account ? 'paper' : t.account.replace(/^0x/, '').slice(0, 8).toLowerCase()}`)

const iso = (ms: number) => new Date(ms).toISOString()
const transferKey = (t: Transfer) => [t.at, t.hash, t.kind, t.usd].join('|')

/**
 * The on-disk record of one account. Opening it takes the single-instance lock.
 *
 * The record* methods write the journal events and then the table row, skip what the table already has,
 * and return what was new. Save the state that moves your read position forward only after recording.
 */
export class AuditLog {
  readonly dir: string
  /** Everything on file, oldest first, for P&L over any period. */
  readonly fills: RecordedFill[]
  readonly funding: RecordedFunding[]
  readonly transfers: Transfer[]
  readonly #release: () => void
  readonly #trades: CsvFile
  readonly #funding: CsvFile
  readonly #transfers: CsvFile
  readonly #equity: CsvFile
  readonly #daily: CsvFile
  readonly #pairs: CsvFile
  readonly #tids: Set<number>
  readonly #paid: Set<string>
  readonly #moved: Set<string>
  readonly #days: Set<string>
  readonly #closed: Set<string>
  /** Which plan sent each order, learned from the 'order' events. */
  readonly #orders = new Map<string, { pairId?: string; planId?: string }>()
  #seq = 0
  #prev = GENESIS
  #file = ''

  constructor(target: AuditTarget) {
    this.dir = auditDir(target)
    mkdirSync(join(this.dir, 'journal'), { recursive: true, mode: 0o700 })
    mkdirSync(join(this.dir, 'rankings'), { recursive: true, mode: 0o700 })
    this.#release = acquireLock(join(this.dir, 'keeper.lock'))
    try {
      this.#openJournal()
      const table = (name: string, columns: string[]) => new CsvFile(join(this.dir, name), columns)
      this.#trades = table('trades.csv', TRADES)
      this.#funding = table('funding.csv', FUNDING)
      this.#transfers = table('transfers.csv', TRANSFERS)
      this.#equity = table('equity.csv', EQUITY)
      this.#daily = table('pnl_daily.csv', DAILY)
      this.#pairs = table('pairs.csv', PAIRS)
    } catch (e) {
      this.#release()
      throw e
    }
    this.fills = this.#trades.rows.map((r) => ({
      tid: Number(r.tid), oid: Number(r.oid), ...(r.cloid && { cloid: r.cloid as Hex }), at: Date.parse(r.time!), coin: r.coin!, side: r.side as Fill['side'], size: Number(r.size), px: Number(r.px),
      fee: Number(r.fee), closedPnl: Number(r.closed_pnl), maker: r.maker === 'true', liquidation: r.liquidation === 'true', hash: r.tx_hash!, ...(r.pair_id && { pairId: r.pair_id }), ...(r.plan_id && { planId: r.plan_id }),
    }))
    this.funding = this.#funding.rows.map((r) => ({ at: Date.parse(r.time!), coin: r.coin!, usd: Number(r.usd), rate: Number(r.rate), size: Number(r.size), ...(r.pair_id && { pairId: r.pair_id }) }))
    this.transfers = this.#transfers.rows.map((r) => ({ at: Date.parse(r.time!), usd: Number(r.usd), kind: r.kind!, hash: r.tx_hash! }))
    this.#tids = new Set(this.fills.map((f) => f.tid))
    this.#paid = new Set(this.funding.map((f) => `${f.at} ${f.coin}`))
    this.#moved = new Set(this.transfers.map(transferKey))
    this.#days = new Set(this.#daily.rows.map((r) => r.day!))
    this.#closed = new Set(this.#pairs.rows.map((r) => r.pair_id!))
  }

  // ── journal ──

  #openJournal() {
    const files = journalFiles(this.dir)
    // The last file with a complete line gives the chain's end; the last week's orders tell whose late fills are.
    let torn: string | undefined
    for (const file of files.slice(-8)) {
      const path = join(this.dir, 'journal', file)
      let text = readFileSync(path, 'utf8')
      if (text && !text.endsWith('\n')) {
        const cut = text.lastIndexOf('\n') + 1
        const tail = text.slice(cut)
        let whole = false
        try {
          whole = typeof (JSON.parse(tail) as { seq?: unknown }).seq === 'number'
        } catch {
          // Cut short: it never became part of the chain.
        }
        if (whole) writeAll(path, 'a', '\n')
        else {
          torn = tail
          const fd = openSync(path, 'r+')
          ftruncateSync(fd, Buffer.byteLength(text.slice(0, cut)))
          fsyncSync(fd)
          closeSync(fd)
        }
        text = whole ? `${text}\n` : text.slice(0, cut)
      }
      this.#file = file
      for (const line of text.split('\n')) {
        if (!line) continue
        this.#prev = sha256(line)
        try {
          const e = JSON.parse(line) as AuditEvent & { seq: number }
          this.#seq = e.seq
          this.#learn(e)
        } catch {
          // Damaged in the middle: verifyJournal reports it. Continue the chain from the line as it stands.
          this.#seq++
        }
      }
    }
    const headPath = join(this.dir, 'journal', 'HEAD')
    const head = existsSync(headPath) ? (JSON.parse(readFileSync(headPath, 'utf8')) as { seq: number; hash: string }) : undefined
    const now = Date.now()
    // HEAD is about to move on, so leave a permanent mark if the file it described has changed.
    if (head && (head.seq > this.#seq || (head.seq === this.#seq && head.hash !== this.#prev))) {
      this.log({ at: now, kind: 'warn', reason: `the journal was altered while the keeper was stopped: line ${head.seq} was the last written, the file ends at line ${this.#seq}`, data: { head, seq: this.#seq, hash: this.#prev } })
    }
    if (torn !== undefined) this.log({ at: now, kind: 'warn', reason: 'the last journal line was cut short by a crash and has been removed', data: { fragment: torn } })
  }

  #learn(e: AuditEvent) {
    const cloid = e.data?.cloid
    if (e.kind === 'order' && typeof cloid === 'string') this.#orders.set(cloid, { pairId: e.pairId, planId: e.planId })
  }

  log(e: AuditEvent) {
    // Never go back to an earlier day's file: the chain runs through the files in name order.
    const day = `${dayKey(e.at)}.jsonl`
    if (day > this.#file) this.#file = day
    const line = JSON.stringify({ seq: this.#seq + 1, prev: this.#prev, time: iso(e.at), ...e })
    writeAll(join(this.dir, 'journal', this.#file), 'a', `${line}\n`)
    this.#seq++
    this.#prev = sha256(line)
    const head = join(this.dir, 'journal', 'HEAD')
    writeAll(`${head}.tmp`, 'w', JSON.stringify({ seq: this.#seq, hash: this.#prev }))
    renameSync(`${head}.tmp`, head)
    this.#learn(e)
  }

  // ── state ──

  loadState<T extends { version: number }>(version: T['version'], name = 'state.json'): T | undefined {
    return loadJson<T>(join(this.dir, name), version)
  }
  saveState(state: { version: number }, name = 'state.json') {
    saveJson(join(this.dir, name), state)
  }

  // ── tables ──

  /** Pair and plan come from the order that filled. `pairOf` covers fills without one, such as liquidations. */
  recordFills(fills: Fill[], pairOf?: (f: Fill) => string | undefined): RecordedFill[] {
    const fresh = unique(fills, (f) => f.tid, this.#tids).map((f): RecordedFill => {
      const from = f.cloid ? this.#orders.get(f.cloid) : undefined
      const pairId = from?.pairId ?? pairOf?.(f)
      return { ...f, ...(pairId && { pairId }), ...(from?.planId && { planId: from.planId }) }
    })
    for (const f of fresh) {
      this.#tids.add(f.tid)
      this.fills.push(f)
      const { pairId, planId, ...data } = f
      this.log({ at: f.at, kind: 'fill', reason: `${f.liquidation ? 'LIQUIDATED: ' : ''}${f.side} ${f.size} ${f.coin} at ${f.px}`, pairId, planId, data })
    }
    this.#trades.append(
      fresh.map((f) => ({
        time: iso(f.at), pair_id: f.pairId, plan_id: f.planId, coin: f.coin, side: f.side, size: f.size, px: f.px, notional: Number((f.size * f.px).toFixed(6)), fee: f.fee, closed_pnl: f.closedPnl,
        maker: f.maker, liquidation: f.liquidation, oid: f.oid, cloid: f.cloid, tid: f.tid, tx_hash: f.hash,
      })),
    )
    return fresh
  }

  recordFunding(payments: FundingPayment[], pairOf?: (p: FundingPayment) => string | undefined): RecordedFunding[] {
    const fresh = unique(payments, (p) => `${p.at} ${p.coin}`, this.#paid).map((p): RecordedFunding => {
      const pairId = pairOf?.(p)
      return { ...p, ...(pairId && { pairId }) }
    })
    for (const p of fresh) {
      this.#paid.add(`${p.at} ${p.coin}`)
      this.funding.push(p)
      const { pairId, ...data } = p
      this.log({ at: p.at, kind: 'funding', reason: `${p.coin} funding ${p.usd >= 0 ? 'received' : 'paid'} $${Math.abs(p.usd).toFixed(4)}`, pairId, data })
    }
    this.#funding.append(fresh.map((p) => ({ time: iso(p.at), pair_id: p.pairId, coin: p.coin, usd: p.usd, rate: p.rate, size: p.size })))
    return fresh
  }

  recordTransfers(transfers: Transfer[]): Transfer[] {
    const fresh = unique(transfers, transferKey, this.#moved)
    for (const t of fresh) {
      this.#moved.add(transferKey(t))
      this.transfers.push(t)
      this.log({ at: t.at, kind: 'transfer', reason: `${t.kind} ${t.usd >= 0 ? '+' : '-'}$${Math.abs(t.usd).toFixed(2)}`, data: { ...t } })
    }
    this.#transfers.append(fresh.map((t) => ({ time: iso(t.at), kind: t.kind, usd: t.usd, tx_hash: t.hash })))
    return fresh
  }

  recordEquity(o: { at: number; metrics: RiskVerdict['metrics']; positions: Position[] }) {
    const m = o.metrics
    this.#equity.append([{
      time: iso(o.at), equity: m.equity, index: m.index, daily_drawdown: m.dailyDrawdown, intraday_drawdown: m.intradayDrawdown, total_drawdown: m.totalDrawdown, margin_ratio: m.marginRatio, gross_leverage: m.grossLeverage,
      positions: o.positions.map((p) => `${p.coin}:${p.size}`).join(';'),
    }])
  }

  /**
   * Close the books on a UTC day. Fills, funding and transfers are taken from this log, so record them first.
   * Returns undefined if the day is already on file. `openIndex` and `closeIndex` are the flow-adjusted performance index.
   */
  recordDay(o: { day: string; at: number; open: DayInput['open']; close: DayInput['close']; openIndex: number; closeIndex: number; totalDrawdown: number }): DayPnl | undefined {
    if (this.#days.has(o.day)) return undefined
    const d = dayPnl({ day: o.day, open: o.open, close: o.close, fills: this.fills, funding: this.funding, transfers: this.transfers })
    const row = {
      day: o.day, open_equity: d.openEquity, close_equity: d.closeEquity, net_transfers: d.transfers, price_pnl: d.pricePnl, funding: d.funding, fees: d.fees, net_pnl: d.net,
      return: o.openIndex > 0 ? o.closeIndex / o.openIndex - 1 : 0, index: o.closeIndex, total_drawdown: o.totalDrawdown, unexplained: d.unexplained,
    }
    this.log({ at: o.at, kind: 'daily', reason: `${o.day}: net $${d.net.toFixed(2)} (price $${d.pricePnl.toFixed(2)}, funding $${d.funding.toFixed(2)}, fees $${d.fees.toFixed(2)}, unexplained $${d.unexplained.toFixed(2)})`, data: row })
    this.#daily.append([row])
    this.#days.add(o.day)
    return d
  }

  /** Book a finished pair trade, from the fills and funding recorded under its id. Undefined if already booked. */
  recordPairClose(o: { pair: HeldPair; closedAt: number; closeReason: string }): PairPnl | undefined {
    const { pair } = o
    if (this.#closed.has(pair.id)) return undefined
    const mine = <T extends { pairId?: string }>(xs: T[]) => xs.filter((x) => x.pairId === pair.id)
    const p = pairPnl({ long: pair.long, short: pair.short, fills: mine(this.fills), funding: mine(this.funding) })
    const row = {
      pair_id: pair.id, long: pair.long, short: pair.short, opened: iso(pair.openedAt), closed: iso(o.closedAt), long_size: p.long.entrySize, long_entry_px: p.long.entryPx, long_exit_px: p.long.exitPx,
      short_size: p.short.entrySize, short_entry_px: p.short.entryPx, short_exit_px: p.short.exitPx, price_pnl: p.pricePnl, funding: p.funding, fees: p.fees, net_pnl: p.net,
      equity_at_open: pair.equityAtOpen, return: pair.equityAtOpen > 0 ? p.net / pair.equityAtOpen : 0, open_reason: pair.reason, close_reason: o.closeReason,
    }
    this.log({ at: o.closedAt, kind: 'pair_close', reason: `closed long ${pair.long} / short ${pair.short}: net $${p.net.toFixed(2)}. ${o.closeReason}`, pairId: pair.id, data: row })
    this.#pairs.append([row])
    this.#closed.add(pair.id)
    return p
  }

  /** rankings/<day>.json; a second ranking on the same day gets its time appended instead of replacing the first. */
  saveRanking(r: Ranking): string {
    const day = join(this.dir, 'rankings', `${dayKey(r.at)}.json`)
    const path = existsSync(day) ? join(this.dir, 'rankings', `${iso(r.at).slice(0, 19).replaceAll(':', '')}.json`) : day
    saveJson(path, r)
    return path
  }

  close() {
    this.#release()
  }
}

function unique<T, K>(items: T[], key: (x: T) => K, known: Set<K>): T[] {
  const seen = new Set(known)
  return items.filter((x) => !seen.has(key(x)) && seen.add(key(x)))
}

