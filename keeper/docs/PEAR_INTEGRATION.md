# Plan: route the keeper's trades through Pear Protocol

Status: plan only. Nothing here is built. Pear facts were read from docs.pear.garden on 2026-12-31 and are linked where they are used.

## Recommendation

**Do not build this until the cost result below is acceptable.** Pear adds 0.06% of position size on every open and close, on top of Hyperliquid's own fees. The keeper's replay already loses money with direct trading, and Pear multiplied its trading costs about five to six times without making it profitable (see [Cost](#cost)).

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

New files:
- `src/exchange/pear.ts`: `PearRouter`, a thin client for the gateway (`@pear-protocol/core-sdk`, or `fetch` with the headers below). It never reads balances.
- `src/exec/pearExecutor.ts`: drives one Pear execution per `ExecutionPlan`, with the same inputs and outcomes as `tickPlan`, so `cycle.ts` only chooses which one to call.

| Keeper action | Pear call | Notes |
|---|---|---|
| Open a pair | `POST /trade/open`, `type: "CHASE_LIMIT"` | Both legs in `legs[]`, `mode: "USD"`. `deadlineSec: 1800`, `onDeadline: "CROSS"`, `repriceThresholdBps: 2`. `idempotencyKey` = plan id. [Chase limit](https://docs.pear.garden/api-integration/executing-trade/order-type/chase-limit-order) |
| Resize | `POST /trade/{positionId}/adjust` | Chase on Hyperliquid |
| Close, normal | `POST /trade/{positionId}/close` as a chase | `idempotencyKey` is not accepted on close: look the execution up before retrying |
| Close, risk exit | `POST /trade/{positionId}/close`, market, with `maxImpactPrice` | Replaces the keeper's 1%-through limit orders |
| Stop working an order | `POST /executions/{id}/cancel` (keeps fills) or `/complete` (finishes at market) | |
| Set leverage | `PUT /leverage`, `marginMode: "cross"`, leverage 3 | Same setting as today ([Executing a trade](https://docs.pear.garden/api-integration/executing-trade)) |
| Follow progress | `GET /executions/{id}`; WebSocket `user_events` | Events are pointers to fetch, and are not replayed after a disconnect ([WebSocket](https://docs.pear.garden/api-integration/websocket)). So reconcile over REST on every tick |

Legs are given by Pear instrument id, not ticker: map them once a day from `GET /instruments/symbol-to-id-map?connector=hyperliquid`.

Headers on every write: `x-api-key` (scope `read_write`) and `x-trade-account-id`. For a vault, `pear-vault-address` replaces the account id.

### Pair state

Add `pearPositionId` and `pearExecutionId` to `HeldPair` (`src/types.ts`), and raise `STATE_VERSION` in `src/cycle.ts`. A restart then picks up the same Pear execution, which is what the deterministic client ids do today.

### Partial fills

When an execution ends `PARTIAL`, or a chase hits its deadline unevenly:
1. Read positions from Hyperliquid, as the keeper already does every tick.
2. If one leg is bigger, trim it to match with `/adjust`, or close the pair if the filled leg is below the $10 minimum.
3. The existing `leg_mismatch` check in `engine.ts` closes the pair if this has not happened within its tolerance.

This matches today's rule that an unhedged leg gets one 30-minute wait.

### Settings

`execution.venue: "direct" | "pear"` in `config.json`, validated in `src/config.ts`. Default `direct`.

Pear's fee is added to `makerFee` and `takerFee` in the execution settings, so `fillCost` and `switchingCost` in `src/risk/portfolio.ts` include it. Rotation then demands enough extra funding to pay for Pear too.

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

From [Connect an exchange](https://docs.pear.garden/api-integration/access-management/connect-an-exchange):

1. Use a Hyperliquid subaccount that holds nothing else, funded with USDC.
2. The main wallet approves Pear's builder fee, at least 0.06%. Read the builder address from `GET /fee/recipient` and check it against the docs. Pear's own app approves 0.10%.
3. Generate a new agent key and approve it from the main wallet with `approveAgent`.
4. `POST /trade-accounts` with `connector: "hyperliquid"`, the subaccount address, `isSubaccount: true`, the main account address, and the agent key. **Pear stores that key**, encrypted. An agent key can trade but not withdraw.
5. Mint an API key with `POST /api-keys`, scope `read_write`. Only a signed-in wallet session can do this, not another API key. [API overview](https://docs.pear.garden/api-integration/overview)
6. Agent approvals expire after about 180 days. Re-approve before then and `PATCH` the trade account with the new key.

`keeper status` should also check the builder-fee approval (Hyperliquid's `maxBuilderFee`), the Pear trade account's health, and the API key's scope. Pear reports a missing approval only later, as `hyperliquid_builder_fee_not_approved`.

## Failure handling

- **Ambiguous response:** read `GET /executions/{id}`, or resend with the same `idempotencyKey`. Never send a new trade on a timeout. [Error handling](https://docs.pear.garden/api-integration/error-handling)
- **429:** back off as `HyperliquidExchange.#read` does. Pear publishes no REST rate limit.
- **Collisions:** Pear refuses a chase on an instrument with another chase, schedule, limit order or trigger working. One execution per pair at a time avoids this.
- **Gateway down:** risk exits fall back to the direct path. The same account can still be traded with the keeper's own agent key. This is the main reason to keep `direct` working.

## Tests

1. **Unit:** a fake gateway in `test/pear.test.ts` covering open, partial fill, deadline, risk exit, idempotent retry after a timeout, and a restart in the middle of an execution.
2. **Replay:** the two Pear scenarios in `src/risk/replay.ts` (`npx tsx src/risk/replay.ts --only Pear`).
3. **Paper:** `PaperExchange` with Pear's fee added. It does not exercise the Pear gateway itself.
4. **Mainnet pilot:** there is no testnet, so one pair at $15 a leg, watched by hand, before any real size.

## Questions for Pear

- Is a partial basket ever unwound automatically?
- What are the REST rate limits?
- Does `maxImpactPrice` cap each leg's price, or the basket's?
- Is Pear's fee charged on the resting (maker) part of a chase, and at what Hyperliquid rate do those fills pay?
- Can a vault use `CHASE_LIMIT`? Vaults cannot use `/trade/limit`.
