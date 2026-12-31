# Plan: Grokbot operates the keeper, directly and in a Pear vault

Status: plan. Sending orders through Pear is now built, but untested against the live gateway (step 5). Steps marked **(later)** need code that is not built yet: redemption handling for the vault, `status --json` and a wallet-command signer.

## Roles

- **Grokbot is the operator.** It installs the keeper, connects wallets, watches it, and reports to the owner. It does not choose trades. The keeper's code ranks pairs, places orders and applies the risk limits.
- **The owner decides** about going live, adding money, lifting a halt, changing limits, opening the vault to depositors, and vault fees.

This is the arrangement already used for pumppred (`~/Projects/pumppred/docs/GROKBOT_SETUP.md`).

## Rules for Grokbot

1. **Start in paper mode.** Go live only when the owner says so, after seeing the paper results.
2. **Never print, log or send** a private key, `.env`, a Pear API key or an agent key.
3. **One keeper per account.** The keeper refuses a second process on the same data folder: do not get around this with another folder.
4. **Do not leave a live keeper stopped while it holds positions.** Nothing else enforces the risk limits. If it must stop, run `flatten` first.
5. **Never run `resume`.** A total-drawdown halt is lifted only by the owner.
6. **Never sign vault management requests.** Fees, `set-public` and moving funds belong to the owner's multisig.
7. **If a service blocks the server's location, stop and tell the owner.** Do not use a VPN or proxy to get around it.
8. **Report losses plainly.** The keeper lost 17.5% over 180 days in its replay; if live or paper results are negative, say so.

## Two deployments

| | Direct ("naked") | Vault |
|---|---|---|
| Account | A Hyperliquid subaccount of Grokbot's wallet | The Pear vault's trading wallet |
| Orders sent by | The keeper's own agent key today; Pear **(later)** | Pear, as the vault's trader **(later)** |
| Grokbot's wallet signs | Agent approval, Pear builder-fee approval, Pear login | Pear login as trader |
| Owner signs | Nothing routine | Vault creation, trader assignment, fees, going public |
| Data folder | `/var/lib/hl-keeper/direct` | `/var/lib/hl-keeper/vault` |
| Service | `hl-keeper-direct` | `hl-keeper-vault` |

Each runs as its own systemd service, with `Restart=always`, its own `.env` and its own data folder.

## Steps

Each step ends with a check. Do not go on until it passes.

### 1. Install

Linux server, always on. Node 22.12 or newer.

```bash
git clone https://github.com/watersnake1/hl-funding /srv/hl-funding
cd /srv/hl-funding/keeper && npm ci && npm test
```

**Check:** all tests pass.

### 2. Paper run on live prices

```bash
npm run keeper -- run --paper --network mainnet --capital 10000
```

Leave it running for at least seven days, then send the owner `status --paper --network mainnet` and `pnl_daily.csv` from its data folder.

**Check:** the log shows a `decision` line every hour, and `verify --paper --network mainnet` reports the journal intact.

### 3. Testnet with real signing

Create a testnet API wallet (app.hyperliquid-testnet.xyz/API) and put its key in `.env` as `HL_AGENT_KEY`, with the account address in `HL_ACCOUNT_ADDRESS`.

```bash
npm run keeper -- status
npm run keeper -- run
```

**Check:** `status` shows no problems, and testnet fills appear in `trades.csv`. Pear has no testnet, so this step exercises only the direct path.

### 4. Direct, live, small (owner's decision)

- Use a new mainnet subaccount holding no more than the owner is ready to lose.
- Approve a mainnet API wallet for it.
- Run `run --plan --network mainnet` once, and send the owner its decision lines.
- When the owner approves, start the service with `run --network mainnet --confirm-mainnet`.

**Check:** `status` shows the account, the key's expiry date and no problems.

### 5. Route through Pear (owner's decision)

Only if the Pear cost result in [PEAR_INTEGRATION.md](PEAR_INTEGRATION.md#cost) is acceptable to the owner.

1. With Grokbot's wallet: approve Pear's builder fee, approve a new agent key, and register the trade account (`POST /trade-accounts`, `isSubaccount: true`).
2. Sign in to Pear with the wallet and mint a `read_write` API key.
3. Add `PEAR_API_KEY` and `PEAR_TRADE_ACCOUNT_ID` to `.env`, keep `HL_AGENT_KEY` so risk exits can fall back to the direct path, and set `"execution": { "venue": "pear" }` in `config.json`.
4. Run `status`: it must show "orders go through Pear Protocol" with no problems.
5. Pilot one pair at $15 a leg. This is the first time the code meets the real gateway: watch every journal line.

**Check:** the pair opens as one Pear execution (`sending Pear open`, then `Pear execution ... ended COMPLETED`), and its fills match on Hyperliquid.

### 6. Vault (owner's decision; redemptions later)

1. The owner creates the vault and assigns Grokbot's wallet as trader.
2. Grokbot signs in to Pear with that wallet and calls `POST /trade-accounts/vault`.
3. Grokbot starts `hl-keeper-vault` with `PEAR_VAULT_ADDRESS` set, `HL_ACCOUNT_ADDRESS` set to the vault's trading wallet, and `"risk": { "vaultReserve": 0.2 }` in `config.json`.
4. Until redemption handling is built, Grokbot checks `GET /vaults/{vaultAddress}/withdrawal-requests` daily and tells the owner of any it sees.

**Check:** `status` shows the vault's trading wallet as the account and "orders go through Pear Protocol as vault ...", with no problems.

## Signing

Grokbot's wallet signs only one-time setup messages: agent approval, builder-fee approval, the Pear login, and agent re-approval every 180 days. Orders are signed by agent keys, so no trade waits for Grokbot.

**(later)** Add a wallet-command option to `src/env.ts`, as in pumppred. The keeper writes one line of JSON (the EIP-712 message) to the command's stdin and reads one line back (`{"signature": "0x..."}` or `{"error": "..."}`). The main wallet's key then never enters the keeper.

## Watching it

Every day, Grokbot runs `status` (later `status --json`) for each deployment, and tells the owner at once about:
- a halt, or a daily-limit stop;
- `leg_mismatch`, `margin_ratio` or `oi_collapse` in the journal;
- a failed Pear health check, such as a missing builder-fee approval;
- an agent approval or API key expiring within 14 days;
- for the vault: a withdrawal request not paid within a day.

Every week, Grokbot sends the owner:
- the P&L from `pnl_daily.csv`;
- the pairs held;
- the funding, price and cost totals;
- for the vault: the value Pear publishes (`GET /vaults/{vaultAddress}/stats`), next to the keeper's own figure.

Grokbot also backs up the data folders daily, and copies `journal/HEAD` off the machine.

## Code this plan needs

| Change | File | Needed for |
|---|---|---|
| `status --json` for machine reading | `src/cli.ts` | Daily checks |
| Pear checks in `status` | built (`checkPearAccess`) | Steps 5 and 6 |
| Wallet-command signer | `src/env.ts` | Signing without a key file |
| Pear executor, vault trading and reserve | built (`src/exec/pearExecutor.ts`) | Steps 5 and 6 |
| Vault redemption handling | `src/cycle.ts` | Step 6, unattended |
| systemd unit | `keeper/deploy/hl-keeper.service` | Steps 4 to 6 |
