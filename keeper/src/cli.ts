/**
 *   npm run keeper -- status                      check the key, account, limits and state
 *   npm run keeper -- rank                        refresh and print the best pairs (no key needed)
 *   npm run keeper -- run --paper [--capital N]   trade a simulated account at live prices (no key needed)
 *   npm run keeper -- run --plan                  one cycle on the real account, sending nothing
 *   npm run keeper -- run                         trade
 *   npm run keeper -- flatten [--now]             close every pair, then exit. --now crosses the spread at once
 *   npm run keeper -- resume                      lift a halt
 *   npm run keeper -- verify                      check the journal's hash chain
 *
 * Testnet unless --network mainnet or HL_NETWORK=mainnet. Anything that can send orders on mainnet also needs
 * --confirm-mainnet. --paper works with every command; --once makes one pass instead of running forever.
 */
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { auditDir, AuditLog, loadJson, verifyJournal } from './audit.ts'
import { loadConfig } from './config.ts'
import { emptyState, Keeper, STATE_VERSION, type KeeperState } from './cycle.ts'
import { loadEnvFile, loadSettings } from './env.ts'
import { HyperliquidExchange } from './exchange/hyperliquid.ts'
import { newPaperBook, PaperExchange, type PaperBook } from './exchange/paper.ts'
import { resume, totalDrawdown } from './risk/engine.ts'
import { refreshRanking } from './risk/signals.ts'
import { dayKey, type AuditEvent, type Exchange } from './types.ts'

const COMMANDS = ['status', 'rank', 'run', 'flatten', 'resume', 'verify'] as const
const USAGE = `usage: npm run keeper -- <${COMMANDS.join(' | ')}> [--network testnet|mainnet] [--paper] [--capital USD] [--plan] [--once] [--now] [--confirm-mainnet]`
const pct = (x: number) => `${(x * 100).toFixed(1)}%`
const stamp = () => new Date().toISOString().slice(0, 19).replace('T', ' ')
const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((r) => {
  const t = setTimeout(r, ms)
  signal.addEventListener('abort', () => { clearTimeout(t); r() }, { once: true })
})

