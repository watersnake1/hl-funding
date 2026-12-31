# Keeper

Trades up to five Hyperliquid funding pairs (each one long, one short) from a local wallet, with risk limits and an on-disk audit log. Works on testnet and mainnet. It is separate from the web dashboard, which it does not change.

**Read this first:** replayed over the 180 days to December 30, 2026 with the default settings, the strategy lost 17.5%, and it lost money from each of 30 consecutive start dates. Over 90 days it lost 6.2%. Funding covers the trading costs, but price moves between the legs outweigh it. The limits cap losses; they do not make the strategy profitable. See [Replay](#replay).

## Set up

Needs Node 22.12 or later.

```bash
cd keeper
npm install
npm test
cp .env.example .env && chmod 600 .env
```

1. In the Hyperliquid app ([testnet](https://app.hyperliquid-testnet.xyz/API), [mainnet](https://app.hyperliquid.xyz/API)), create and approve an API wallet. It can trade but cannot withdraw.
2. Put its private key in `HL_AGENT_KEY`, and your main wallet's **address** in `HL_ACCOUNT_ADDRESS`.
3. Use an account or subaccount that holds nothing else. The keeper measures drawdown on the whole account, and refuses to open a pair beside a position it did not open.

API wallets expire. `status` shows when, if Hyperliquid reports it.

## Run

```bash
npm run keeper -- status                 # key, account, limits, current state
npm run keeper -- rank                   # today's best pairs; no key needed
npm run keeper -- run --paper            # simulated account at live prices; no key needed
npm run keeper -- run --plan             # one cycle on the real account, sending nothing
npm run keeper -- run                    # trade on testnet
npm run keeper -- run --network mainnet --confirm-mainnet
npm run keeper -- flatten                # close every pair patiently, then exit
npm run keeper -- flatten --now          # the same, crossing the spread at once
npm run keeper -- resume                 # lift a halt
npm run keeper -- verify                 # check the journal has not been altered
```

Testnet is the default. Stop the keeper before `flatten` or `resume`; only one process may use an account at a time.

Run it on an always-on machine, for example under systemd with `Restart=always`. **Risk limits only work while it is running.** Ctrl-C cancels its open orders but leaves positions open and unwatched.

## What it does

Every minute:

1. Reads the account, and records new fills, funding and transfers.
2. Checks the risk limits. A breach cancels the open orders of the pairs concerned and closes them.
3. Otherwise works its open limit orders.

Once an hour, two minutes past, just after the funding payment, it refreshes funding for every coin that passes the liquidity rules, ranks the pairs, and decides what to hold.

- **Up to five pairs**, each with a fifth of the size. No coin is ever in two pairs, so each pair has its own P&L and its own exit.
- **Ranking** is expected APY divided by how much the two legs drift apart in a day. Positive correlation counts in a pair's favor through that second number. The dashboard ranks differently, so its picks and APYs will differ.
- **Expected APY** is the lowest of the 30-day, 7-day and 24-hour figures, capped at 100%. Funding is annualized hourly and all 30 days are used.
- **Entry** needs 9%. **Exit** is when expected APY falls below 0%, because leaving and coming back costs days of funding.
- **Swapping** the weakest pair needs the extra funding over 7 days to be at least 1.5 times the cost. This, not a limit on trades per day, is what keeps turnover down.
- A closed pair's slot is filled at the next hourly check, on fresh numbers.

## Risk limits

Losses are measured on the whole account, so both legs, funding and fees count together. Deposits and withdrawals are not counted as profit or loss. Days are UTC.

| Limit | Mainnet | What happens |
|---|---|---|
| Intraday: fall from the day's high | 5% | Close the pair that lost most since that high |
| Daily: fall from the day's open | 8% | Close everything, and stay in cash until the next UTC day |
| Total: fall from the all-time high | 20% | Close everything, and stay out until you run `resume` |
| Total drawdown of 10% | | New positions are half size |
| Coins closed by any limit | 24 hours | Not traded again until then |
| Open interest | from $5M per coin | Coins below it, or at Hyperliquid's cap, are not traded |
| 24h volume | from $2M per coin | Coins below it are not traded |
| Share of open interest / 24h volume | 1% / 0.25% per leg | Limits size |
| Open interest falls 40% since entry | | Close that pair |
| Gross size, all pairs | 1x equity | Smaller for volatile pairs: a 4-sigma day should cost at most 8% |
| Maintenance margin | 35% of equity | Close everything |
| A leg missing or 25% off its size | | Close that pair |

Testnet has far less open interest, so its liquidity limits are looser. The drawdown limits are the same.

To change a number, copy `config.example.json` to `config.json`. All settings and the reason for each default are in `src/risk/config.ts` and `src/exec/executor.ts`. Unknown or inconsistent settings stop the keeper from starting.

A limit is a trigger, not a guarantee: prices can jump past it between checks, and closing takes time.

## Orders

Every order is a limit order.

- **Normal orders** are posted as maker at the best bid or ask. Unfilled, they are re-posted at the new best price every 30 minutes, up to three times, and then cross the spread, at most 0.2% past the best price.
- **Once one leg of a pair has filled,** the other gets only one 30-minute wait before it crosses, because until then the pair is not hedged.
- **Risk exits** are limits priced through the spread from the start, up to 1% past the best price, and repriced every 2 minutes until closed. Waiting 30 minutes would defeat the limit that triggered them.
- An entry not filled after five prices (three, if the other leg has filled) is given up. Whatever filled is cut to a matched pair, or closed.

## Records

In `data/<network>-<live or paper>-<account>/`:

| File | Contents |
|---|---|
| `trades.csv` | Every fill, with pair, fee, P&L and transaction hash |
| `funding.csv`, `transfers.csv` | Every funding payment; deposits and withdrawals |
| `pairs.csv` | One row per closed pair: prices, price P&L, funding, fees, net, why it opened and closed |
| `pnl_daily.csv` | One row per UTC day. `unexplained` is what the other columns do not account for and should be near zero |
| `equity.csv` | Equity and drawdowns every 5 minutes |
| `rankings/` | The top 50 pairs at each hourly check, and why coins were left out |
| `journal/` | Every decision, order, cancel and risk event, one JSON line each |
| `state.json` | What the keeper needs to resume. Do not edit it |

Each journal line contains the hash of the line before, so `verify` detects edits and deletions. Someone who rewrites the whole journal could still fool it; copy `journal/HEAD` elsewhere if that matters. Back up `data/`: it is not in git.

## Replay

`npm run replay` runs the keeper's own decision code over the history in `../backtest/data/raw`, starting with $10,000. That history is not in the repository; it has to be downloaded first.

| | 180 days | 90 days |
|---|---|---|
| Return | -17.5% | -6.2% |
| Largest drawdown | 20.4% | 17.7% |
| Funding / price / costs | +$357 / -$2,031 / -$73 | +$825 / -$1,333 / -$117 |
| Fills as maker (inferred from hourly prices) | 94% | 93% |
| Without intraday and total limits | -31.7%, drawdown 35% | -10.8%, drawdown 22% |
| One pair instead of five | -7.0% | -9.6% |
| Orders through Pear Protocol (0.06% more per fill), chase limit / all taker | -10.4% / -17.6% | +4.8% / -2.0% |

- The 180-day run hit the 20% limit on 2026-10-12 and stayed out from then on. The 30 start dates ended between $7,970 and $8,412.
- Results move by several points with the start date and with any setting, so differences between settings are mostly noise. The defaults were chosen for lower costs and risk, not fitted to this history.
- Stops can slip: prices can jump past a limit between checks.
- Open interest rules could not be replayed: Hyperliquid has no history for it.

## Orders through Pear Protocol

With `"execution": { "venue": "pear" }` in `config.json`, and `PEAR_API_KEY` and `PEAR_TRADE_ACCOUNT_ID` in `.env`, each pair is opened, resized and closed as one basket through [Pear Protocol](https://docs.pear.garden) instead of order by order. Balances, positions and the risk limits still read Hyperliquid directly. Pear adds 0.06% per open and close.

**This path has not been run against the live gateway**: Pear has no testnet. It is tested against a fake gateway. Pilot it with one small pair. Details, costs and the setup steps are in [docs/PEAR_INTEGRATION.md](docs/PEAR_INTEGRATION.md).

## Plans

- [docs/PEAR_VAULT.md](docs/PEAR_VAULT.md): running the strategy in a Pear vault. Trading as the vault and its cash reserve are built; redemption handling is not
- [docs/GROKBOT_PLAN.md](docs/GROKBOT_PLAN.md): how Grokbot operates the keeper, directly and in the vault

## Code

| Path | Role |
|---|---|
| `src/cycle.ts` | The control loop |
| `src/risk/` | Ranking, sizing, rotation and limits, as pure functions |
| `src/exec/executor.ts` | Works limit orders; resumes safely after a crash |
| `src/exec/pearExecutor.ts` | Works the same plans as Pear baskets |
| `src/exchange/` | Hyperliquid through [`@nktkas/hyperliquid`](https://github.com/nktkas/hyperliquid), Pear's gateway, and the paper account |
| `src/audit.ts` | Records and the single-process lock |
