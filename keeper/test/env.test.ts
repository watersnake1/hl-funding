import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { inspect } from 'node:util'
import { loadEnvFile, loadSettings } from '../src/env.ts'

const KEY = `0x${'ab'.repeat(32)}`

test('defaults to testnet, with no key needed', () => {
  const s = loadSettings({}, {})
  assert.equal(s.network, 'testnet')
  assert.equal(s.agentKey, undefined)
  assert.match(s.dataDir, /keeper\/data$/)
})

test('reads and normalizes everything; the command line wins on network', () => {
  const s = loadSettings({ network: 'mainnet' }, { HL_NETWORK: 'testnet', HL_AGENT_KEY: KEY.slice(2), HL_ACCOUNT_ADDRESS: `0x${'AB'.repeat(20)}`, KEEPER_DATA_DIR: '/tmp/x', HL_VAULT_ADDRESS: ' ' })
  assert.deepEqual([s.network, s.agentKey, s.accountAddress, s.vaultAddress, s.dataDir], ['mainnet', KEY, `0x${'ab'.repeat(20)}`, undefined, '/tmp/x'])
})

test('the key never shows up in logs or errors', () => {
  const s = loadSettings({}, { HL_AGENT_KEY: KEY })
  assert.ok(!JSON.stringify(s).includes('abab') && !inspect(s).includes('abab'))
  const message = (env: Record<string, string>) => {
    try {
      loadSettings({}, env)
    } catch (e) {
      return (e as Error).message
    }
    throw new Error('accepted')
  }
  for (const m of [message({ HL_AGENT_KEY: `${KEY}ab` }), message({ HL_ACCOUNT_ADDRESS: KEY }), message({ HL_ACCOUNT_ADDRESS: '0x12' })]) assert.ok(!m.includes('abab'), m)
  assert.match(message({ HL_NETWORK: 'main' }), /testnet or mainnet/)
})

test('warns when the env file is readable by others', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'keeper-env-')), '.env')
  assert.deepEqual(loadEnvFile(path), [])
  writeFileSync(path, 'KEEPER_ENV_TEST=yes\n')
  chmodSync(path, 0o644)
  assert.match(loadEnvFile(path)[0]!, /chmod 600/)
  assert.equal(process.env.KEEPER_ENV_TEST, 'yes')
  chmodSync(path, 0o600)
  assert.deepEqual(loadEnvFile(path), [])
})

test('the Pear API key is kept out of logs like the agent key, and the gateway must be https', () => {
  const s = loadSettings({}, { PEAR_API_KEY: 'pk_secret', PEAR_TRADE_ACCOUNT_ID: 'ta1', PEAR_VAULT_ADDRESS: '0x' + 'ab'.repeat(20) })
  assert.equal(s.pearApiKey, 'pk_secret')
  assert.equal(s.pearTradeAccountId, 'ta1')
  assert.ok(!JSON.stringify(s).includes('pk_secret') && !Object.keys(s).includes('pearApiKey'))
  assert.throws(() => loadSettings({}, { PEAR_GATEWAY_URL: 'http://pro-gateway.pearprotocol.io' }), /must start with https/)
  assert.throws(() => loadSettings({}, { PEAR_VAULT_ADDRESS: 'not-an-address' }), /0x address/)
})
