import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EXECUTION_DEFAULTS } from './exec/executor.ts'
import { riskDefaults, strategyDefaults, validateRiskConfig, validateStrategyConfig } from './risk/config.ts'
import type { ExecutionConfig, KeeperConfig, Network } from './types.ts'

export const CONFIG_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', 'config.json')

/** Copy known settings over the defaults, keeping each one's type. A misspelt limit must not be silently ignored. */
function merge<T extends object>(where: string, base: T, over: unknown): T {
  if (over === undefined) return base
  if (typeof over !== 'object' || over === null || Array.isArray(over)) throw new Error(`${where} must be an object`)
  for (const [k, v] of Object.entries(over)) {
    if (!(k in base)) throw new Error(`${where}.${k} is not a setting. Known: ${Object.keys(base).join(', ')}`)
    const want = typeof (base as Record<string, unknown>)[k]
    if (want === 'string' ? typeof v !== 'string' : typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${where}.${k} must be a ${want === 'string' ? 'string' : 'number'}`)
  }
  return { ...base, ...over }
}

function validateExecution(e: ExecutionConfig) {
  const bad: string[] = []
  if (!(e.repriceMs >= 60_000)) bad.push('repriceMs must be at least 60000 (a minute)')
  if (!(e.riskRepriceMs >= 30_000 && e.riskRepriceMs <= e.repriceMs)) bad.push('riskRepriceMs must be from 30000 to repriceMs')
  if (!(Number.isInteger(e.passiveAttempts) && e.passiveAttempts >= 0 && e.passiveAttempts <= e.maxEntryAttempts)) bad.push('passiveAttempts must be a whole number from 0 to maxEntryAttempts')
  if (!(Number.isInteger(e.maxEntryAttempts) && e.maxEntryAttempts >= 1 && e.maxEntryAttempts <= 48)) bad.push('maxEntryAttempts must be a whole number from 1 to 48')
  if (!(e.crossSlippage >= 0 && e.crossSlippage <= 0.05)) bad.push('crossSlippage must be from 0 to 0.05')
  if (!(e.riskSlippage >= e.crossSlippage && e.riskSlippage <= 0.1)) bad.push('riskSlippage must be from crossSlippage to 0.1')
  if (!(e.takerFee >= 0 && e.takerFee < 0.01 && e.makerFee > -0.01 && e.makerFee < 0.01)) bad.push('makerFee and takerFee are fractions, e.g. 0.00045')
  if (e.venue !== 'direct' && e.venue !== 'pear') bad.push('venue must be "direct" or "pear"')
  if (!(e.pearFee >= 0 && e.pearFee < 0.01)) bad.push('pearFee is a fraction, e.g. 0.0006')
  // Ranges Pear accepts (docs.pear.garden, chase limit order).
  if (!(Number.isInteger(e.pearDeadlineSec) && e.pearDeadlineSec >= 10 && e.pearDeadlineSec <= 3600)) bad.push('pearDeadlineSec must be a whole number from 10 to 3600')
  if (!(Number.isInteger(e.pearRiskDeadlineSec) && e.pearRiskDeadlineSec >= 10 && e.pearRiskDeadlineSec <= 300)) bad.push('pearRiskDeadlineSec must be a whole number from 10 to 300')
  if (!(e.pearRepriceBps >= 1 && e.pearRepriceBps <= 100)) bad.push('pearRepriceBps must be from 1 to 100')
  if (!(Number.isInteger(e.pearRepriceCooldownSec) && e.pearRepriceCooldownSec >= 2 && e.pearRepriceCooldownSec <= 60)) bad.push('pearRepriceCooldownSec must be a whole number from 2 to 60')
  if (!(Number.isInteger(e.pearMaxExecutions) && e.pearMaxExecutions >= 1 && e.pearMaxExecutions <= 10)) bad.push('pearMaxExecutions must be a whole number from 1 to 10')
  if (bad.length) throw new Error(`Invalid execution settings: ${bad.join('; ')}`)
}

/** Defaults for the network, with that network's section of config.json on top. */
export function loadConfig(network: Network, path = CONFIG_FILE): KeeperConfig {
  let file: Record<string, unknown> = {}
  if (existsSync(path)) {
    try {
      file = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
    } catch (e) {
      throw new Error(`${path} is not valid JSON: ${(e as Error).message}`)
    }
    for (const k of Object.keys(file)) if (k !== 'mainnet' && k !== 'testnet') throw new Error(`${path}: unknown section "${k}". Use "mainnet" and "testnet"`)
  }
  const over = (file[network] ?? {}) as Record<string, unknown>
  for (const k of Object.keys(over)) if (!['strategy', 'risk', 'execution', 'schedule'].includes(k)) throw new Error(`${path}: unknown section "${network}.${k}". Use strategy, risk, execution or schedule`)
  const config: KeeperConfig = {
    network,
    strategy: merge(`${network}.strategy`, strategyDefaults(network), over.strategy),
    risk: merge(`${network}.risk`, riskDefaults(network), over.risk),
    execution: merge(`${network}.execution`, EXECUTION_DEFAULTS, over.execution),
    ...merge(`${network}.schedule`, { cycleHours: 1, cycleMinute: 2, tickMs: 60_000 }, over.schedule),
  }
  validateRiskConfig(config.risk)
  validateStrategyConfig(config.strategy)
  validateExecution(config.execution)
  if (!(Number.isInteger(config.cycleHours) && config.cycleHours >= 1 && 24 % config.cycleHours === 0)) throw new Error('schedule.cycleHours must divide 24: 1, 2, 3, 4, 6, 8, 12 or 24')
  if (!(config.cycleMinute >= 1 && config.cycleMinute <= 55)) throw new Error('schedule.cycleMinute must be from 1 to 55')
  if (!(config.tickMs >= 15_000 && config.tickMs <= 300_000)) throw new Error('schedule.tickMs must be from 15000 to 300000')
  return config
}
