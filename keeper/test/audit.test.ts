import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, readdirSync, readFileSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { AuditLog, csvField, dayPnl, pairPnl, parseCsv, verifyJournal } from '../src/audit.ts'
import type { Fill, FundingPayment, HeldPair, Hex } from '../src/types.ts'

const DAY1 = Date.UTC(2026, 11, 20, 12)
const DAY2 = DAY1 + 86_400_000
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`)
const target = () => ({ dataDir: mkdtempSync(join(tmpdir(), 'keeper-audit-')), network: 'testnet' as const, kind: 'live' as const, account: `0x${'AbCdEf12'.repeat(5)}` })
const fill = (o: Partial<Fill>): Fill => ({ tid: 1, oid: 1, at: DAY1, coin: 'A', side: 'buy', size: 1, px: 100, fee: 0.1, closedPnl: 0, maker: true, liquidation: false, hash: '0xabc', ...o })
const say = (log: AuditLog, at: number, reason: string) => log.log({ at, kind: 'decision', reason })
const journal = (log: AuditLog, day = '2026-12-20') => join(log.dir, 'journal', `${day}.jsonl`)

test('the journal chain runs across days and restarts', () => {
  const t = target()
  let log = new AuditLog(t)
  assert.match(log.dir, /testnet-live-abcdef12$/)
  say(log, DAY1, 'one')
  say(log, DAY1, 'two')
  log.close()
  log = new AuditLog(t)
  say(log, DAY2, 'three')
  say(log, DAY1, 'a late event from the day before')
  assert.deepEqual(verifyJournal(log.dir), { ok: true, lines: 4, problems: [] })
  assert.equal(readFileSync(journal(log, '2026-12-21'), 'utf8').split('\n').length, 3)
  log.close()
})

test('edits, deletions and cuts are detected', () => {
  const t = target()
  const log = new AuditLog(t)
  for (const w of ['one', 'two', 'three', 'four']) say(log, DAY1, w)
  log.close()
  const path = journal(log)
  const original = readFileSync(path, 'utf8')
  const lines = original.trimEnd().split('\n')
  const check = (text: string) => {
    writeFileSync(path, text)
    return verifyJournal(log.dir).ok
  }
  assert.equal(check(original), true)
  assert.equal(check(original.replace('two', 'TWO')), false, 'edited')
  assert.equal(check(original.replace('four', 'FOUR')), false, 'last line edited')
  assert.equal(check(`${[lines[0], ...lines.slice(2)].join('\n')}\n`), false, 'removed')
  assert.equal(check(`${lines.slice(0, 3).join('\n')}\n`), false, 'last line removed')
  assert.equal(check(`${[lines[1], lines[0], ...lines.slice(2)].join('\n')}\n`), false, 'reordered')

  // A restart after a cut must not cover it up.
  check(`${lines.slice(0, 3).join('\n')}\n`)
  const again = new AuditLog(t)
  assert.match(readFileSync(path, 'utf8') + readdirSync(join(again.dir, 'journal')).map((f) => readFileSync(join(again.dir, 'journal', f), 'utf8')).join(''), /altered while the keeper was stopped/)
  again.close()
})

test('a line cut short by a crash is removed and noted, and the chain holds', () => {
  const t = target()
  let log = new AuditLog(t)
  say(log, DAY1, 'one')
  say(log, DAY1, 'two')
  log.close()
  appendFileSync(journal(log), '{"seq":3,"prev":"12')
  assert.equal(verifyJournal(log.dir).ok, false)
  log = new AuditLog(t)
  say(log, DAY2, 'three')
  const v = verifyJournal(log.dir)
  assert.deepEqual([v.ok, v.lines], [true, 4])
  log.close()

  // Only the newline is missing: the line is whole and stays.
  const last = join(log.dir, 'journal', readdirSync(join(log.dir, 'journal')).filter((f) => f.endsWith('.jsonl')).sort().at(-1)!)
  truncateSync(last, readFileSync(last).length - 1)
  log = new AuditLog(t)
  say(log, DAY2 + 86_400_000, 'five')
  assert.deepEqual(verifyJournal(log.dir), { ok: true, lines: 5, problems: [] })
  log.close()
})

test('fills are recorded once, tied to their pair by order id, across restarts and torn rows', () => {
  const t = target()
  const cloid = `0x${'1'.repeat(32)}` as Hex
  let log = new AuditLog(t)
  log.log({ at: DAY1, kind: 'order', reason: 'buy', pairId: 'p1', planId: 'plan1', data: { cloid } })
  log.close()
  log = new AuditLog(t)
  const [a] = log.recordFills([fill({ tid: 1, cloid }), fill({ tid: 1, cloid })])
  assert.deepEqual([a!.pairId, a!.planId], ['p1', 'plan1'])
  assert.equal(log.recordFills([fill({ tid: 1, cloid }), fill({ tid: 2, liquidation: true })], () => 'p1').length, 1)
  assert.equal(log.recordFunding([{ at: DAY1, coin: 'A', usd: 1, rate: 0.1, size: -1 }, { at: DAY1, coin: 'B', usd: 2, rate: 0.1, size: -1 }], () => 'p1').length, 2)
  log.close()

  const path = join(log.dir, 'trades.csv')
  truncateSync(path, readFileSync(path).length - 5)
  log = new AuditLog(t)
  assert.equal(log.fills.length, 1)
  assert.equal(log.recordFills([fill({ tid: 1 }), fill({ tid: 2 })]).length, 1, 'the torn row is recorded again')
  assert.equal(log.recordFunding([{ at: DAY1, coin: 'A', usd: 1, rate: 0.1, size: -1 }]).length, 0)
  const rows = parseCsv(readFileSync(path, 'utf8'))
  assert.equal(rows.length, 3)
  assert.equal(rows.filter((r) => r[0] === 'time').length, 1)
  assert.deepEqual(log.fills[0], { ...fill({ tid: 1, cloid }), pairId: 'p1', planId: 'plan1' })
  log.close()
})

test('CSV quoting round-trips', () => {
  const values = ['plain', 'a,b', 'say "hi"', 'two\nlines', '']
  assert.deepEqual(parseCsv(`${values.map(csvField).join(',')}\n`), [values])
  assert.equal(csvField('say "hi"'), '"say ""hi"""')
})

const fills = [
  fill({ tid: 1, coin: 'A', side: 'buy', size: 2, px: 100, fee: 0.1 }),
  fill({ tid: 2, coin: 'A', side: 'buy', size: 2, px: 110, fee: 0.1 }),
  fill({ tid: 3, coin: 'B', side: 'sell', size: 40, px: 10, fee: 0.2 }),
  fill({ tid: 4, coin: 'A', side: 'sell', size: 4, px: 120, fee: 0.3, closedPnl: 60, at: DAY2 }),
  fill({ tid: 5, coin: 'B', side: 'buy', size: 40, px: 11, fee: 0.3, closedPnl: -40, at: DAY2 }),
]
const funding: FundingPayment[] = [{ at: DAY1, coin: 'A', usd: -1, rate: 1, size: 4 }, { at: DAY2, coin: 'B', usd: 3, rate: 1, size: -40 }]

test('pair P&L: average prices, and fees taken off once', () => {
  const p = pairPnl({ long: 'A', short: 'B', fills, funding })
  assert.deepEqual([p.long.entryPx, p.long.exitPx, p.short.entryPx, p.short.exitPx], [105, 120, 10, 11])
  near(p.pricePnl, 20)
  near(p.funding, 2)
  near(p.fees, 1)
  near(p.net, 21)
})

test('day P&L reconciles to the equity change, and shows what it cannot explain', () => {
  const day1 = { day: '2026-12-20', open: { equity: 1000, unrealized: 0 }, close: { equity: 1000 - 0.4 - 1 + 15 + 500, unrealized: 15 }, fills, funding, transfers: [{ at: DAY1, usd: 500, kind: 'deposit', hash: '0x1' }, { at: DAY2, usd: 9, kind: 'deposit', hash: '0x2' }] }
  const a = dayPnl(day1)
  near(a.pricePnl, 15)
  near(a.transfers, 500)
  near(a.net, 13.6)
  near(a.unexplained, 0)
  near(dayPnl({ ...day1, close: { ...day1.close, equity: day1.close.equity - 7 } }).unexplained, -7)
  // Day two realizes what day one had unrealized.
  const b = dayPnl({ ...day1, day: '2026-12-21', open: day1.close, close: { equity: day1.close.equity + 9 + (20 - 15) + 3 - 0.6, unrealized: 0 } })
  near(b.pricePnl, 5)
  near(b.unexplained, 0)
})

test('days and pairs are booked once, and state survives', () => {
  const t = target()
  let log = new AuditLog(t)
  log.recordFills(fills, () => 'p1')
  log.recordFunding(funding, () => 'p1')
  const pair: HeldPair = { id: 'p1', long: 'A', short: 'B', openedAt: DAY1, sizes: { A: 4, B: -40 }, entryOiUsd: {}, pnl: 0, pnlAtDayHigh: 0, equityAtOpen: 1000, reason: 'best, by "far"' }
  const day = { day: '2026-12-20', at: DAY2, open: { equity: 1000, unrealized: 0 }, close: { equity: 998.6, unrealized: 0 }, openIndex: 1, closeIndex: 0.9986, totalDrawdown: 0.0014 }
  near(log.recordPairClose({ pair, closedAt: DAY2, closeReason: 'rotation' })!.net, 21)
  near(log.recordDay(day)!.unexplained, 0)
  log.saveState({ version: 1, note: 'x' } as { version: number })
  assert.throws(() => new AuditLog(t), /already running/)
  log.close()
  log = new AuditLog(t)
  assert.equal(log.recordPairClose({ pair, closedAt: DAY2, closeReason: 'again' }), undefined)
  assert.equal(log.recordDay(day), undefined)
  assert.deepEqual(log.loadState(1), { version: 1, note: 'x' })
  assert.throws(() => log.loadState(2), /version 1/)
  const row = parseCsv(readFileSync(join(log.dir, 'pairs.csv'), 'utf8'))[1]!
  assert.equal(row[17], 'best, by "far"')
  const first = log.saveRanking({ at: DAY1, pairs: [], excluded: [], universe: 0, oiUsd: {} })
  assert.notEqual(log.saveRanking({ at: DAY1 + 5000, pairs: [], excluded: [], universe: 0, oiUsd: {} }), first)
  assert.ok(verifyJournal(log.dir).ok)
  log.close()
})

test('a lock left by a dead keeper, or cut short, is taken over', () => {
  const t = target()
  new AuditLog(t).close()
  const lock = join(t.dataDir, 'testnet-live-abcdef12', 'keeper.lock')
  const dead = spawnSync('true').pid
  for (const text of [JSON.stringify({ pid: dead, host: (JSON.parse(readLock(t, lock)) as { host: string }).host }), '{"pi', JSON.stringify({ ...JSON.parse(readLock(t, lock)), start: '1' })]) {
    writeFileSync(lock, text)
    const log = new AuditLog(t)
    log.close()
  }
})

function readLock(t: ReturnType<typeof target>, path: string) {
  const log = new AuditLog(t)
  const text = readFileSync(path, 'utf8')
  log.close()
  return text
}
