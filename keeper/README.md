# Keeper

Trades the best Hyperliquid funding pair (one long, one short) from a local wallet, with risk limits and an on-disk audit log. Works on testnet and mainnet. It is separate from the web dashboard, which it does not change.

**Read this first:** replayed over the last 180 days with the default limits, the strategy lost 16.4%. Over 90 days it lost 11.0%. The limits cap losses; they do not make the strategy profitable. See [Replay](#replay).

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
npm run keeper -- flatten                # close the held pair, then exit
npm run keeper -- resume                 # lift a halt
npm run keeper -- verify                 # check the journal has not been altered
```

Testnet is the default. Stop the keeper before `flatten` or `resume`; only one process may use an account at a time.

Run it on an always-on machine, for example under systemd with `Restart=always`. **Risk limits only work while it is running.** Ctrl-C cancels its open orders but leaves positions open and unwatched.

## What it does

Every minute:

1. Reads the account, and records new fills, funding and transfers.
2. Checks the risk limits. A breach cancels any open orders and closes the pair.
3. Otherwise works its open limit orders.

Once a day, at 00:05 UTC (and when first started), it reloads 30 days of hourly funding and daily prices for every coin that passes the liquidity rules, ranks the pairs, and decides to hold, resize, rotate, enter, or stay in cash.

- **Ranking** uses the dashboard's weights, 70% funding and 30% correlation, with four corrections. Funding is annualized hourly, all 30 days are loaded, returns are matched by date, and *positive* correlation is rewarded, because that is what makes a long and a short cancel out. Its picks and APYs will therefore differ from the dashboard's.
- **Expected APY** is the lowest of the 30-day, 7-day and 24-hour figures, capped at 100%. A pair needs 9%.
- **Rotation** needs the extra funding over 7 days to be at least 1.5 times the cost of switching.
- At most **one new pair is opened per UTC day**, whatever the reason.

## Risk limits

Losses are measured on the whole account, so both legs, funding and fees count together. Deposits and withdrawals are not counted as profit or loss. Days are UTC.

| Limit | Mainnet | What happens |
|---|---|---|
| Intraday: fall from the day's high | 5% | Close, and move to the best pair without those coins. Goes to cash if a pair was already opened that day |
| Daily: fall from the day's open | 8% | Close, and stay in cash until the next daily cycle |
| Total: fall from the all-time high | 20% | Close, and stay out until you run `resume` |
| Total drawdown of 10% | | New positions are half size |
| Open interest | from $5M per coin | Coins below it, or at Hyperliquid's cap, are not traded |
| Share of open interest / 24h volume | 1% / 0.5% per leg | Limits size |
| Open interest falls 40% since entry | | Close, and move to another pair |
| Gross size, both legs | 1x equity | Smaller for volatile pairs: a 4-sigma day should cost at most 8% |
| Maintenance margin | 35% of equity | Close to cash |
| A leg missing or 25% off its size | | Close the other leg |

Testnet has far less open interest, so its liquidity limits are looser. The drawdown limits are the same.

To change a number, copy `config.example.json` to `config.json`. All settings and the reason for each default are in `src/risk/config.ts` and `src/exec/executor.ts`. Unknown or inconsistent settings stop the keeper from starting.

A limit is a trigger, not a guarantee: prices can jump past it between checks, and closing takes time.

## Orders

Every order is a limit order.

- **Normal orders** start post-only at the best bid or ask. If unfilled after 30 minutes they are repriced to cross the spread, at most 0.2% past the best price.
- **Risk exits** are limits priced through the spread from the start, up to 1% past the best price, and repriced every 2 minutes until closed. Waiting 30 minutes would defeat the limit that triggered them.
- An entry not filled after 4 prices is given up. Whatever filled is cut to a matched pair, or closed.
- While an entry is being filled, one leg can be on without the other for up to 30 minutes.

## Records

In `data/<network>-<live or paper>-<account>/`:

| File | Contents |
|---|---|
| `trades.csv` | Every fill, with pair, fee, P&L and transaction hash |
| `funding.csv`, `transfers.csv` | Every funding payment; deposits and withdrawals |
| `pairs.csv` | One row per closed pair: prices, price P&L, funding, fees, net, why it opened and closed |
| `pnl_daily.csv` | One row per UTC day. `unexplained` is what the other columns do not account for and should be near zero |
| `equity.csv` | Equity and drawdowns every 5 minutes |
| `rankings/` | Each day's full ranking, including why coins were left out |
| `journal/` | Every decision, order, cancel and risk event, one JSON line each |
| `state.json` | What the keeper needs to resume. Do not edit it |

Each journal line contains the hash of the line before, so `verify` detects edits and deletions. Someone who rewrites the whole journal could still fool it; copy `journal/HEAD` elsewhere if that matters. Back up `data/`: it is not in git.

## Replay

`npm run replay` runs the keeper's own decision code over the history in `../backtest/data/raw`, starting with $10,000. That history is not in the repository; it has to be downloaded first.

| | 180 days | 90 days |
|---|---|---|
| Return | -16.4% | -11.0% |
| Largest drawdown | 21.0% | 18.3% |
| Funding / price / costs | +$111 / -$1,568 / -$184 | +$371 / -$1,170 / -$300 |
| Without intraday and total limits | -20.0%, drawdown 28.4% | +1.6%, drawdown 19.1% |

- Funding was small next to price moves between the legs. On liquid coins the pairs are not hedged well enough for funding to dominate.
- Results move by several points with the start date, so differences between threshold settings are mostly noise. The defaults were chosen on risk grounds, not fitted to this history.
- Open interest rules could not be replayed: Hyperliquid has no history for it. Most held days also use approximate intraday prices.

## Code

| Path | Role |
|---|---|
| `src/cycle.ts` | The control loop |
| `src/risk/` | Ranking, sizing, rotation and limits, as pure functions |
| `src/exec/executor.ts` | Works limit orders; resumes safely after a crash |
| `src/exchange/` | Hyperliquid through [`@nktkas/hyperliquid`](https://github.com/nktkas/hyperliquid), and the paper account |
| `src/audit.ts` | Records and the single-process lock |
