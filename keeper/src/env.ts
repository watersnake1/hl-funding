import { existsSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Hex, Network } from './types.ts'

/**
 * Runtime settings, from the environment only (or keeper/.env, which is gitignored).
 *
 *   HL_NETWORK          testnet (default) | mainnet
 *   HL_AGENT_KEY        private key of an API ("agent") wallet: signs orders, cannot withdraw
 *   HL_ACCOUNT_ADDRESS  the master account the agent trades for; omitted, the key's own address is the account
 *   HL_VAULT_ADDRESS    optional subaccount or vault to trade instead of the master account
 *   KEEPER_DATA_DIR     where state and the audit log go (default keeper/data)
 *
 * With execution.venue "pear" (docs/PEAR_INTEGRATION.md):
 *   PEAR_API_KEY            a read_write key from Pear: sends orders for the account below
 *   PEAR_TRADE_ACCOUNT_ID   the Pear trade account linked to HL_ACCOUNT_ADDRESS (or HL_VAULT_ADDRESS)
 *   PEAR_VAULT_ADDRESS      trade as this Pear vault instead; HL_ACCOUNT_ADDRESS is then its trading wallet
 *   PEAR_GATEWAY_URL        optional, default https://pro-gateway.pearprotocol.io
 */
export interface Settings {
  network: Network
  /** Not enumerable, so logging or serializing the settings cannot leak it. A spread copy drops it. */
  readonly agentKey?: Hex
  accountAddress?: Hex
  vaultAddress?: Hex
  dataDir: string
  /** Not enumerable, like agentKey. */
  readonly pearApiKey?: string
  pearTradeAccountId?: string
  pearVaultAddress?: Hex
  pearGatewayUrl?: string
}

const KEEPER_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')
export const ENV_FILE = join(KEEPER_DIR, '.env')

/** Loads the file if it exists; variables already set win. Returns warnings to show. */
export function loadEnvFile(path = ENV_FILE): string[] {
  if (!existsSync(path)) return []
  process.loadEnvFile(path)
  const mode = statSync(path).mode & 0o777
  return mode & 0o077 ? [`${path} is accessible to other users (mode ${mode.toString(8)}): run chmod 600 on it`] : []
}

type Env = Record<string, string | undefined>
const get = (env: Env, name: string) => env[name]?.trim() || undefined

export function parseNetwork(value: string | undefined): Network {
  const n = (value ?? 'testnet').trim().toLowerCase()
  if (n !== 'testnet' && n !== 'mainnet') throw new Error(`HL_NETWORK must be testnet or mainnet, not "${n.slice(0, 20)}"`)
  return n
}

function address(env: Env, name: string): Hex | undefined {
  const v = get(env, name)
  if (v === undefined) return undefined
  if (/^(0x)?[0-9a-fA-F]{64}$/.test(v)) throw new Error(`${name} holds something shaped like a private key; it must be a 0x address. Remove it from there.`)
  if (!/^0x[0-9a-fA-F]{40}$/.test(v)) throw new Error(`${name} must be a 0x address (42 characters)`)
  return v.toLowerCase() as Hex
}

export function loadSettings(override: { network?: string } = {}, env: Env = process.env): Settings {
  const raw = get(env, 'HL_AGENT_KEY')
  if (raw !== undefined && !/^(0x)?[0-9a-fA-F]{64}$/.test(raw)) throw new Error('HL_AGENT_KEY is not a private key: expected 0x and 64 hex characters (value not shown)')
  const settings: Settings = {
    network: parseNetwork(override.network ?? get(env, 'HL_NETWORK')),
    accountAddress: address(env, 'HL_ACCOUNT_ADDRESS'),
    vaultAddress: address(env, 'HL_VAULT_ADDRESS'),
    dataDir: resolve(get(env, 'KEEPER_DATA_DIR') ?? join(KEEPER_DIR, 'data')),
    pearTradeAccountId: get(env, 'PEAR_TRADE_ACCOUNT_ID'),
    pearVaultAddress: address(env, 'PEAR_VAULT_ADDRESS'),
    pearGatewayUrl: get(env, 'PEAR_GATEWAY_URL'),
  }
  const pearKey = get(env, 'PEAR_API_KEY')
  if (pearKey !== undefined) Object.defineProperty(settings, 'pearApiKey', { value: pearKey, enumerable: false })
  if (settings.pearGatewayUrl && !/^https:\/\//.test(settings.pearGatewayUrl)) throw new Error('PEAR_GATEWAY_URL must start with https://')
  if (raw !== undefined) Object.defineProperty(settings, 'agentKey', { value: `0x${raw.replace(/^0x/, '')}`, enumerable: false })
  return settings
}