async function main() {
  const { values: o, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      network: { type: 'string' }, paper: { type: 'boolean' }, plan: { type: 'boolean' }, once: { type: 'boolean' },
      capital: { type: 'string' }, now: { type: 'boolean' }, 'confirm-mainnet': { type: 'boolean' }, help: { type: 'boolean' },
    },
  })
  const command = positionals[0]
  if (o.help || !command || !(COMMANDS as readonly string[]).includes(command) || positionals.length > 1) {
    console.log(USAGE)
    process.exitCode = o.help ? 0 : 1
    return
  }
  for (const w of loadEnvFile()) console.warn(`warning: ${w}`)
  const settings = loadSettings({ network: o.network })
  const { network, dataDir } = settings
  const config = loadConfig(network)
  const paper = o.paper === true
  if (paper && o.plan) throw new Error('--paper and --plan do not go together: paper mode never touches a real account')
  const sends = !paper && !o.plan && (command === 'run' || command === 'flatten')
  if (sends && network === 'mainnet' && !o['confirm-mainnet']) throw new Error('this would trade real money on mainnet: add --confirm-mainnet, or use --paper or --plan')
  if (sends && !settings.agentKey) throw new Error('HL_AGENT_KEY is not set (see keeper/.env.example). Use --paper to run without a key')

  const live = new HyperliquidExchange({
    network, accountAddress: settings.accountAddress, vaultAddress: settings.vaultAddress,
    // In paper mode the key is not even loaded into the client.
    ...(!paper && settings.agentKey && { agentKey: settings.agentKey }),
    onWarn: (m) => console.warn(`${stamp()} warning: ${m}`),
  })
  const target = { dataDir, network, kind: paper ? 'paper' as const : 'live' as const, account: live.address }

  try {
    if (command === 'rank') {
      const r = await refreshRanking({ market: live, strategy: config.strategy, risk: config.risk, now: Date.now(), onProgress: (n, of, coin) => process.stderr.write(`\r${n}/${of} ${coin.padEnd(12)}`) })
      process.stderr.write('\r')
      console.log(`${network}: ${r.universe} coins pass the liquidity rules, ${r.pairs.length} pairs qualify`)
      console.table(r.pairs.slice(0, 15).map((p) => ({ long: p.long, short: p.short, 'expected APY': pct(p.expectedApy), '30d': pct(p.apy30d), '7d': pct(p.apy7d), '24h': pct(p.apy24h), correlation: p.correlation.toFixed(2), 'spread vol/day': pct(p.spreadVol), score: p.score.toFixed(1) })))
      return
    }
    if (!paper && !live.address) throw new Error('set HL_ACCOUNT_ADDRESS (and HL_AGENT_KEY to trade) in keeper/.env, or use --paper')

    if (command === 'verify') {
      const dir = auditDir(target)
      const v = verifyJournal(dir)
      console.log(`${dir}: ${v.lines} journal lines, ${v.ok ? 'chain intact' : `${v.problems.length} problems`}`)
      for (const p of v.problems) console.log(`  ${p}`)
      if (!v.ok) process.exitCode = 1
      return
    }

    if (command === 'status') {
      if (!paper) {
        const a = await live.verifyAccess()
        console.log(`${network} · trading ${a.trading} · signing with ${a.signer ?? 'no key'}${a.via ? ` (${a.via})` : ''}${a.mode ? ` · ${a.mode} account` : ''}${a.equity !== undefined ? ` · equity $${a.equity.toFixed(2)}` : ''}${a.expiresAt ? ` · key valid until ${dayKey(a.expiresAt)}` : ''}`)
        for (const p of a.problems) console.log(`  problem: ${p}`)
        for (const w of a.warnings) console.log(`  warning: ${w}`)
        if (!a.ok) process.exitCode = 1
      }
      const { risk } = config
      console.log(`limits: intraday ${pct(risk.intradayDrawdown)}, daily ${pct(risk.dailyDrawdown)}, total ${pct(risk.totalDrawdown)}, ${risk.maxGrossLeverage}x gross over up to ${config.strategy.maxPairs} pairs, open interest from $${risk.minOiUsd.toLocaleString('en-US')}`)
      const s = loadJson<KeeperState>(join(auditDir(target), 'state.json'), STATE_VERSION)
      if (!s?.risk) return void console.log('the keeper has not run on this account yet')
      console.log(`${s.slots.length ? `holding ${s.slots.map((x) => `long ${x.pair.long} / short ${x.pair.short}`).join(', ')}` : 'in cash'} · ${s.risk.mode}${s.risk.modeReason ? `: ${s.risk.modeReason}` : ''} · ${pct(totalDrawdown(s.risk))} below the all-time high · last mark $${s.mark.equity.toFixed(2)}`)
      return
    }

    // ── commands that take the lock ──
    if (!paper && command !== 'resume') {
      const a = await live.verifyAccess()
      for (const w of a.warnings) console.warn(`warning: ${w}`)
      if (!a.ok) throw new Error(`cannot trade this account: ${a.problems.join('; ')}`)
    }
    // A plan run keeps its own records, so it cannot mark today's real cycle as done.
    const audit = new AuditLog(o.plan ? { ...target, dataDir: join(dataDir, 'plan') } : target)
    try {
      const now = Date.now()
      const saved = o.plan ? loadJson<KeeperState>(join(auditDir(target), 'state.json'), STATE_VERSION) : audit.loadState<KeeperState>(STATE_VERSION)
      const state = saved ?? emptyState(now)
      if (o.plan) Object.assign(state, { cycle: null, cursor: now, startedAt: now })

      if (command === 'resume') {
        if (state.risk?.mode !== 'halted') return void console.log('not halted: nothing to resume')
        state.risk = resume(state.risk, now)
        audit.log({ at: now, kind: 'mode', reason: 'halted -> active: resumed by a person. Drawdowns now count from here.' })
        audit.saveState(state)
        return void console.log('resumed. Drawdowns now count from the current equity. Start the keeper again to trade.')
      }

      let ex: Exchange = live
      if (paper) {
        const capital = Number(o.capital ?? 10_000)
        if (!(capital >= 100)) throw new Error('--capital must be at least 100')
        ex = new PaperExchange({
          market: live, network, book: audit.loadState<PaperBook>(1, 'paper.json') ?? newPaperBook(capital),
          makerFee: config.execution.makerFee, takerFee: config.execution.takerFee, onChange: (b) => audit.saveState(b, 'paper.json'),
        })
      }

      const log = audit.log.bind(audit)
      audit.log = (e: AuditEvent) => {
        log(e)
        console.log(`${stamp()} ${e.kind.padEnd(10)} ${e.reason}`)
      }
      const keeper = new Keeper({ ex, config, state, audit, save: (s) => { if (!o.plan) audit.saveState(s) }, planOnly: o.plan })
      const mode = paper ? 'paper' : o.plan ? 'plan only, nothing is sent' : 'LIVE'
      audit.log({ at: now, kind: 'start', reason: `${command} on ${network} (${mode})${paper ? '' : ` for ${live.address}`}, records in ${audit.dir}`, data: { config } })

      const stop = new AbortController()
      for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => { console.log(`${stamp()} ${s}: finishing this step, then stopping`); stop.abort() })
      if (command === 'flatten') {
        if (!state.slots.length) return void console.log('the keeper holds no pair: nothing to close')
        keeper.closeAll('closed by hand', o.now ? 'risk' : 'normal')
      }

      const once = o.once || o.plan
      let passes = 0
      while (!stop.signal.aborted) {
        const t0 = Date.now()
        try {
          await keeper.tick()
          if (state.risk && !(once && keeper.refreshing)) console.log(`${stamp()} ${keeper.summary()}`)
        } catch (e) {
          audit.log({ at: Date.now(), kind: 'error', reason: `tick failed, will retry: ${(e as Error).message}` })
        }
        if (command === 'flatten' && !state.slots.length) break
        if (once) {
          // Start tracking, refresh, decide: a few passes at most, in case the refresh fails.
          if (!state.risk || keeper.upToDate || ++passes >= 5) break
          await keeper.settled()
          await sleep(1000, stop.signal)
          continue
        }
        await sleep(Math.max(1000, config.tickMs - (Date.now() - t0)), stop.signal)
      }
      await keeper.stop()
    } finally {
      audit.close()
    }
  } finally {
    await live.close()
  }
}

main().catch((e: Error) => {
  console.error(`error: ${e.message}`)
  process.exitCode = 1
})
