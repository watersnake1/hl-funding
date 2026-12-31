# Routing the keeper's trades through Pear Protocol

Status: **built, but never run against the live gateway.** Pear has no testnet, and no Pear account or API key was available. The code follows Pear's docs and its published request and response types (`@pear-protocol/types` 2.43, `@pear-protocol/core-sdk` 2.30), and is tested against a fake gateway. Pear facts were read from docs.pear.garden on 2026-12-31 and are linked where they are used.

Turn it on with `"execution": { "venue": "pear" }` in `config.json`, and the settings under [Setting up an account](#setting-up-an-account).

## Recommendation

**Do not trade through Pear unless the cost result below is acceptable.** Pear adds 0.06% of position size on every open and close, on top of Hyperliquid's own fees. The keeper's replay already loses money with direct trading, and Pear multiplied its trading costs about five to six times without making it profitable (see [Cost](#cost)).

If Pear is still wanted, for its basket orders or as a step towards a Pear vault ([PEAR_VAULT.md](PEAR_VAULT.md)), route only the **orders** through Pear. Everything the keeper **reads** stays direct to Hyperliquid, so the risk engine and the accounting do not change.

## What Pear is

- A pair and basket trading layer. A trade is one or more long legs and one or more short legs, up to 15 in all, opened in one call. Pear does not hold the trading collateral: it stays on the exchange account. [What is Pear](https://docs.pear.garden/introduction/what-is-pear-protocol)
- On Hyperliquid, "the long and short legs are formatted into one batched request and dispatched to Hyperliquid together." [Hyperliquid venue](https://docs.pear.garden/venues-and-markets/hyperliquid)
- **Legs do not fill atomically.** An execution can finish `COMPLETED` with `fulfillment: "PARTIAL"`, one leg filled and the other refused. Pear does not unwind it. [Error handling](https://docs.pear.garden/api-integration/error-handling)
- **No testnet.** Every endpoint is on `https://pro-gateway.pearprotocol.io`. Only the SDK's read helpers take a testnet flag. [Connect an exchange](https://docs.pear.garden/api-integration/access-management/connect-an-exchange)

## How the keeper trades today

| Step | Where |
|---|---|
| Rank pairs, decide what to hold | `src/risk/signals.ts`, `src/risk/portfolio.ts` |
| Turn a decision into target sizes per coin (`ExecutionPlan`) | `src/cycle.ts` |
| Work each leg as its own limit order: post-only at the touch, re-posted every 30 minutes, then crossing | `src/exec/executor.ts` (`tickPlan`) |
| Sign and send orders, read the account | `src/exchange/hyperliquid.ts` (`HyperliquidExchange`) |
| Risk limits, every minute | `src/risk/engine.ts` |
| Fills, funding, P&L records | `src/audit.ts` |

The `Exchange` interface (`src/types.ts`) places single orders by client id. Pear works on whole baskets, and reports results asynchronously. So Pear fits at the **executor** level, not as another `Exchange`.

## Design

### Reads stay direct

Market data, rankings, account equity, positions, fills, funding and transfers keep coming from `HyperliquidExchange`, using the account address only. Pear trades that same account, so these numbers stay true, and `engine.ts` and `audit.ts` need no change.

Pear's own position view differs from the exchange's when anything else trades the account ([API overview](https://docs.pear.garden/api-integration/overview)). The keeper already insists on a dedicated account, which avoids that.

### Writes go to Pear

Files:
- `src/exchange/pear.ts`: `PearRouter`, a thin client for the gateway using `fetch` (no new dependency), and `checkPearAccess`. It never reads balances. Reads are retried on 429 and 5xx; a write without an answer is reported as `PearUnknownOutcome` and never resent from there.
- `src/exec/pearExecutor.ts`: `tickPearPlan` drives one Pear execution per `ExecutionPlan`, with the same inputs and outcomes as `tickPlan`, so `cycle.ts` only chooses which one to call. Plans made while the venue is `pear` carry a `pear` field (`withPear`).
- `test/pear.test.ts`, `test/fakePear.ts`: the client against a fake `fetch`, and the executor against a fake gateway that trades a paper account.

| Keeper action | Pear call | Notes |
|---|---|---|
| Open a pair | `POST /trade/open`, `type: "CHASE_LIMIT"` | Both legs in `legs[]`, `mode: "USD"`. `deadlineSec: 1800`, `onDeadline: "CROSS"`, `repriceThresholdBps: 2`. `idempotencyKey` = plan id. [Chase limit](https://docs.pear.garden/api-integration/executing-trade/order-type/chase-limit-order) |
| Resize | `POST /trade/{positionId}/adjust` | Chase on Hyperliquid |
| Close, normal | `POST /trade/{positionId}/close` as a chase | `idempotencyKey` is not accepted on close: look the execution up before retrying |
| Close, risk exit | `POST /trade/{positionId}/close`, `type: "MARKET"` | Pear's close takes no price cap. In a vault, which refuses market orders (`VAULT_MARKET_UNSUPPORTED`), a chase that crosses after 10 seconds |
| Stop working an order | `POST /executions/{id}/cancel` (keeps fills) or `/complete` (finishes at market) | |
| Set leverage | `PUT /leverage`, `marginMode: "cross"`, leverage 3 | Same setting as today ([Executing a trade](https://docs.pear.garden/api-integration/executing-trade)) |
| Follow progress | `GET /executions/{id}`; WebSocket `user_events` | Events are pointers to fetch, and are not replayed after a disconnect ([WebSocket](https://docs.pear.garden/api-integration/websocket)). So reconcile over REST on every tick |

Legs are given by Pear instrument id, not ticker: map them once a day from `GET /instruments/symbol-to-id-map?connector=hyperliquid`.

Headers on every write: `x-api-key` (scope `read_write`) and `x-trade-account-id`. For a vault, `pear-vault-address` replaces the account id.

### Pair state

`HeldPair.pearPositionId` holds Pear's id for the basket, and the plan's `pear` field holds the running execution, the idempotency key of any unanswered request (with its body), and refusals. Both are saved before anything is sent, so a restart follows the same execution. The fields are optional, so state saved before this change still loads (`STATE_VERSION` stays 2).

A pair Pear does not know (opened directly, for example) is matched to an open Pear position with exactly its coins; with none, Pear cannot close it and the risk fallback below applies.

### Partial fills

When an execution ends `PARTIAL`, or a chase hits its deadline unevenly:
1. Read positions from Hyperliquid, as the keeper already does every tick.
2. If one leg is bigger, trim it to match with `/adjust`, or close the pair if the filled leg is below the $10 minimum.
3. The existing `leg_mismatch` check in `engine.ts` closes the pair if this has not happened within its tolerance.

This matches today's rule that an unhedged leg gets one 30-minute wait.

### Risk exits Pear will not carry out

After three refusals in a row (`PEAR_STUCK`), `cycle.ts` hands a risk exit to the direct path, which closes the pair with the keeper's own orders. That needs `HL_AGENT_KEY`; without it the keeper logs an error every tick asking for the pair to be closed by hand. `status` warns when the key is missing.

### Settings

In `config.json` under `execution`, validated in `src/config.ts`:

| Setting | Default | Meaning |
|---|---|---|
| `venue` | `direct` | `pear` sends orders through Pear |
| `pearFee` | 0.0006 | Pear's fee per open and close. Added to every fill in `fillCost` and `switchingCost` (`src/risk/portfolio.ts`), so rotation demands enough funding to pay it, and charged in paper mode |
| `pearDeadlineSec` | 1800 | A chase crosses the spread after this long: the keeper's 30-minute maker wait |
| `pearRiskDeadlineSec` | 10 | The same for risk exits in a vault |
| `pearRepriceBps`, `pearRepriceCooldownSec` | 2, 2 | When a chase moves its resting orders |
| `pearMaxExecutions` | 3 | Executions before an entry is given up and cut back to a matched pair |

`--paper` with venue `pear` does not call Pear: it trades the simulated account order by order, with Pear's fee added.

## Cost

Pear charges 0.06% of position size on open and on close, collected through Hyperliquid's builder fee. Hyperliquid's own fees come on top. [Trading fees](https://docs.pear.garden/fees/trading-fees)

For one pair at $1,000 a leg, an open and a close on Pear cost $2.40 in Pear fees. The same round trip direct, all as maker, costs $0.60.

The keeper's replay (`src/risk/replay.ts`) was run with Pear's fee added to every fill, using data through December 30, 2026:

| | 180 days | 90 days |
|---|---|---|
| Direct, as today: return | -17.5% | -6.2% |
| Direct: trading costs | $73 | $117 |
| Through Pear, chase limit (maker tries first): return | -10.4% | +4.8% |
| Through Pear, chase limit: trading costs | $461 | $366 |
| Through Pear, every fill taker: return | -17.6% | -2.0% |
| Through Pear, every fill taker: trading costs | $335 | $798 |

**Read the costs, not the returns.** Over 180 days, Pear multiplied trading costs about five to six times. The returns moved in both directions because the higher fee also raises the bar for swapping pairs. The keeper then held different pairs and traded a different path, and with these strategies that path decides the result more than any setting does (the keeper's 30 start dates alone spread over $440). No version earned money over 180 days.

The fee page also says Pear always takes liquidity on Hyperliquid, while the chase page describes resting post-only orders. The replay was run both ways.

## Setting up an account

The keeper needs, in `keeper/.env`:

| Variable | What |
|---|---|
| `HL_ACCOUNT_ADDRESS` (and `HL_VAULT_ADDRESS` for a subaccount) | The Hyperliquid account the Pear trade account trades, read directly |
| `PEAR_API_KEY` | A `read_write` key, kept out of logs like the agent key |
| `PEAR_TRADE_ACCOUNT_ID` | The Pear trade account for that address |
| `HL_AGENT_KEY` | Optional: lets risk exits fall back to the direct path |

`status` and start-up check that the key can trade, that the trade account trades the address the keeper reads, and that Pear's builder fee is approved (`checkPearAccess`). Start-up refuses to trade if any of these fails.

Creating the account, from [Connect an exchange](https://docs.pear.garden/api-integration/access-management/connect-an-exchange):

1. Use a Hyperliquid subaccount that holds nothing else, funded with USDC.
2. The main wallet approves Pear's builder fee, at least 0.06%. Read the builder address from `GET /fee/recipient` and check it against the docs. Pear's own app approves 0.10%.
3. Generate a new agent key and approve it from the main wallet with `approveAgent`.
4. `POST /trade-accounts` with `connector: "hyperliquid"`, the subaccount address, `isSubaccount: true`, the main account address, and the agent key. **Pear stores that key**, encrypted. An agent key can trade but not withdraw.
5. Mint an API key with `POST /api-keys`, scope `read_write`. Only a signed-in wallet session can do this, not another API key. [API overview](https://docs.pear.garden/api-integration/overview)
6. Agent approvals expire after about 180 days. Re-approve before then and `PATCH` the trade account with the new key.

Pear reports a missing builder-fee approval only later, as `hyperliquid_builder_fee_not_approved`, which is why the keeper checks it itself with Hyperliquid's `maxBuilderFee`.

## Failure handling

- **Ambiguous response:** read `GET /executions/{id}`, or resend with the same `idempotencyKey`. Never send a new trade on a timeout. [Error handling](https://docs.pear.garden/api-integration/error-handling)
- **429:** back off as `HyperliquidExchange.#read` does. Pear publishes no REST rate limit.
- **Collisions:** Pear refuses a chase on an instrument with another chase, schedule, limit order or trigger working. One execution per pair at a time avoids this.
- **Gateway down:** risk exits fall back to the direct path after three refusals, using the keeper's own agent key. Normal plans wait and retry, backing off from 1 to 15 minutes.

## Tests

1. **Unit, done:** `test/pear.test.ts` covers the client (headers, error codes, retries, paging, the access check), and the executor: open, a lost answer resent with the same key, a one-sided fill cut back, an adjust completing a missing leg, market and vault risk exits, a lost close found on the position, back-off, and cancelling. `test/cycle.test.ts` runs the whole keeper through the fake gateway, including the fallback to the direct path.
2. **Replay, done:** the two Pear scenarios in `src/risk/replay.ts` (`npx tsx src/risk/replay.ts --only Pear`).
3. **Paper:** `run --paper` with venue `pear` charges Pear's fee. It does not exercise the gateway.
4. **Mainnet pilot, not done:** there is no testnet, so one pair at $15 a leg, watched by hand, before any real size. Check that each basket's fills match on Hyperliquid, and that a `status` run passes first.

## Questions for Pear

- Is a partial basket ever unwound automatically?
- What are the REST rate limits?
- Does `maxImpactPrice` cap each leg's price, or the basket's?
- Is Pear's fee charged on the resting (maker) part of a chase, and at what Hyperliquid rate do those fills pay?
- Can a vault use `CHASE_LIMIT`? Vaults cannot use `/trade/limit`.
