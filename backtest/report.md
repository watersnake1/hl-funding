# The risk limits prevented the wipeouts, but did not make the strategy a reliable earner

Hyperliquid pair trade backtest with the new risk framework. $10,000 starting balance, data through December 30, 2026.

Over the 180 days to December 30, 2026, the dashboard's best pair turned $10,000 into $15,271 at 1x leverage. That result depends heavily on luck. Started on each of 30 consecutive days, the same rule lost the whole account 18 times. With the new drawdown limits and volatility sizing it was never wiped out, and its worst drawdown was 13%. That safety cost most of the gain: it ended at $10,714.

The keeper, the trading system that applies the full framework with its own coin selection, ended at $8,253 over 180 days and $9,375 over 90. Over the longer period it lost money from all 30 start dates. A simpler hedge, holding spot and shorting the same coins' perps, ended at $10,286 and $10,096, and never fell more than 1.0%.

|  | 180 days | Return | Max drawdown | 90 days | Return | Max drawdown |
|---|---:|---:|---:|---:|---:|---:|
| Original rule, 1x | $15,271 | 52.7% | 55% | $16,473 | 64.7% | 23% |
| Original rule, 2x | $0 | -100.0% | 100% | $24,803 | 148.0% | 38% |
| Original rule at 1x, with limits | $10,714 | 7.1% | 12% | $11,100 | 11.0% | 8% |
| Keeper | $8,253 | -17.5% | 20% | $9,375 | -6.2% | 18% |

Leverage is both legs added together, divided by equity. The original rule pays fees but no slippage; the keeper pays both. Drawdown uses end-of-day values for the original rule and hourly values for the keeper.

## What to take from this

- **Do not run the keeper with real money yet.** It stays with liquid coins, where funding was too small to outweigh price moves between the legs. Over 180 days it collected $357 in funding, lost $2,031 on price and paid $73 in costs. Over 90 days it collected $825, lost $1,333 and paid $117.
- **Spot plus short perp was the only steady earner.** Holding BTC, ETH, SOL, HYPE and ZEC and shorting their perps earned 5.8% a year over 180 days and 3.9% over 90. None of 30 start dates lost money. The keeper cannot trade spot yet.
- **The profits and the wipeouts come from the same place.** The original rule earned its return from thinly traded coins with extreme funding, and those are the coins that spiked. Limited to coins trading over $1 million a day, it lost 19.3% over 180 days.
- **Smaller positions did most of the protecting.** Volatility sizing cut the average position to about 0.2x equity. Trading a fixed 0.2x with no limits earned more over 180 days (15.2% against 7.1%) and was never wiped out either. The limits did reduce the worst drawdown across start dates, from 20% to 13%.
- **Drawdown stops alone are not enough.** At 1x without volatility sizing, the 20% limit halted trading on August 10 and the run ended 9.4% down.
- **One coin decided the 180-day result.** CASHCAT was the short leg of every trade from July 16 to September 20. On August 6 a further rise of about 2.5% would have liquidated the 1x run.

## Account value

Dollars, marked at the end of each UTC day. Original rule at 1x, the same rule with the new limits, and the keeper. The dashed line is the starting balance.

![Account value by day for the original rule, the same rule with limits, and the keeper, 180 and 90 days](report_images/compare.png)

## What each part of the framework did

Each row adds one part to the row above it, except the last, which is a separate system. Stops are counted over 180 days.

|  | 180 days | Max drawdown | 90 days | Max drawdown | 5% stops | 8% stops | 20% stops |
|---|---:|---:|---:|---:|---:|---:|---:|
| Original rule, 1x, no limits | 52.7% | 55% | 64.7% | 23% | 0 | 0 | 0 |
| Drawdown limits added | -9.4% | 21% | -15.1% | 19% | 12 | 1 | 1 |
| Volatility sizing added | 7.1% | 12% | 11.0% | 8% | 2 | 0 | 0 |
| Coins under $1M/day removed | -10.3% | 14% | 8.1% | 7% | 0 | 0 | 0 |
| Keeper: its own ranking and rules | -17.5% | 20% | -6.2% | 18% | 0 | 0 | 4 |

The $1 million row also requires 30 days of price history. Drawdown is measured at the end of each day, except for the keeper.

The start date matters more than any setting. These are the final values from 30 consecutive start dates, July 4 to August 2, all ending on December 30, 2026:

|  | Lowest | Median | Highest | Lost money | Wiped out | Worst drawdown |
|---|---:|---:|---:|---:|---:|---:|
| Original rule, 1x | $0 | $0 | $16,225 | 18 of 30 | 18 of 30 | 100% |
| Original rule, fixed 0.2x | $9,631 | $10,526 | $11,656 | 5 of 30 | 0 of 30 | 20% |
| Original rule at 1x, with limits | $9,734 | $10,833 | $12,322 | 2 of 30 | 0 of 30 | 13% |
| Keeper | $7,970 | $8,095 | $8,412 | 30 of 30 | 0 of 30 | 21% |

## The risk framework

Losses are measured on the whole account, so both legs, funding and fees count together. The 8% daily limit was the requested starting point. The other settings are estimates chosen on risk grounds, not fitted to this history.

| Rule | Setting | What happens |
|---|---|---|
| Fall from the day's high | 5% | Close the pair that lost most since that high |
| Fall from the day's open | 8% | Close everything, and stay in cash until the next UTC day |
| Fall from the all-time high | 20% | Close, and stay out until a person resumes |
| Total drawdown so far | 10% | New positions are half size |
| Position size | 1x equity | Both legs together. Smaller for volatile pairs, so a 4-sigma day costs at most 8% |
| Open interest; 24h volume | $5M; $2M | Coins below either are not traded |
| Share of the market per leg | 1% / 0.2% | Limits size by open interest and by volume |
| Fall in open interest since entry | 40% | Close that pair |
| Maintenance margin | 35% of equity | Close everything |

The original rule was tested with the first five rows. The keeper was tested with all of them except open interest, because Hyperliquid publishes no history for it. Its volume rules were tested.

## What changed since the last report

- **Ten more days of data,** through December 30, 2026. The 180-day run now starts on July 4 and the 90-day run on October 2.
- **The keeper is the current version.** It now holds up to five pairs instead of one, decides every hour instead of once a day, trades coins from $2 million in daily volume, and posts maker orders first. The previous report's keeper ended at $8,217 over 180 days and $10,886 over 90.
- **The original rule at 1x** returned 52.7% over 180 days (44.0% before) and 64.7% over 90 (45.6% before). Across 30 start dates it was wiped out 18 times, against 10 before: the new start dates all include the CASHCAT spike.
- **New:** the spot plus short perp test, and the keeper with orders sent through Pear Protocol, which charges 0.06% on every open and close (Appendix B).

## Leverage under the original rule

Dollars, marked at the end of each UTC day, after fees and with no risk limits. The 2x and 3x runs were liquidated in the CASHCAT spike, on August 4 and July 29. The 90-day run starts after that spike, so its higher returns show what happens without one.

![Account value by day under the original rule at four leverages, 180 and 90 days](report_images/app_equity.png)

## Spot plus short perp

A separate test: 70% of equity buys spot on Hyperliquid, split equally across the coins, and the rest is margin for a short of the same coins' perps. Funding on the shorts is the income. Each coin is rebalanced when either side drifts 10% from its target. Costs are taker fees (0.07% spot, 0.045% perp) plus 0.02% slippage per fill.

| Spot plus short perp | 180 days | Per year | Max drawdown | 90 days | Per year | Max drawdown |
|---|---:|---:|---:|---:|---:|---:|
| BTC, ETH, SOL, HYPE and ZEC | $10,286 | 5.8% | -1.0% | $10,096 | 3.9% | -0.8% |
| BTC only | $10,259 | 5.3% | -0.9% | $10,082 | 3.3% | -1.0% |
| ETH only | $10,237 | 4.8% | -0.5% | $10,066 | 2.7% | -0.5% |
| SOL only | $10,161 | 3.3% | -3.6% | $10,039 | 1.6% | -3.6% |
| HYPE only | $10,294 | 6.0% | -0.3% | $10,138 | 5.6% | -0.3% |
| ZEC only | $10,438 | 8.9% | -5.0% | $10,142 | 5.7% | -1.3% |
| All five, maker fills | $10,328 | 6.7% | -1.0% | $10,122 | 4.9% | -0.8% |
| All five, held only while paying over 5% | $10,271 | 5.5% | -1.0% | $10,088 | 3.6% | -0.8% |

Except for HYPE, the spot coins are bridged versions (UBTC and so on), whose bridge risk is not modeled. A 30-day start-date sweep ended between $10,224 and $10,291.

Account value by day, next to the keeper:

![Account value by day holding spot and shorting the same coins' perps, next to the keeper, 180 and 90 days](report_images/spot.png)

## Daily funding yield, annualized

Funding collected each day as a share of equity, times 365, at 1x leverage under the original rule. It excludes price gains and losses. Pairs showed an average 410% APY when chosen, but paid 102% on the median day they were held.

![Daily annualized funding yield under the original rule at 1x, 180 and 90 days](report_images/app_apy.png)

## How the simulations work

- **Original rule.** All equity goes into the dashboard's top-ranked pair, split equally between the legs, using only data available at 00:00 UTC. A pair must show more than 9% APY on both its 30-day average and its last 24 hours. It is closed after 5 days, or after a day that pays less than 9%.
- **Original rule with limits.** The same picks and holding rules, with smaller positions for volatile pairs and the three drawdown limits. Limits are checked hourly, and positions close one hour after a breach.
- **Keeper.** The live system's own decision code, replayed. It ranks pairs every hour, holds up to five at a time, and only trades coins with $2 million in daily volume, at least 21 days of prices, and legs that move together. It swaps a pair only when the extra funding over a week should cover 1.5 times the switching cost.
- **Liquidation** is checked every hour at the worst traded prices and is assumed to take the whole account. Hyperliquid's mark price can be less extreme.
- **Costs.** The original rule pays the 0.045% taker fee. Order books on December 18 suggested about 0.30% slippage per fill at $10,000 a leg in these coins. With that added, the 1x run ends at $13,407 over 180 days, and $10,294 with limits. The keeper posts maker orders first, for the 0.015% maker fee. When it crosses the spread it pays the 0.045% taker fee plus 0.05%, and a further 0.10% on risk exits.

## Where this differs from the dashboard

- **Funding frequency.** Hyperliquid pays funding hourly. The dashboard assumes three payments a day, so the APYs it shows are 8 times too low.
- **Missing days.** The dashboard asks for 30 days of funding but receives the oldest 500 hours, about 21 days. These tests use all 30.
- **New coins.** The dashboard matches daily returns by position, not date, which distorts correlations for recent listings.
- **Correlation.** The dashboard rewards pairs that move in opposite directions. With one leg long and the other short, that makes both legs win or lose together. The "hedged" rule and the keeper reward pairs that move together. Under the original holding rules at 1x, hedged ended at $27,511 over 180 days, against $15,271, and $17,624 over 90, against $16,473. It held the same CASHCAT short through the spike, so the difference is mostly which pairs it happened to pick.

## Limits of this test

- It covers one period dominated by a few coins. Treat it as evidence about risk, not a forecast.
- The 30 start dates overlap, so they are not 30 independent tests.
- A stop is a trigger, not a guarantee. These tests close an hour after a breach. The live keeper checks every minute, but prices can still jump past a limit, especially in a thin coin.
- Open interest rules could not be tested.
- The keeper has not yet placed a real order.

## Appendix A: original backtests, every scenario

Each run starts from $10,000. Average daily APY covers the days before any liquidation. The 2x and 3x runs with drawdown limits only are not evidence for higher leverage: over 180 days they caught the CASHCAT fall in July, then hit the 20% limit within six weeks and stayed out.

### Original rule, 180 days

| Leverage and variant | Final value | Return | Funding | Price | Fees | Max drawdown | Avg daily APY | Trades | Won |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.2x | $11,522 | 15.2% | $1,294 | $269 | $40 | 13.3% | 25.1% | 42 | 25 |
| 0.5x | $13,501 | 35.0% | $3,318 | $288 | $106 | 31.0% | 62.3% | 42 | 25 |
| 1x | $15,271 | 52.7% | $6,358 | -$879 | $209 | 54.7% | 123.8% | 42 | 25 |
| 2x | $0 | -100.0% | $590 | -$10,516 | $73 | 100.0% | 53.9% | 8 | 5 |
| 3x | $0 | -100.0% | $775 | -$10,663 | $112 | 100.0% | 84.7% | 7 | 4 |
| 1x, no fees | $15,571 | 55.7% | $6,415 | -$844 | $0 | 54.3% | 123.8% | 42 | 26 |
| 1x, plus 0.30% slippage per fill | $13,407 | 34.1% | $5,997 | -$1,088 | $1,501 | 57.1% | 124.1% | 42 | 24 |
| 1x, only coins trading over $1M/day | $8,069 | -19.3% | $5,170 | -$6,949 | $151 | 57.9% | 155.2% | 48 | 21 |
| 1x, wait in cash after an early exit | $0 | -100.0% | $369 | -$10,330 | $38 | 100.0% | 44.0% | 7 | 3 |
| 1x, milder liquidation | $15,271 | 52.7% | $6,358 | -$879 | $209 | 54.7% | 123.8% | 42 | 25 |
| 1x, app exactly as coded | $14,804 | 48.0% | $7,315 | -$2,189 | $322 | 64.3% | 150.3% | 56 | 36 |
| 2x, no fees | $0 | -100.0% | $592 | -$10,592 | $0 | 100.0% | 53.8% | 8 | 5 |
| 2x, plus 0.30% slippage per fill | $0 | -100.0% | $573 | -$10,021 | $551 | 100.0% | 54.1% | 8 | 4 |
| 2x, only coins trading over $1M/day | $0 | -100.0% | $1,663 | -$11,591 | $71 | 100.0% | 132.1% | 12 | 5 |
| 2x, wait in cash after an early exit | $0 | -100.0% | $615 | -$10,536 | $79 | 100.0% | 73.1% | 7 | 3 |
| 2x, milder liquidation | $2,080 | -79.2% | $2,491 | -$10,294 | $117 | 96.9% | 259.5% | 44 | 25 |
| 2x, app exactly as coded | $0 | -100.0% | $878 | -$10,709 | $169 | 100.0% | 82.4% | 11 | 7 |
| 0.5x, drawdown limits only | $13,101 | 31.0% | $2,319 | $937 | $155 | 14.8% | 39.8% | 53 | 27 |
| 0.5x, drawdown limits and volatility sizing | $10,714 | 7.1% | $1,085 | -$329 | $42 | 11.9% | 21.7% | 42 | 24 |
| 1x, drawdown limits only | $9,057 | -9.4% | $352 | -$1,182 | $112 | 20.7% | 7.1% | 19 | 8 |
| 1x, drawdown limits and volatility sizing | $10,714 | 7.1% | $1,085 | -$329 | $42 | 11.9% | 21.7% | 42 | 24 |
| 2x, drawdown limits only | $22,452 | 124.5% | $434 | $12,348 | $330 | 9.5% | 6.3% | 15 | 12 |
| 3x, drawdown limits only | $17,844 | 78.4% | $317 | $8,084 | $558 | 16.2% | 5.2% | 22 | 13 |
| 1x, both limits, plus 0.30% slippage | $10,294 | 2.9% | $1,061 | -$451 | $317 | 12.0% | 21.7% | 42 | 23 |
| 1x, both limits, only coins over $1M/day | $8,967 | -10.3% | $800 | -$1,784 | $49 | 14.3% | 18.2% | 48 | 21 |

### Original rule, 90 days

| Leverage and variant | Final value | Return | Funding | Price | Fees | Max drawdown | Avg daily APY | Trades | Won |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.2x | $11,138 | 11.4% | $514 | $648 | $23 | 5.9% | 20.4% | 21 | 13 |
| 0.5x | $12,992 | 29.9% | $1,320 | $1,733 | $61 | 13.4% | 50.8% | 21 | 13 |
| 1x | $16,473 | 64.7% | $2,775 | $3,828 | $130 | 23.3% | 101.0% | 21 | 13 |
| 2x | $24,803 | 148.0% | $6,190 | $8,915 | $302 | 38.1% | 199.9% | 21 | 13 |
| 3x | $34,518 | 245.2% | $10,389 | $14,659 | $531 | 52.6% | 297.1% | 21 | 13 |
| 1x, no fees | $16,659 | 66.6% | $2,794 | $3,865 | $0 | 23.3% | 101.0% | 21 | 14 |
| 1x, plus 0.30% slippage per fill | $15,283 | 52.8% | $2,648 | $3,593 | $958 | 23.3% | 101.2% | 21 | 13 |
| 1x, only coins trading over $1M/day | $13,673 | 36.7% | $5,437 | -$1,627 | $136 | 24.5% | 202.1% | 24 | 10 |
| 1x, wait in cash after an early exit | $13,626 | 36.3% | $2,478 | $1,259 | $110 | 22.9% | 98.1% | 18 | 11 |
| 1x, milder liquidation | $16,473 | 64.7% | $2,775 | $3,828 | $130 | 23.3% | 101.0% | 21 | 13 |
| 1x, app exactly as coded | $16,396 | 64.0% | $4,364 | $2,197 | $166 | 30.7% | 158.4% | 25 | 18 |
| 2x, no fees | $25,365 | 153.6% | $6,283 | $9,082 | $0 | 37.6% | 199.8% | 21 | 14 |
| 2x, plus 0.30% slippage per fill | $21,340 | 113.4% | $5,605 | $7,861 | $2,125 | 41.4% | 200.6% | 21 | 13 |
| 2x, only coins trading over $1M/day | $14,643 | 46.4% | $9,752 | -$4,850 | $258 | 46.2% | 385.3% | 24 | 10 |
| 2x, wait in cash after an early exit | $17,658 | 76.6% | $5,033 | $2,848 | $223 | 38.8% | 196.8% | 18 | 11 |
| 2x, milder liquidation | $24,803 | 148.0% | $6,190 | $8,915 | $302 | 38.1% | 199.9% | 21 | 13 |
| 2x, app exactly as coded | $0 | -100.0% | $123 | -$10,084 | $39 | 100.0% | 82.0% | 3 | 2 |
| 0.5x, drawdown limits only | $10,615 | 6.1% | $1,192 | -$512 | $65 | 10.7% | 48.5% | 23 | 12 |
| 0.5x, drawdown limits and volatility sizing | $11,100 | 11.0% | $877 | $266 | $42 | 7.7% | 34.5% | 22 | 12 |
| 1x, drawdown limits only | $8,492 | -15.1% | $503 | -$1,944 | $66 | 19.4% | 22.0% | 14 | 5 |
| 1x, drawdown limits and volatility sizing | $11,100 | 11.0% | $877 | $266 | $42 | 7.7% | 34.5% | 22 | 12 |
| 2x, drawdown limits only | $8,367 | -16.3% | $227 | -$1,718 | $142 | 17.2% | 9.8% | 10 | 4 |
| 3x, drawdown limits only | $9,949 | -0.5% | $193 | $12 | $256 | 15.4% | 7.2% | 10 | 4 |
| 1x, both limits, plus 0.30% slippage | $10,798 | 8.0% | $861 | $254 | $318 | 8.2% | 34.6% | 22 | 12 |
| 1x, both limits, only coins over $1M/day | $10,808 | 8.1% | $1,270 | -$416 | $45 | 6.8% | 50.3% | 24 | 10 |

### Hedged rule, 180 days

| Leverage and variant | Final value | Return | Funding | Price | Fees | Max drawdown | Avg daily APY | Trades | Won |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.2x | $12,769 | 27.7% | $1,885 | $922 | $37 | 13.1% | 33.8% | 44 | 27 |
| 0.5x | $17,690 | 76.9% | $5,504 | $2,292 | $106 | 30.4% | 83.8% | 44 | 27 |
| 1x | $27,511 | 175.1% | $13,426 | $4,333 | $249 | 54.0% | 166.1% | 44 | 27 |
| 2x | $0 | -100.0% | $609 | -$10,544 | $65 | 100.0% | 50.2% | 7 | 4 |
| 3x | $0 | -100.0% | $848 | -$10,746 | $102 | 100.0% | 78.5% | 6 | 3 |
| 1x, no fees | $27,956 | 179.6% | $13,558 | $4,398 | $0 | 54.0% | 166.0% | 44 | 27 |
| 1x, plus 0.30% slippage per fill | $24,712 | 147.1% | $12,588 | $3,926 | $1,802 | 54.4% | 166.5% | 44 | 26 |
| 1x, only coins trading over $1M/day | $7,747 | -22.5% | $5,577 | -$7,689 | $142 | 58.5% | 170.1% | 50 | 23 |
| 1x, wait in cash after an early exit | $0 | -100.0% | $256 | -$10,226 | $30 | 100.0% | 30.7% | 7 | 3 |
| 1x, milder liquidation | $27,511 | 175.1% | $13,426 | $4,333 | $249 | 54.0% | 166.1% | 44 | 27 |
| 2x, no fees | $0 | -100.0% | $611 | -$10,611 | $0 | 100.0% | 50.2% | 7 | 4 |
| 2x, plus 0.30% slippage per fill | $0 | -100.0% | $595 | -$10,102 | $492 | 100.0% | 50.4% | 7 | 4 |
| 2x, only coins trading over $1M/day | $0 | -100.0% | $3,246 | -$13,165 | $81 | 100.0% | 307.6% | 12 | 4 |
| 2x, wait in cash after an early exit | $0 | -100.0% | $433 | -$10,370 | $63 | 100.0% | 51.1% | 7 | 3 |
| 2x, milder liquidation | $7,071 | -29.3% | $5,845 | -$8,621 | $153 | 94.2% | 316.8% | 45 | 24 |
| 0.5x, drawdown limits only | $9,613 | -3.9% | $139 | -$499 | $28 | 19.4% | 2.6% | 10 | 5 |
| 0.5x, drawdown limits and volatility sizing | $11,605 | 16.1% | $1,616 | $53 | $64 | 11.9% | 30.7% | 45 | 27 |
| 1x, drawdown limits only | $10,635 | 6.3% | $438 | $357 | $160 | 16.5% | 7.8% | 22 | 12 |
| 1x, drawdown limits and volatility sizing | $11,814 | 18.1% | $1,910 | -$12 | $83 | 11.9% | 36.1% | 46 | 27 |
| 2x, drawdown limits only | $8,694 | -13.1% | $42 | -$1,277 | $70 | 17.8% | 0.8% | 6 | 1 |
| 3x, drawdown limits only | $19,933 | 99.3% | $269 | $10,179 | $515 | 18.7% | 4.2% | 17 | 10 |
| 1x, both limits, plus 0.30% slippage | $11,138 | 11.4% | $1,696 | -$70 | $488 | 12.3% | 32.9% | 45 | 26 |
| 1x, both limits, only coins over $1M/day | $8,986 | -10.1% | $1,097 | -$2,044 | $67 | 15.7% | 24.5% | 50 | 23 |

### Hedged rule, 90 days

| Leverage and variant | Final value | Return | Funding | Price | Fees | Max drawdown | Avg daily APY | Trades | Won |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.2x | $11,281 | 12.8% | $893 | $407 | $19 | 5.9% | 34.6% | 24 | 16 |
| 0.5x | $13,422 | 34.2% | $2,370 | $1,101 | $48 | 13.4% | 85.8% | 24 | 16 |
| 1x | $17,624 | 76.2% | $5,268 | $2,456 | $99 | 23.3% | 169.1% | 24 | 16 |
| 2x | $28,639 | 186.4% | $13,151 | $5,704 | $216 | 36.8% | 329.4% | 24 | 16 |
| 3x | $0 | -100.0% | $281 | -$10,237 | $43 | 100.0% | 75.5% | 4 | 2 |
| 1x, no fees | $17,784 | 77.8% | $5,302 | $2,482 | $0 | 23.3% | 169.0% | 24 | 16 |
| 1x, plus 0.30% slippage per fill | $16,595 | 66.0% | $5,044 | $2,289 | $738 | 23.3% | 169.4% | 24 | 15 |
| 1x, only coins trading over $1M/day | $15,985 | 59.8% | $5,969 | $163 | $147 | 29.4% | 194.9% | 26 | 15 |
| 1x, wait in cash after an early exit | $16,060 | 60.6% | $4,100 | $2,070 | $110 | 22.9% | 130.8% | 18 | 11 |
| 1x, milder liquidation | $17,624 | 76.2% | $5,268 | $2,456 | $99 | 23.3% | 169.1% | 24 | 16 |
| 2x, no fees | $29,147 | 191.5% | $13,332 | $5,815 | $0 | 36.8% | 329.2% | 24 | 16 |
| 2x, plus 0.30% slippage per fill | $25,459 | 154.6% | $12,009 | $4,998 | $1,548 | 37.1% | 330.8% | 24 | 15 |
| 2x, only coins trading over $1M/day | $18,724 | 87.2% | $11,464 | -$2,434 | $306 | 53.4% | 371.5% | 26 | 15 |
| 2x, wait in cash after an early exit | $24,034 | 140.3% | $10,121 | $4,145 | $232 | 37.1% | 258.3% | 18 | 11 |
| 2x, milder liquidation | $28,639 | 186.4% | $13,151 | $5,704 | $216 | 36.8% | 329.4% | 24 | 16 |
| 0.5x, drawdown limits only | $12,287 | 22.9% | $1,963 | $399 | $75 | 10.2% | 75.7% | 28 | 17 |
| 0.5x, drawdown limits and volatility sizing | $10,528 | 5.3% | $1,022 | -$447 | $47 | 9.5% | 41.9% | 25 | 16 |
| 1x, drawdown limits only | $14,154 | 41.5% | $2,942 | $1,420 | $209 | 14.9% | 104.5% | 35 | 19 |
| 1x, drawdown limits and volatility sizing | $11,051 | 10.5% | $1,123 | -$10 | $62 | 10.1% | 45.0% | 26 | 17 |
| 2x, drawdown limits only | $9,228 | -7.7% | $154 | -$806 | $119 | 15.6% | 6.0% | 8 | 4 |
| 3x, drawdown limits only | $8,895 | -11.0% | $144 | -$1,106 | $142 | 12.7% | 6.1% | 7 | 2 |
| 1x, both limits, plus 0.30% slippage | $10,597 | 6.0% | $1,094 | -$30 | $467 | 11.0% | 45.1% | 26 | 16 |
| 1x, both limits, only coins over $1M/day | $11,137 | 11.4% | $1,240 | -$54 | $49 | 11.5% | 47.7% | 26 | 15 |

## Appendix B: keeper settings, one changed at a time

The daily limit also sets position size, so changing it changes both. Differences of a few points are within the noise of the start date.

### 180 days

| Keeper setting | Return | Max drawdown | Funding | Price | Costs | Pairs | In cash | Intraday stops | Daily stops | Total stops |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Default settings | -17.5% | 20% | $357 | -$2,031 | $73 | 114 | 45% | 0 | 0 | 4 |
| Decides once a day, not hourly | -16.3% | 20% | $450 | -$2,018 | $64 | 123 | 0% | 1 | 0 | 0 |
| One pair, not five | -7.0% | 20% | $344 | -$963 | $76 | 18 | 74% | 0 | 0 | 1 |
| Orders through Pear, chase limit | -10.4% | 18% | $889 | -$1,467 | $461 | 187 | 0% | 1 | 0 | 0 |
| Orders through Pear, all taker | -17.6% | 20% | $249 | -$1,678 | $335 | 59 | 62% | 1 | 0 | 5 |
| Restarted 7 days after a halt | -26.9% | 30% | $824 | -$3,378 | $141 | 234 | 4% | 0 | 0 | 4 |
| Intraday limit 3% | -17.2% | 20% | $491 | -$2,116 | $92 | 149 | 32% | 3 | 0 | 5 |
| Intraday limit 4% | -15.4% | 19% | $733 | -$2,160 | $118 | 247 | 0% | 1 | 0 | 0 |
| Intraday limit 6% | -17.5% | 20% | $357 | -$2,031 | $73 | 114 | 45% | 0 | 0 | 4 |
| Daily limit 6% | -17.3% | 20% | $657 | -$2,270 | $112 | 224 | 7% | 0 | 0 | 5 |
| Daily limit 10% | -17.2% | 20% | $358 | -$2,006 | $73 | 114 | 45% | 0 | 0 | 4 |
| Total limit 15% | -12.4% | 15% | $267 | -$1,438 | $65 | 66 | 65% | 0 | 0 | 5 |
| Total limit 25% | -19.6% | 23% | $699 | -$2,543 | $113 | 242 | 0% | 0 | 0 | 0 |
| Leverage 0.5x | -12.4% | 14% | $489 | -$1,647 | $79 | 251 | 0% | 0 | 0 | 0 |
| Leverage 2x | -14.3% | 20% | $478 | -$1,789 | $118 | 67 | 63% | 1 | 0 | 5 |
| Volume from $1M a day | -1.6% | 18% | $1,713 | -$1,641 | $237 | 333 | 0% | 2 | 0 | 0 |
| Volume from $20M a day | 7.8% | 7% | $171 | $646 | $41 | 53 | 33% | 0 | 0 | 0 |
| No intraday or total limit | -31.7% | 35% | $1,140 | -$4,139 | $167 | 244 | 0% | 0 | 0 | 0 |

### 90 days

| Keeper setting | Return | Max drawdown | Funding | Price | Costs | Pairs | In cash | Intraday stops | Daily stops | Total stops |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Default settings | -6.2% | 18% | $825 | -$1,333 | $117 | 155 | 0% | 0 | 0 | 0 |
| Decides once a day, not hourly | 0.1% | 11% | $570 | -$495 | $62 | 70 | 0% | 0 | 0 | 0 |
| One pair, not five | -9.6% | 20% | $743 | -$1,573 | $127 | 34 | 42% | 1 | 0 | 1 |
| Orders through Pear, chase limit | 4.8% | 15% | $940 | -$95 | $366 | 104 | 0% | 1 | 0 | 0 |
| Orders through Pear, all taker | -2.0% | 16% | $929 | -$330 | $798 | 126 | 0% | 0 | 0 | 0 |
| Restarted 7 days after a halt | -6.2% | 18% | $825 | -$1,333 | $117 | 155 | 0% | 0 | 0 | 0 |
| Intraday limit 3% | -2.1% | 13% | $857 | -$924 | $145 | 155 | 0% | 5 | 0 | 0 |
| Intraday limit 4% | -9.4% | 16% | $695 | -$1,522 | $118 | 147 | 0% | 3 | 0 | 0 |
| Intraday limit 6% | -6.2% | 18% | $825 | -$1,333 | $117 | 155 | 0% | 0 | 0 | 0 |
| Daily limit 6% | -5.7% | 17% | $801 | -$1,249 | $120 | 152 | 0% | 0 | 0 | 0 |
| Daily limit 10% | -6.9% | 18% | $837 | -$1,406 | $117 | 155 | 0% | 0 | 0 | 0 |
| Total limit 15% | -4.1% | 15% | $808 | -$1,102 | $120 | 147 | 7% | 0 | 0 | 5 |
| Total limit 25% | -6.2% | 18% | $825 | -$1,333 | $117 | 155 | 0% | 0 | 0 | 0 |
| Leverage 0.5x | -3.4% | 11% | $485 | -$754 | $68 | 156 | 0% | 0 | 0 | 0 |
| Leverage 2x | 4.3% | 17% | $1,224 | -$540 | $252 | 151 | 0% | 4 | 0 | 0 |
| Volume from $1M a day | -9.7% | 18% | $806 | -$1,685 | $95 | 176 | 0% | 1 | 0 | 0 |
| Volume from $20M a day | 1.1% | 5% | $108 | $21 | $21 | 29 | 16% | 0 | 0 | 0 |
| No intraday or total limit | -10.8% | 22% | $957 | -$1,902 | $137 | 157 | 0% | 0 | 0 | 0 |

## Appendix C: hedged rule charts

Account value, in dollars.

![Account value by day under the hedged rule at four leverages, 180 and 90 days](report_images/hedged_equity.png)

Funding collected each day as a share of equity, times 365, at 1x leverage.

![Daily annualized funding yield under the hedged rule at 1x, 180 and 90 days](report_images/hedged_apy.png)

## Appendix D: trade logs

Times are UTC; a date alone means midnight. Costs are fees for the original rule, and fees plus slippage for the keeper. Entry and exit prices, daily figures and the variants not shown here are in the CSV files in results/.

### Keeper, 180 days

114 trades, 50 profitable. Final value $8,253.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | AVAX | SPX | funding gone | 2026-07-04 | 2026-07-06 10:00 | 2.4 | 16.4% | 0.51 | $1,000 | $0.10 | $20.83 | $2.15 | $18.78 |
| 2 | TRUMP | FARTCOIN | better pair | 2026-07-04 | 2026-07-07 | 3 | 47.4% | 0.39 | $1,000 | $2.23 | $1.56 | $0.58 | $3.21 |
| 3 | XRP | ZRO | funding gone | 2026-07-04 | 2026-07-09 06:00 | 5.3 | 18.8% | 0.61 | $1,000 | $5.13 | -$70.49 | $0.60 | -$65.97 |
| 4 | PENGU | FARTCOIN | no longer qualifies | 2026-07-09 07:00 | 2026-07-10 01:00 | 0.8 | 12.6% | 0.74 | $1,017 | $0.11 | -$0.87 | $1.41 | -$2.18 |
| 5 | BLUR | MON | no longer qualifies | 2026-07-07 01:00 | 2026-07-11 01:00 | 4 | 39.0% | 0.76 | $992 | $67.18 | -$45.90 | $1.59 | $19.69 |
| 6 | kPEPE | XMR | funding gone | 2026-07-04 | 2026-07-12 15:00 | 8.6 | 21.4% | 0.45 | $1,000 | $4.18 | -$4.24 | $0.60 | -$0.66 |
| 7 | ADA | GRASS | no longer qualifies | 2026-07-04 | 2026-07-13 | 9 | 33.1% | 0.58 | $1,000 | $5.66 | $181.44 | $0.69 | $186.41 |
| 8 | BCH | ETHFI | funding gone | 2026-07-06 11:00 | 2026-07-13 15:00 | 7.2 | 9.8% | 0.38 | $1,007 | $3.40 | $38.80 | $0.60 | $41.60 |
| 9 | AVAX | XMR | better pair | 2026-07-13 03:00 | 2026-07-14 18:00 | 1.6 | 13.8% | 0.60 | $1,023 | $0.08 | $22.47 | $0.62 | $21.93 |
| 10 | TIA | FARTCOIN | better pair | 2026-07-10 02:00 | 2026-07-16 10:00 | 6.3 | 15.5% | 0.53 | $1,031 | $1.26 | -$11.34 | $0.61 | -$10.69 |
| 11 | ETH | ZRO | better pair | 2026-07-11 02:00 | 2026-07-16 13:00 | 5.5 | 14.8% | 0.59 | $1,027 | $1.12 | $206.54 | $1.46 | $206.20 |
| 12 | ADA | NEAR | better pair | 2026-07-13 23:00 | 2026-07-17 | 3 | 9.2% | 0.48 | $1,031 | $1.10 | -$10.24 | $0.63 | -$9.78 |
| 13 | BCH | ZRO | no longer qualifies | 2026-07-16 14:00 | 2026-07-19 | 2.4 | 21.3% | 0.39 | $1,030 | $1.55 | $7.81 | $0.61 | $8.74 |
| 14 | TRX | BNB | funding gone | 2026-07-16 11:00 | 2026-07-19 15:00 | 3.2 | 18.5% | 0.51 | $1,031 | $3.01 | $25.82 | $0.62 | $28.22 |
| 15 | CRV | XMR | no longer qualifies | 2026-07-14 19:00 | 2026-07-20 | 5.2 | 20.2% | 0.33 | $1,032 | $5.81 | -$82.90 | $0.62 | -$77.71 |
| 16 | kBONK | kPEPE | funding gone | 2026-07-17 01:00 | 2026-07-20 10:00 | 3.4 | 21.8% | 0.81 | $1,035 | $5.91 | -$162.01 | $0.61 | -$156.70 |
| 17 | TRUMP | BTC | funding gone | 2026-07-12 16:00 | 2026-07-21 11:00 | 8.8 | 16.6% | 0.33 | $1,027 | $5.74 | -$28.32 | $0.62 | -$23.20 |
| 18 | ACE | kBONK | funding gone | 2026-07-21 | 2026-07-22 06:00 | 1.3 | 31.5% | 0.58 | $1,027 | $2.64 | -$103.97 | $0.66 | -$101.99 |
| 19 | XRP | XMR | better pair | 2026-07-20 01:00 | 2026-07-24 14:00 | 4.5 | 22.6% | 0.48 | $1,016 | $1.73 | -$57.58 | $0.62 | -$56.47 |
| 20 | kBONK | kPEPE | funding gone | 2026-07-22 07:00 | 2026-07-24 23:00 | 2.7 | 9.5% | 0.67 | $1,021 | $0.88 | $9.06 | $1.38 | $8.56 |
| 21 | PENGU | XMR | no longer qualifies | 2026-07-24 15:00 | 2026-07-25 | 0.4 | 23.8% | 0.41 | $1,015 | $0.23 | -$21.42 | $0.61 | -$21.80 |
| 22 | BNB | ZRO | no longer qualifies | 2026-07-21 | 2026-07-27 | 6 | 13.6% | 0.38 | $1,027 | $4.71 | -$92.73 | $0.63 | -$88.66 |
| 23 | MORPHO | LIT | no longer qualifies | 2026-07-26 | 2026-07-28 | 2 | 12.9% | 0.35 | $1,002 | $1.40 | -$50.24 | $0.60 | -$49.45 |
| 24 | ADA | ZEC | funding gone | 2026-07-19 10:00 | 2026-07-29 23:00 | 10.5 | 10.2% | 0.56 | $1,019 | $4.08 | $154.61 | $0.58 | $158.11 |
| 25 | AERO | ZRO | no longer qualifies | 2026-07-28 01:00 | 2026-07-30 | 2 | 21.9% | 0.39 | $994 | $0.37 | $64.03 | $0.57 | $63.83 |
| 26 | INJ | XMR | funding gone | 2026-07-25 18:00 | 2026-07-30 08:00 | 4.6 | 9.1% | 0.38 | $1,001 | $3.14 | -$23.82 | $0.59 | -$21.27 |
| 27 | TRUMP | VVV | no longer qualifies | 2026-07-21 14:00 | 2026-07-31 | 9.4 | 9.4% | 0.31 | $1,018 | $5.35 | -$44.92 | $0.59 | -$40.16 |
| 28 | VIRTUAL | FARTCOIN | no longer qualifies | 2026-07-27 12:00 | 2026-07-31 | 3.5 | 12.1% | 0.48 | $988 | $0.99 | $16.84 | $0.58 | $17.26 |
| 29 | TRX | BTC | no longer qualifies | 2026-07-30 | 2026-07-31 | 1 | 10.8% | 0.61 | $1,001 | $0.05 | -$3.57 | $0.60 | -$4.12 |
| 30 | AAVE | ZRO | funding gone | 2026-07-30 01:00 | 2026-07-31 03:00 | 1.1 | 17.6% | 0.37 | $1,003 | $0.02 | $79.40 | $0.61 | $78.81 |
| 31 | AAVE | ZRO | funding gone | 2026-08-01 04:00 | 2026-08-02 02:00 | 0.9 | 10.1% | 0.36 | $1,010 | -$0.10 | $17.82 | $0.60 | $17.13 |
| 32 | PENGU | FARTCOIN | no longer qualifies | 2026-08-01 | 2026-08-05 | 4 | 11.0% | 0.81 | $1,013 | $2.29 | -$95.71 | $1.45 | -$94.88 |
| 33 | SKR | PAXG | no longer qualifies | 2026-08-06 | 2026-08-07 | 1 | 33.5% | 0.58 | $1,016 | $4.22 | -$84.59 | $0.60 | -$80.97 |
| 34 | JUP | FARTCOIN | no longer qualifies | 2026-08-05 19:00 | 2026-08-10 | 4.2 | 9.0% | 0.43 | $1,017 | $6.08 | -$29.55 | $0.60 | -$24.06 |
| 35 | JUP | VVV | better pair | 2026-08-12 | 2026-08-14 04:00 | 2.2 | 20.5% | 0.42 | $1,008 | $0.45 | -$96.88 | $0.61 | -$97.04 |
| 36 | BTC | XMR | better pair | 2026-08-10 01:00 | 2026-08-15 | 5 | 9.0% | 0.31 | $1,007 | $6.44 | -$37.53 | $0.60 | -$31.69 |
| 37 | ADA | TAO | better pair | 2026-08-01 06:00 | 2026-08-16 | 14.8 | 9.3% | 0.61 | $1,006 | $5.67 | $67.55 | $0.63 | $72.59 |
| 38 | PENGU | FARTCOIN | no longer qualifies | 2026-08-11 07:00 | 2026-08-16 | 4.7 | 9.4% | 0.70 | $1,005 | $2.10 | -$131.74 | $0.60 | -$130.25 |
| 39 | AVNT | VVV | no longer qualifies | 2026-08-14 05:00 | 2026-08-16 | 1.8 | 22.7% | 0.31 | $987 | $2.71 | -$52.10 | $0.58 | -$49.97 |
| 40 | 2Z | DOGE | no longer qualifies | 2026-08-15 01:00 | 2026-08-16 | 1 | 25.1% | 0.38 | $987 | $2.57 | -$51.86 | $1.37 | -$50.66 |
| 41 | NIL | XMR | no longer qualifies | 2026-08-16 01:00 | 2026-08-18 | 2 | 51.1% | 0.35 | $970 | $3.44 | $18.81 | $0.59 | $21.66 |
| 42 | DOT | FARTCOIN | no longer qualifies | 2026-08-16 01:00 | 2026-08-18 | 2 | 11.7% | 0.66 | $970 | $1.13 | -$7.94 | $0.58 | -$7.40 |
| 43 | TRUMP | NEAR | better pair | 2026-08-13 18:00 | 2026-08-20 01:00 | 6.3 | 9.0% | 0.42 | $986 | $4.01 | $214.03 | $1.41 | $216.63 |
| 44 | ADA | XPL | better pair | 2026-08-17 | 2026-08-20 01:00 | 3 | 10.8% | 0.44 | $972 | $0.96 | -$15.13 | $0.60 | -$14.78 |
| 45 | AVAX | TAO | better pair | 2026-08-19 12:00 | 2026-08-22 | 2.5 | 9.1% | 0.44 | $968 | $1.85 | $41.57 | $0.64 | $42.77 |
| 46 | INJ | HYPE | better pair | 2026-08-20 02:00 | 2026-08-22 04:00 | 2.1 | 19.8% | 0.66 | $982 | $0.68 | -$54.88 | $0.64 | -$54.83 |
| 47 | BNB | FARTCOIN | better pair | 2026-08-18 02:00 | 2026-08-22 08:00 | 4.3 | 9.6% | 0.38 | $966 | $3.60 | -$156.11 | $0.65 | -$153.17 |
| 48 | PENGU | VVV | better pair | 2026-08-20 02:00 | 2026-08-22 10:00 | 2.3 | 12.9% | 0.48 | $982 | $2.67 | $187.09 | $0.65 | $189.12 |
| 49 | RSR | FARTCOIN | no longer qualifies | 2026-08-22 09:00 | 2026-08-23 | 0.6 | 21.9% | 0.84 | $987 | $1.16 | $44.90 | $0.58 | $45.49 |
| 50 | ZORA | kPEPE | better pair | 2026-08-22 01:00 | 2026-08-23 18:00 | 1.7 | 22.2% | 0.94 | $1,001 | $0.82 | $80.42 | $0.61 | $80.63 |
| 51 | FIL | NEAR | no longer qualifies | 2026-08-23 01:00 | 2026-08-24 | 1 | 16.6% | 0.80 | $995 | $0.85 | -$60.78 | $1.39 | -$61.32 |
| 52 | APT | TAO | better pair | 2026-08-22 05:00 | 2026-08-25 03:00 | 2.9 | 16.7% | 0.78 | $980 | $1.68 | -$100.20 | $0.57 | -$99.08 |
| 53 | POL | VVV | better pair | 2026-08-23 19:00 | 2026-08-26 04:00 | 2.4 | 24.1% | 0.59 | $963 | $1.39 | $131.41 | $0.60 | $132.20 |
| 54 | INJ | PURR | better pair | 2026-08-22 11:00 | 2026-08-26 07:00 | 3.8 | 35.9% | 0.66 | $985 | $6.07 | -$209.60 | $0.74 | -$204.27 |
| 55 | TRUMP | ZRO | better pair | 2026-08-26 08:00 | 2026-08-28 01:00 | 1.7 | 24.5% | 0.65 | $972 | $0.73 | $204.47 | $0.61 | $204.59 |
| 56 | APT | PENDLE | no longer qualifies | 2026-08-25 04:00 | 2026-08-30 | 4.8 | 13.0% | 0.75 | $982 | $2.58 | -$70.87 | $0.57 | -$68.86 |
| 57 | ADA | FARTCOIN | better pair | 2026-08-26 05:00 | 2026-09-01 01:00 | 5.8 | 16.3% | 0.58 | $971 | $3.64 | $74.61 | $0.56 | $77.69 |
| 58 | AVAX | TAO | better pair | 2026-08-28 02:00 | 2026-09-01 01:00 | 4 | 12.9% | 0.69 | $988 | $0.65 | $35.23 | $1.31 | $34.58 |
| 59 | ZORA | NEAR | no longer qualifies | 2026-09-01 02:00 | 2026-09-03 | 1.9 | 63.0% | 0.59 | $974 | $3.88 | -$126.63 | $0.56 | -$123.30 |
| 60 | 0G | CRV | no longer qualifies | 2026-09-01 02:00 | 2026-09-03 | 1.9 | 14.6% | 0.58 | $974 | $5.20 | -$273.68 | $0.61 | -$269.08 |
| 61 | PAXG | XMR | no longer qualifies | 2026-08-18 10:00 | 2026-09-06 01:00 | 18.6 | 13.4% | 0.43 | $968 | $29.81 | -$300.39 | $1.34 | -$271.92 |
| 62 | AVAX | NEAR | better pair | 2026-09-03 01:00 | 2026-09-08 | 5 | 10.3% | 0.79 | $938 | $0.80 | -$99.14 | $0.61 | -$98.95 |
| 63 | TRUMP | ZEC | better pair | 2026-08-30 01:00 | 2026-09-08 14:00 | 9.5 | 19.0% | 0.59 | $993 | $2.80 | -$488.03 | $0.63 | -$485.86 |
| 64 | CAKE | XMR | no longer qualifies | 2026-09-06 02:00 | 2026-09-10 | 3.9 | 44.6% | 0.33 | $442 | $1.37 | $32.41 | $0.26 | $33.52 |
| 65 | ADA | ONDO | better pair | 2026-09-10 01:00 | 2026-09-11 08:00 | 1.3 | 13.4% | 0.81 | $435 | $0.13 | $2.11 | $0.26 | $1.98 |
| 66 | SOPH | ICP | no longer qualifies | 2026-09-08 15:00 | 2026-09-12 | 3.4 | 71.7% | 0.55 | $437 | $7.87 | -$152.00 | $0.23 | -$144.35 |
| 67 | TRX | GRAM | no longer qualifies | 2026-08-24 01:00 | 2026-09-13 | 20 | 11.7% | 0.57 | $966 | $15.68 | $38.36 | $1.32 | $52.72 |
| 68 | TRUMP | ZRO | no longer qualifies | 2026-09-11 09:00 | 2026-09-13 | 1.6 | 24.4% | 0.61 | $434 | $0.62 | $4.87 | $0.60 | $4.90 |
| 69 | BTC | TAO | funding gone | 2026-09-13 14:00 | 2026-09-14 13:00 | 1 | 9.2% | 0.67 | $435 | -$0.01 | $8.23 | $0.61 | $7.61 |
| 70 | SOL | FARTCOIN | funding gone | 2026-09-03 02:00 | 2026-09-19 01:00 | 16 | 10.6% | 0.68 | $937 | $5.22 | $71.66 | $0.59 | $76.29 |
| 71 | ADA | ETHFI | better pair | 2026-09-14 | 2026-09-19 01:00 | 5 | 9.4% | 0.63 | $436 | $0.97 | -$18.33 | $0.28 | -$17.64 |
| 72 | OP | MEGA | better pair | 2026-09-19 02:00 | 2026-09-21 04:00 | 2.1 | 12.4% | 0.74 | $429 | $0.47 | -$10.48 | $0.62 | -$10.63 |
| 73 | AVAX | ONDO | better pair | 2026-09-12 01:00 | 2026-09-22 | 10 | 9.9% | 0.85 | $436 | $1.95 | $85.93 | $0.31 | $87.57 |
| 74 | TRUMP | ZRO | better pair | 2026-09-15 20:00 | 2026-09-22 02:00 | 6.3 | 9.8% | 0.59 | $436 | $1.33 | -$22.42 | $0.28 | -$21.38 |
| 75 | DOT | VVV | better pair | 2026-09-08 01:00 | 2026-09-22 19:00 | 14.8 | 28.2% | 0.32 | $442 | $5.47 | -$288.08 | $0.32 | -$282.93 |
| 76 | TRX | SUI | better pair | 2026-09-21 05:00 | 2026-09-22 21:00 | 1.7 | 18.5% | 0.42 | $431 | $0.51 | -$36.71 | $0.26 | -$36.47 |
| 77 | TRUMP | GRASS | better pair | 2026-09-22 20:00 | 2026-09-23 02:00 | 0.3 | 31.3% | 0.54 | $432 | -$0.08 | -$22.56 | $0.63 | -$23.27 |
| 78 | SOL | GRASS | better pair | 2026-09-23 03:00 | 2026-09-23 04:00 | 0 | 19.0% | 0.61 | $429 | $0.01 | $3.51 | $0.26 | $3.26 |
| 79 | ADA | XMR | better pair | 2026-09-19 02:00 | 2026-09-24 | 4.9 | 30.4% | 0.32 | $429 | $2.62 | $37.86 | $0.26 | $40.22 |
| 80 | MINA | RENDER | no longer qualifies | 2026-09-22 01:00 | 2026-09-24 | 2 | 71.8% | 0.41 | $429 | $1.93 | $80.52 | $0.26 | $82.19 |
| 81 | ZETA | TAO | no longer qualifies | 2026-09-22 03:00 | 2026-09-24 | 1.9 | 31.5% | 0.81 | $430 | $0.72 | -$54.23 | $0.24 | -$53.75 |
| 82 | ADA | SKY | better pair | 2026-09-24 01:00 | 2026-09-24 14:00 | 0.5 | 17.2% | 0.46 | $431 | $0.03 | -$8.34 | $0.61 | -$8.91 |
| 83 | OP | PURR | better pair | 2026-09-23 05:00 | 2026-09-26 | 2.8 | 39.9% | 0.62 | $430 | $1.61 | $95.78 | $0.25 | $97.14 |
| 84 | TRUMP | XMR | better pair | 2026-09-24 01:00 | 2026-09-26 05:00 | 2.2 | 52.8% | 0.47 | $431 | $0.63 | $40.17 | $0.26 | $40.54 |
| 85 | ADA | ONDO | better pair | 2026-09-24 15:00 | 2026-09-26 13:00 | 1.9 | 13.9% | 0.79 | $433 | $0.68 | -$20.88 | $0.27 | -$20.47 |
| 86 | TRUMP | XLM | better pair | 2026-09-26 06:00 | 2026-09-27 01:00 | 0.8 | 16.3% | 0.71 | $430 | $0.08 | $0.93 | $0.26 | $0.75 |
| 87 | ADA | MON | better pair | 2026-09-26 14:00 | 2026-09-27 01:00 | 0.5 | 10.5% | 0.78 | $430 | $0.21 | -$7.72 | $0.60 | -$8.11 |
| 88 | 2Z | RUNE | funding gone | 2026-09-27 02:00 | 2026-09-28 10:00 | 1.3 | 49.2% | 0.80 | $426 | $1.53 | $9.98 | $0.24 | $11.27 |
| 89 | TRUMP | VIRTUAL | better pair | 2026-09-27 02:00 | 2026-09-30 05:00 | 3.1 | 15.3% | 0.84 | $426 | $0.53 | -$9.75 | $0.25 | -$9.47 |
| 90 | TRX | GRAM | better pair | 2026-09-22 22:00 | 2026-10-01 | 8.1 | 21.4% | 0.45 | $432 | $5.18 | -$18.65 | $0.61 | -$14.08 |
| 91 | SOL | GRASS | better pair | 2026-09-26 01:00 | 2026-10-01 20:00 | 5.8 | 22.5% | 0.54 | $432 | $2.26 | -$177.38 | $0.28 | -$175.40 |
| 92 | BERA | MON | better pair | 2026-10-01 01:00 | 2026-10-02 10:00 | 1.4 | 23.3% | 0.45 | $424 | $0.17 | -$48.00 | $0.57 | -$48.40 |
| 93 | TRUMP | kBONK | better pair | 2026-09-30 06:00 | 2026-10-03 | 2.8 | 17.8% | 0.74 | $422 | $0.32 | $32.42 | $0.25 | $32.49 |
| 94 | SAND | GALA | no longer qualifies | 2026-10-03 01:00 | 2026-10-04 | 1 | 50.8% | 0.76 | $417 | $11.01 | $84.70 | $0.26 | $95.46 |
| 95 | 2Z | FARTCOIN | no longer qualifies | 2026-10-02 11:00 | 2026-10-05 | 2.5 | 27.1% | 0.34 | $420 | $9.30 | -$91.60 | $0.24 | -$82.54 |
| 96 | DOT | AERO | better pair | 2026-09-24 01:00 | 2026-10-06 | 12 | 16.4% | 0.54 | $431 | $4.88 | -$59.91 | $0.28 | -$55.31 |
| 97 | LINK | SYRUP | no longer qualifies | 2026-10-04 01:00 | 2026-10-06 | 2 | 10.2% | 0.70 | $420 | $0.69 | $1.09 | $0.25 | $1.53 |
| 98 | TRX | ETH | no longer qualifies | 2026-10-01 21:00 | 2026-10-06 01:00 | 4.2 | 18.9% | 0.50 | $421 | $1.74 | -$3.17 | $0.93 | -$2.36 |
| 99 | PENGU | FARTCOIN | funding gone | 2026-10-06 02:00 | 2026-10-07 01:00 | 1 | 10.1% | 0.81 | $421 | -$0.02 | $7.14 | $0.58 | $6.53 |
| 100 | ADA | SKY | better pair | 2026-09-28 11:00 | 2026-10-07 19:00 | 9.3 | 18.7% | 0.46 | $427 | $2.25 | $20.97 | $0.26 | $22.96 |
| 101 | SOL | XMR | better pair | 2026-10-05 01:00 | 2026-10-08 16:00 | 3.6 | 11.4% | 0.65 | $418 | $0.62 | -$45.06 | $0.54 | -$44.99 |
| 102 | HYPE | MON | better pair | 2026-10-06 03:00 | 2026-10-08 18:00 | 2.6 | 11.3% | 0.50 | $421 | $0.16 | $39.63 | $0.23 | $39.56 |
| 103 | TRUMP | CHIP | funding gone | 2026-10-06 01:00 | 2026-10-09 16:00 | 3.6 | 11.9% | 0.74 | $422 | $0.45 | -$7.58 | $0.24 | -$7.37 |
| 104 | BNB | SYRUP | no longer qualifies | 2026-10-09 17:00 | 2026-10-10 | 0.3 | 13.6% | 0.44 | $424 | $0.03 | $1.82 | $0.25 | $1.60 |
| 105 | ADA | XMR | funding gone | 2026-10-08 17:00 | 2026-10-10 14:00 | 1.9 | 18.9% | 0.54 | $424 | $0.22 | $50.88 | $0.26 | $50.83 |
| 106 | ARB | SPX | no longer qualifies | 2026-10-07 02:00 | 2026-10-11 | 3.9 | 9.3% | 0.45 | $422 | $0.69 | $35.87 | $0.25 | $36.31 |
| 107 | ATOM | FARTCOIN | better pair | 2026-10-10 02:00 | 2026-10-11 | 0.9 | 9.2% | 0.47 | $426 | $0.10 | -$14.37 | $0.25 | -$14.52 |
| 108 | JUP | XMR | funding gone | 2026-10-10 15:00 | 2026-10-11 17:00 | 1.1 | 15.0% | 0.32 | $424 | -$0.02 | $5.19 | $0.61 | $4.55 |
| 109 | TRX | VVV | no longer qualifies | 2026-10-08 19:00 | 2026-10-12 | 3.2 | 32.0% | 0.48 | $423 | $1.64 | -$41.07 | $0.26 | -$39.69 |
| 110 | MINA | UNI | no longer qualifies | 2026-10-11 01:00 | 2026-10-12 | 1 | 84.0% | 0.64 | $422 | $3.80 | -$14.24 | $0.25 | -$10.69 |
| 111 | MET | AERO | total limit | 2026-10-07 20:00 | 2026-10-12 03:00 | 4.3 | 23.7% | 0.34 | $424 | $7.19 | -$79.03 | $1.90 | -$73.73 |
| 112 | PENGU | USELESS | total limit | 2026-10-11 01:00 | 2026-10-12 03:00 | 1.1 | 9.7% | 0.76 | $422 | $0.24 | -$41.51 | $1.85 | -$43.12 |
| 113 | ADA | FARTCOIN | total limit | 2026-10-11 19:00 | 2026-10-12 03:00 | 0.3 | 9.4% | 0.73 | $420 | $0.08 | -$3.86 | $1.75 | -$5.53 |
| 114 | S | W | total limit | 2026-10-12 01:00 | 2026-10-12 03:00 | 0.1 | 11.6% | 0.60 | $418 | $0.30 | -$115.64 | $2.05 | -$117.39 |

### Keeper, 90 days

155 trades, 68 profitable. Final value $9,375.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | TRUMP | VIRTUAL | better pair | 2026-10-02 | 2026-10-02 16:00 | 0.7 | 14.9% | 0.77 | $1,000 | $0.07 | $7.24 | $0.61 | $6.70 |
| 2 | ADA | DOGE | better pair | 2026-10-02 | 2026-10-03 | 1 | 9.6% | 0.90 | $1,000 | $0.53 | $8.15 | $0.60 | $8.09 |
| 3 | HYPE | MON | better pair | 2026-10-02 | 2026-10-03 13:00 | 1.5 | 10.5% | 0.64 | $1,000 | $0.30 | $87.00 | $0.59 | $86.72 |
| 4 | SAND | GALA | no longer qualifies | 2026-10-03 01:00 | 2026-10-04 | 1 | 50.8% | 0.76 | $1,014 | $26.82 | $206.22 | $0.62 | $232.41 |
| 5 | 2Z | FARTCOIN | no longer qualifies | 2026-10-02 17:00 | 2026-10-05 | 2.3 | 46.2% | 0.34 | $1,002 | $26.91 | -$43.53 | $0.60 | -$17.22 |
| 6 | ADA | DOGE | better pair | 2026-10-03 14:00 | 2026-10-05 08:00 | 1.8 | 10.4% | 0.89 | $1,040 | $0.69 | $76.96 | $0.65 | $77.00 |
| 7 | LINK | SYRUP | no longer qualifies | 2026-10-04 01:00 | 2026-10-06 | 2 | 10.2% | 0.70 | $1,035 | $1.70 | $2.70 | $0.61 | $3.78 |
| 8 | TRX | ETH | no longer qualifies | 2026-10-02 | 2026-10-06 01:00 | 4 | 18.5% | 0.52 | $1,000 | $3.99 | $0.36 | $1.40 | $2.95 |
| 9 | ADA | CHIP | funding gone | 2026-10-06 01:00 | 2026-10-07 02:00 | 1 | 15.0% | 0.88 | $1,039 | -$0.02 | -$48.84 | $1.42 | -$50.27 |
| 10 | UNI | USELESS | better pair | 2026-10-02 | 2026-10-07 14:00 | 5.6 | 9.6% | 0.78 | $1,000 | $1.80 | -$3.24 | $0.57 | -$2.01 |
| 11 | ADA | SPX | better pair | 2026-10-07 03:00 | 2026-10-07 19:00 | 0.7 | 9.4% | 0.77 | $1,042 | $0.02 | $69.07 | $0.62 | $68.47 |
| 12 | SOL | XMR | better pair | 2026-10-05 01:00 | 2026-10-08 06:00 | 3.2 | 11.4% | 0.65 | $1,034 | $1.53 | -$76.98 | $1.46 | -$76.91 |
| 13 | HYPE | MON | better pair | 2026-10-06 03:00 | 2026-10-08 18:00 | 2.6 | 11.3% | 0.50 | $1,039 | $0.41 | $91.88 | $0.69 | $91.59 |
| 14 | TRUMP | FARTCOIN | better pair | 2026-10-05 09:00 | 2026-10-08 20:00 | 3.5 | 12.9% | 0.79 | $1,041 | $1.60 | $77.40 | $0.70 | $78.31 |
| 15 | HEMI | SPX | no longer qualifies | 2026-10-08 07:00 | 2026-10-09 | 0.7 | 24.1% | 0.41 | $1,067 | $0.06 | -$38.08 | $0.62 | -$38.64 |
| 16 | BNB | SYRUP | no longer qualifies | 2026-10-09 01:00 | 2026-10-10 | 1 | 12.0% | 0.44 | $1,044 | $0.45 | $2.09 | $0.63 | $1.91 |
| 17 | ADA | XMR | funding gone | 2026-10-08 19:00 | 2026-10-10 14:00 | 1.8 | 23.4% | 0.54 | $1,050 | $0.41 | $113.34 | $0.65 | $113.09 |
| 18 | ATOM | FARTCOIN | better pair | 2026-10-10 02:00 | 2026-10-11 | 0.9 | 9.2% | 0.47 | $1,066 | $0.25 | -$35.96 | $0.63 | -$36.35 |
| 19 | JUP | XMR | funding gone | 2026-10-10 15:00 | 2026-10-11 17:00 | 1.1 | 15.0% | 0.32 | $1,058 | -$0.06 | $12.94 | $1.51 | $11.36 |
| 20 | TRX | VVV | no longer qualifies | 2026-10-08 21:00 | 2026-10-12 | 3.1 | 31.8% | 0.48 | $1,051 | $3.91 | -$93.43 | $1.48 | -$90.99 |
| 21 | MINA | UNI | no longer qualifies | 2026-10-11 01:00 | 2026-10-12 | 1 | 84.0% | 0.64 | $1,050 | $9.44 | -$35.39 | $0.63 | -$26.58 |
| 22 | ADA | FARTCOIN | better pair | 2026-10-11 19:00 | 2026-10-13 01:00 | 1.3 | 9.4% | 0.73 | $1,042 | $0.41 | -$35.34 | $1.35 | -$36.28 |
| 23 | TRUMP | ONDO | better pair | 2026-10-12 03:00 | 2026-10-13 02:00 | 1 | 9.1% | 0.65 | $1,007 | $0.16 | $23.19 | $1.32 | $22.03 |
| 24 | S | W | funding gone | 2026-10-12 01:00 | 2026-10-13 05:00 | 1.2 | 11.6% | 0.60 | $1,037 | $1.40 | $48.32 | $0.73 | $49.00 |
| 25 | BLUR | BOME | no longer qualifies | 2026-10-13 03:00 | 2026-10-14 01:00 | 0.9 | 32.0% | 0.80 | $1,044 | $24.02 | -$139.46 | $1.48 | -$116.92 |
| 26 | ADA | AZTEC | no longer qualifies | 2026-10-13 06:00 | 2026-10-16 | 2.8 | 20.6% | 0.59 | $1,047 | $1.78 | $2.36 | $0.62 | $3.53 |
| 27 | MET | AERO | no longer qualifies | 2026-10-07 20:00 | 2026-10-17 | 9.2 | 23.7% | 0.34 | $1,051 | $23.68 | -$236.66 | $0.65 | -$213.63 |
| 28 | RSR | RENDER | no longer qualifies | 2026-10-13 02:00 | 2026-10-17 | 3.9 | 63.9% | 0.50 | $1,040 | $32.65 | $46.18 | $0.61 | $78.22 |
| 29 | BLUR | TAO | no longer qualifies | 2026-10-14 02:00 | 2026-10-17 | 2.9 | 62.1% | 0.58 | $1,042 | $66.31 | -$72.94 | $0.61 | -$7.23 |
| 30 | PENGU | STBL | no longer qualifies | 2026-10-17 10:00 | 2026-10-18 | 0.6 | 9.6% | 0.43 | $1,044 | $0.45 | -$35.64 | $0.63 | -$35.83 |
| 31 | AVAX | FARTCOIN | funding gone | 2026-10-17 08:00 | 2026-10-19 09:00 | 2 | 9.3% | 0.45 | $1,044 | $0.57 | $20.55 | $0.62 | $20.51 |
| 32 | ARB | USELESS | funding gone | 2026-10-07 15:00 | 2026-10-21 06:00 | 13.6 | 16.1% | 0.68 | $1,049 | $4.18 | $258.43 | $0.68 | $261.93 |
| 33 | JUP | AERO | funding gone | 2026-10-17 01:00 | 2026-10-21 17:00 | 4.7 | 14.1% | 0.30 | $1,046 | $2.48 | $104.63 | $0.64 | $106.47 |
| 34 | ADA | DOGE | better pair | 2026-10-16 01:00 | 2026-10-22 | 6 | 10.9% | 0.86 | $1,036 | $2.24 | -$32.56 | $0.62 | -$30.94 |
| 35 | DOT | SPX | no longer qualifies | 2026-10-19 10:00 | 2026-10-22 | 2.6 | 10.4% | 0.64 | $1,059 | $0.90 | -$38.88 | $0.65 | -$38.63 |
| 36 | W | FET | no longer qualifies | 2026-10-22 01:00 | 2026-10-24 | 2 | 20.9% | 0.50 | $1,078 | $1.42 | -$21.12 | $0.62 | -$20.32 |
| 37 | APT | CASHCAT | better pair | 2026-10-18 06:00 | 2026-10-25 | 6.8 | 9.1% | 0.52 | $1,044 | $0.93 | -$51.71 | $0.71 | -$51.49 |
| 38 | ALT | NEAR | no longer qualifies | 2026-10-21 08:00 | 2026-10-26 | 4.7 | 9.2% | 0.38 | $1,042 | $87.62 | -$168.02 | $0.99 | -$81.39 |
| 39 | WLFI | XPL | no longer qualifies | 2026-10-24 01:00 | 2026-10-26 | 2 | 9.6% | 0.43 | $1,033 | $1.09 | $2.35 | $0.61 | $2.83 |
| 40 | ANIME | ZORA | no longer qualifies | 2026-10-25 01:00 | 2026-10-26 | 1 | 46.9% | 0.81 | $1,024 | $10.77 | $6.24 | $0.60 | $16.41 |
| 41 | LIT | USELESS | better pair | 2026-10-21 23:00 | 2026-10-28 06:00 | 6.3 | 11.0% | 0.45 | $1,075 | $1.48 | -$225.01 | $1.46 | -$224.99 |
| 42 | GRAM | SPX | better pair | 2026-10-27 03:00 | 2026-10-29 01:00 | 1.9 | 11.6% | 0.38 | $1,020 | $0.42 | -$46.24 | $0.63 | -$46.45 |
| 43 | TRX | HYPE | better pair | 2026-10-28 07:00 | 2026-10-29 01:00 | 0.8 | 15.6% | 0.39 | $1,012 | -$0.08 | $0.24 | $1.41 | -$1.26 |
| 44 | JUP | ZRO | better pair | 2026-10-27 11:00 | 2026-10-29 23:00 | 2.5 | 9.0% | 0.47 | $1,020 | $0.46 | -$36.85 | $0.59 | -$36.98 |
| 45 | BLUR | ONDO | no longer qualifies | 2026-10-29 02:00 | 2026-11-01 | 2.9 | 100.0% | 0.66 | $1,012 | $77.16 | -$17.48 | $0.61 | $59.07 |
| 46 | ADA | VVV | better pair | 2026-10-22 04:00 | 2026-11-02 05:00 | 11 | 10.1% | 0.56 | $1,074 | $5.85 | $26.21 | $0.60 | $31.46 |
| 47 | SOL | XMR | funding gone | 2026-10-26 07:00 | 2026-11-02 23:00 | 7.7 | 9.5% | 0.41 | $1,025 | $7.80 | -$127.83 | $0.61 | -$120.64 |
| 48 | GRAM | MEGA | funding gone | 2026-11-03 | 2026-11-03 06:00 | 0.3 | 10.8% | 0.32 | $1,027 | -$0.15 | $13.26 | $1.42 | $11.69 |
| 49 | AVAX | USELESS | no longer qualifies | 2026-10-29 02:00 | 2026-11-04 | 5.9 | 9.9% | 0.60 | $1,012 | $2.56 | $172.44 | $0.66 | $174.34 |
| 50 | ADA | UNI | better pair | 2026-11-02 06:00 | 2026-11-05 05:00 | 3 | 13.3% | 0.79 | $1,020 | $0.49 | -$32.97 | $0.63 | -$33.11 |
| 51 | BNB | ZRO | funding gone | 2026-11-01 01:00 | 2026-11-05 18:00 | 4.7 | 11.5% | 0.53 | $1,010 | $1.08 | $87.51 | $0.59 | $88.01 |
| 52 | MEGA | XMR | no longer qualifies | 2026-11-03 07:00 | 2026-11-06 01:00 | 2.8 | 11.5% | 0.31 | $1,030 | $4.03 | -$39.96 | $1.47 | -$37.39 |
| 53 | GRAM | APEX | no longer qualifies | 2026-11-05 06:00 | 2026-11-06 01:00 | 0.8 | 18.0% | 0.49 | $1,001 | $1.37 | $38.92 | $1.31 | $38.98 |
| 54 | GRAM | HBAR | no longer qualifies | 2026-11-06 02:00 | 2026-11-07 01:00 | 1 | 13.0% | 0.71 | $1,027 | $0.22 | $4.85 | $1.43 | $3.63 |
| 55 | AVAX | USELESS | no longer qualifies | 2026-11-05 19:00 | 2026-11-08 01:00 | 2.3 | 12.3% | 0.76 | $1,025 | $1.44 | -$87.03 | $1.44 | -$87.02 |
| 56 | LIT | UNI | better pair | 2026-11-08 02:00 | 2026-11-10 | 1.9 | 9.1% | 0.33 | $1,026 | $0.59 | $10.24 | $0.61 | $10.23 |
| 57 | TRX | HYPE | better pair | 2026-10-30 | 2026-11-10 03:00 | 11.1 | 19.7% | 0.66 | $1,021 | $12.56 | $62.50 | $1.31 | $73.76 |
| 58 | WLD | VVV | better pair | 2026-11-07 02:00 | 2026-11-10 03:00 | 3 | 10.7% | 0.54 | $1,017 | $2.25 | -$89.27 | $0.60 | -$87.62 |
| 59 | S | SAGA | better pair | 2026-11-10 04:00 | 2026-11-10 15:00 | 0.5 | 33.9% | 0.66 | $1,041 | $0.02 | $5.86 | $0.63 | $5.25 |
| 60 | ETH | XMR | better pair | 2026-11-06 02:00 | 2026-11-11 | 4.9 | 19.8% | 0.42 | $1,027 | $6.02 | $5.39 | $1.34 | $10.07 |
| 61 | ADA | GOAT | no longer qualifies | 2026-11-10 01:00 | 2026-11-11 | 1 | 26.0% | 0.86 | $1,033 | $0.34 | -$15.93 | $1.44 | -$17.04 |
| 62 | JUP | SAGA | no longer qualifies | 2026-11-10 16:00 | 2026-11-11 | 0.3 | 13.8% | 0.84 | $1,041 | $0.11 | -$10.25 | $0.63 | -$10.77 |
| 63 | GRAM | HMSTR | no longer qualifies | 2026-11-10 04:00 | 2026-11-11 01:00 | 0.9 | 17.8% | 0.56 | $1,041 | $0.72 | $47.03 | $1.47 | $46.28 |
| 64 | GRAM | kPEPE | funding gone | 2026-11-11 03:00 | 2026-11-12 08:00 | 1.2 | 12.5% | 0.40 | $1,045 | $0.12 | $240.75 | $0.68 | $240.19 |
| 65 | DOGE | XMR | funding gone | 2026-11-11 01:00 | 2026-11-14 04:00 | 3.1 | 14.5% | 0.30 | $1,048 | $20.41 | -$16.34 | $0.61 | $3.46 |
| 66 | AVAX | TAO | better pair | 2026-11-12 09:00 | 2026-11-15 | 2.6 | 9.0% | 0.85 | $1,097 | $1.19 | -$37.90 | $0.74 | -$37.45 |
| 67 | JUP | ZEC | better pair | 2026-11-11 02:00 | 2026-11-15 12:00 | 4.4 | 9.5% | 0.51 | $1,040 | $4.66 | $134.39 | $0.73 | $138.32 |
| 68 | kBONK | XMR | no longer qualifies | 2026-11-15 13:00 | 2026-11-16 | 0.5 | 49.1% | 0.37 | $1,121 | $0.81 | -$7.94 | $0.67 | -$7.79 |
| 69 | BERA | TAO | no longer qualifies | 2026-11-15 01:00 | 2026-11-16 01:00 | 1 | 83.4% | 0.77 | $1,126 | $6.16 | -$132.41 | $1.54 | -$127.78 |
| 70 | TRUMP | CASHCAT | funding gone | 2026-11-04 01:00 | 2026-11-16 13:00 | 12.5 | 9.9% | 0.54 | $1,010 | $10.91 | $72.95 | $0.92 | $82.93 |
| 71 | WLD | XMR | funding gone | 2026-11-16 01:00 | 2026-11-16 17:00 | 0.7 | 60.4% | 0.37 | $1,109 | -$0.62 | -$8.19 | $0.67 | -$9.47 |
| 72 | GRAM | HBAR | no longer qualifies | 2026-11-14 05:00 | 2026-11-17 | 2.8 | 17.8% | 0.51 | $1,112 | $4.31 | $36.68 | $0.66 | $40.33 |
| 73 | DOGE | ZRO | better pair | 2026-11-16 14:00 | 2026-11-17 | 0.4 | 9.0% | 0.59 | $1,070 | $0.21 | -$32.44 | $0.65 | -$32.88 |
| 74 | GRAM | XLM | funding gone | 2026-11-17 01:00 | 2026-11-18 | 1 | 19.2% | 0.52 | $1,071 | -$0.10 | -$13.12 | $1.54 | -$14.76 |
| 75 | SKR | ETH | funding gone | 2026-11-17 01:00 | 2026-11-18 22:00 | 1.9 | 68.9% | 0.79 | $1,071 | $3.54 | $32.96 | $1.47 | $35.03 |
| 76 | AVAX | BTC | funding gone | 2026-11-16 02:00 | 2026-11-19 12:00 | 3.4 | 9.7% | 0.78 | $1,106 | $0.83 | -$11.46 | $1.56 | -$12.19 |
| 77 | SOL | XMR | better pair | 2026-11-18 23:00 | 2026-11-20 | 1 | 12.1% | 0.63 | $1,073 | $0.56 | -$2.47 | $1.52 | -$3.43 |
| 78 | AVAX | VVV | better pair | 2026-11-19 13:00 | 2026-11-21 06:00 | 1.7 | 10.7% | 0.59 | $1,064 | $1.78 | -$27.96 | $0.60 | -$26.78 |
| 79 | WLD | TAO | better pair | 2026-11-16 18:00 | 2026-11-21 22:00 | 5.2 | 16.0% | 0.76 | $1,074 | $2.51 | -$131.54 | $0.62 | -$129.65 |
| 80 | kLUNC | XMR | no longer qualifies | 2026-11-20 01:00 | 2026-11-22 | 2 | 60.1% | 0.39 | $1,066 | $7.28 | -$132.21 | $0.61 | -$125.55 |
| 81 | JUP | NEAR | better pair | 2026-11-18 01:00 | 2026-11-23 | 5 | 10.9% | 0.78 | $1,070 | $5.68 | -$41.79 | $0.72 | -$36.83 |
| 82 | WLD | STRK | no longer qualifies | 2026-11-21 23:00 | 2026-11-23 | 1 | 22.3% | 0.89 | $1,046 | $0.78 | $0.73 | $0.64 | $0.87 |
| 83 | ADA | USELESS | no longer qualifies | 2026-11-11 01:00 | 2026-11-23 01:00 | 12 | 20.7% | 0.75 | $1,048 | $7.41 | $267.56 | $1.74 | $273.23 |
| 84 | GRAM | BTC | funding gone | 2026-11-22 01:00 | 2026-11-23 11:00 | 1.4 | 20.7% | 0.52 | $1,046 | $0.67 | $25.64 | $0.64 | $25.67 |
| 85 | TRX | HYPE | better pair | 2026-11-21 07:00 | 2026-11-23 17:00 | 2.4 | 27.2% | 0.37 | $1,077 | $0.85 | -$107.84 | $0.67 | -$107.66 |
| 86 | ACE | XMR | funding gone | 2026-11-23 01:00 | 2026-11-24 19:00 | 1.8 | 76.8% | 0.34 | $1,041 | $57.48 | -$244.32 | $0.66 | -$187.50 |
| 87 | AVAX | BTC | better pair | 2026-11-23 12:00 | 2026-11-24 21:00 | 1.4 | 10.3% | 0.80 | $1,022 | $0.34 | $0.26 | $0.60 | -$0.01 |
| 88 | BCH | XMR | no longer qualifies | 2026-11-24 20:00 | 2026-11-25 | 0.2 | 27.4% | 0.56 | $1,019 | $0.16 | -$5.37 | $0.62 | -$5.83 |
| 89 | JUP | ENA | better pair | 2026-11-24 22:00 | 2026-11-26 14:00 | 1.7 | 20.3% | 0.81 | $1,019 | $0.97 | $12.11 | $0.63 | $12.45 |
| 90 | ADA | LINK | better pair | 2026-11-23 02:00 | 2026-11-27 | 3.9 | 9.7% | 0.90 | $1,042 | $1.67 | -$16.47 | $0.64 | -$15.44 |
| 91 | MOODENG | ENA | no longer qualifies | 2026-11-26 15:00 | 2026-11-27 01:00 | 0.4 | 16.1% | 0.77 | $1,038 | $0.37 | -$31.88 | $1.46 | -$32.96 |
| 92 | SUI | XMR | better pair | 2026-11-25 01:00 | 2026-11-28 | 3 | 24.7% | 0.53 | $1,019 | $2.08 | $242.83 | $0.65 | $244.25 |
| 93 | MOVE | LTC | no longer qualifies | 2026-11-27 01:00 | 2026-11-28 | 1 | 100.0% | 0.81 | $1,026 | $30.47 | $28.26 | $0.63 | $58.10 |
| 94 | WLFI | XMR | funding gone | 2026-11-28 01:00 | 2026-11-28 04:00 | 0.1 | 30.4% | 0.40 | $1,050 | -$0.99 | -$51.43 | $0.63 | -$53.06 |
| 95 | GRAM | BTC | funding gone | 2026-11-27 02:00 | 2026-11-28 06:00 | 1.2 | 14.7% | 0.56 | $1,029 | $0.08 | $30.27 | $0.62 | $29.74 |
| 96 | WLFI | XMR | better pair | 2026-11-28 07:00 | 2026-11-28 14:00 | 0.3 | 39.4% | 0.40 | $1,034 | -$2.02 | $25.07 | $0.63 | $22.42 |
| 97 | AVAX | NEAR | better pair | 2026-11-28 15:00 | 2026-11-28 19:00 | 0.2 | 10.0% | 0.79 | $1,034 | $0.11 | $3.24 | $0.62 | $2.73 |
| 98 | ADA | TAO | better pair | 2026-11-28 05:00 | 2026-12-01 03:00 | 2.9 | 9.2% | 0.92 | $1,039 | $1.65 | $24.44 | $1.45 | $24.64 |
| 99 | WLD | FARTCOIN | better pair | 2026-11-23 01:00 | 2026-12-02 | 9 | 19.9% | 0.88 | $1,041 | $7.47 | -$53.07 | $1.47 | -$47.07 |
| 100 | AVAX | NEAR | funding gone | 2026-11-28 20:00 | 2026-12-02 | 3.2 | 10.2% | 0.79 | $1,035 | $0.75 | -$63.50 | $0.63 | -$63.38 |
| 101 | JUP | ENA | funding gone | 2026-11-28 01:00 | 2026-12-02 04:00 | 4.1 | 20.4% | 0.77 | $1,050 | $0.90 | -$59.29 | $0.63 | -$59.02 |
| 102 | SKY | STRK | better pair | 2026-12-01 04:00 | 2026-12-03 09:00 | 2.2 | 20.5% | 0.51 | $508 | $1.66 | -$58.77 | $0.61 | -$57.72 |
| 103 | BERA | TAO | no longer qualifies | 2026-12-02 01:00 | 2026-12-05 | 3 | 100.0% | 0.60 | $1,033 | $15.28 | -$38.93 | $0.68 | -$24.33 |
| 104 | kBONK | FARTCOIN | no longer qualifies | 2026-12-03 10:00 | 2026-12-06 | 2.6 | 19.6% | 0.89 | $1,038 | $5.41 | $210.68 | $0.67 | $215.43 |
| 105 | XLM | HBAR | better pair | 2026-12-05 01:00 | 2026-12-06 | 1 | 9.8% | 0.89 | $1,047 | $0.87 | -$96.35 | $0.69 | -$96.17 |
| 106 | TRX | BTC | better pair | 2026-12-02 01:00 | 2026-12-06 14:00 | 4.5 | 16.6% | 0.40 | $1,033 | $2.43 | $147.76 | $0.66 | $149.53 |
| 107 | TRUMP | HYPE | better pair | 2026-11-23 18:00 | 2026-12-06 16:00 | 12.9 | 18.3% | 0.36 | $1,040 | $21.25 | -$41.88 | $0.78 | -$21.41 |
| 108 | MNT | BNB | no longer qualifies | 2026-12-06 01:00 | 2026-12-07 | 1 | 28.9% | 0.84 | $1,050 | $1.44 | -$26.58 | $0.65 | -$25.79 |
| 109 | TRUMP | MEGA | no longer qualifies | 2026-12-06 17:00 | 2026-12-07 | 0.3 | 41.8% | 0.44 | $1,039 | $0.44 | -$22.55 | $0.62 | -$22.73 |
| 110 | ADA | LINK | better pair | 2026-12-06 01:00 | 2026-12-07 04:00 | 1.1 | 12.4% | 0.91 | $1,050 | $0.50 | $8.61 | $0.64 | $8.46 |
| 111 | MET | AAVE | no longer qualifies | 2026-12-07 01:00 | 2026-12-08 | 1 | 25.6% | 0.84 | $1,040 | $2.23 | $67.34 | $0.63 | $68.93 |
| 112 | ADA | LINK | better pair | 2026-12-08 01:00 | 2026-12-08 14:00 | 0.5 | 12.7% | 0.91 | $1,022 | $0.25 | $2.60 | $0.62 | $2.23 |
| 113 | AZTEC | BTC | no longer qualifies | 2026-12-08 15:00 | 2026-12-10 | 1.4 | 53.6% | 0.68 | $498 | $4.99 | -$31.00 | $0.31 | -$26.32 |
| 114 | ADA | LINK | better pair | 2026-12-10 01:00 | 2026-12-10 03:00 | 0.1 | 13.2% | 0.91 | $492 | $0.02 | -$3.19 | $0.69 | -$3.86 |
| 115 | WLD | ENA | better pair | 2026-12-02 05:00 | 2026-12-11 06:00 | 9 | 10.5% | 0.92 | $1,042 | $9.52 | -$92.97 | $0.71 | -$84.17 |
| 116 | TRUMP | NEAR | better pair | 2026-12-07 05:00 | 2026-12-11 08:00 | 4.1 | 36.2% | 0.67 | $1,040 | $3.35 | $71.73 | $0.60 | $74.48 |
| 117 | FET | LINK | better pair | 2026-12-10 04:00 | 2026-12-11 14:00 | 1.4 | 45.0% | 0.80 | $489 | $0.91 | $16.05 | $0.68 | $16.28 |
| 118 | kPEPE | XMR | better pair | 2026-12-07 01:00 | 2026-12-11 20:00 | 4.8 | 42.5% | 0.40 | $1,040 | $4.19 | -$77.28 | $0.64 | -$73.74 |
| 119 | UMA | GRASS | no longer qualifies | 2026-12-11 09:00 | 2026-12-12 | 0.6 | 63.5% | 0.69 | $498 | $2.84 | -$54.99 | $0.30 | -$52.46 |
| 120 | TRX | XTEN | no longer qualifies | 2026-12-06 15:00 | 2026-12-13 | 6.4 | 43.4% | 0.36 | $1,041 | $9.63 | -$487.58 | $0.71 | -$478.66 |
| 121 | FET | FARTCOIN | better pair | 2026-12-11 21:00 | 2026-12-13 | 1.1 | 30.9% | 0.78 | $498 | $0.47 | -$23.14 | $0.30 | -$22.96 |
| 122 | APE | LTC | no longer qualifies | 2026-12-11 15:00 | 2026-12-13 01:00 | 1.4 | 46.7% | 0.79 | $493 | $3.40 | -$30.09 | $0.73 | -$27.42 |
| 123 | BABY | LINK | no longer qualifies | 2026-12-12 01:00 | 2026-12-14 | 2 | 70.8% | 0.65 | $497 | $20.07 | -$52.18 | $0.29 | -$32.40 |
| 124 | WLD | SUI | better pair | 2026-12-11 07:00 | 2026-12-15 04:00 | 3.9 | 19.7% | 0.97 | $496 | $0.88 | $9.94 | $0.29 | $10.53 |
| 125 | AVAX | ETH | better pair | 2026-12-13 02:00 | 2026-12-15 07:00 | 2.2 | 10.7% | 0.87 | $491 | $0.21 | $11.50 | $0.29 | $11.43 |
| 126 | DOGE | HYPE | better pair | 2026-12-14 01:00 | 2026-12-15 07:00 | 1.3 | 9.5% | 0.68 | $490 | $0.10 | -$32.26 | $0.65 | -$32.81 |
| 127 | kPEPE | GMX | no longer qualifies | 2026-12-15 08:00 | 2026-12-16 | 0.7 | 26.1% | 0.52 | $490 | $0.27 | $3.66 | $0.30 | $3.64 |
| 128 | ADA | SOL | better pair | 2026-12-13 01:00 | 2026-12-16 03:00 | 3.1 | 11.7% | 0.93 | $491 | $1.04 | $4.01 | $0.29 | $4.75 |
| 129 | ARB | HYPE | better pair | 2026-12-16 04:00 | 2026-12-16 16:00 | 0.5 | 11.3% | 0.68 | $491 | $0.09 | -$0.35 | $0.29 | -$0.55 |
| 130 | ONDO | LINK | better pair | 2026-12-15 08:00 | 2026-12-17 02:00 | 1.8 | 9.6% | 0.88 | $490 | $0.43 | -$11.80 | $0.30 | -$11.67 |
| 131 | AVAX | ETH | funding gone | 2026-12-16 01:00 | 2026-12-17 21:00 | 1.8 | 10.8% | 0.86 | $490 | $0.13 | $11.79 | $0.31 | $11.61 |
| 132 | CFX | FARTCOIN | no longer qualifies | 2026-12-17 03:00 | 2026-12-18 | 0.9 | 22.4% | 0.85 | $490 | $1.41 | -$15.60 | $0.30 | -$14.49 |
| 133 | PNUT | BTC | no longer qualifies | 2026-12-16 17:00 | 2026-12-18 01:00 | 1.3 | 40.9% | 0.55 | $494 | $9.84 | $6.26 | $0.72 | $15.38 |
| 134 | AAVE | ETH | better pair | 2026-12-17 22:00 | 2026-12-18 01:00 | 0.1 | 9.9% | 0.84 | $491 | $0.03 | $0.02 | $0.67 | -$0.63 |
| 135 | DOT | BNB | no longer qualifies | 2026-12-18 02:00 | 2026-12-19 | 0.9 | 15.0% | 0.84 | $492 | $0.27 | -$6.15 | $0.30 | -$6.17 |
| 136 | NOT | LINK | no longer qualifies | 2026-12-18 01:00 | 2026-12-19 01:00 | 1 | 46.5% | 0.76 | $492 | $6.23 | -$73.41 | $1.04 | -$68.22 |
| 137 | WLD | UNI | funding gone | 2026-12-15 05:00 | 2026-12-19 12:00 | 4.3 | 16.5% | 0.90 | $490 | $1.50 | $73.96 | $0.33 | $75.13 |
| 138 | WLD | SUI | better pair | 2026-12-19 13:00 | 2026-12-20 | 0.5 | 10.4% | 0.93 | $487 | $0.04 | $12.57 | $0.29 | $12.32 |
| 139 | GALA | NEAR | no longer qualifies | 2026-12-19 09:00 | 2026-12-21 | 1.6 | 9.0% | 0.47 | $487 | $3.58 | -$15.04 | $0.68 | -$12.13 |
| 140 | WLD | PURR | no longer qualifies | 2026-12-20 01:00 | 2026-12-22 | 2 | 46.0% | 0.68 | $486 | $1.85 | $2.27 | $0.28 | $3.85 |
| 141 | AAVE | ETH | better pair | 2026-12-18 02:00 | 2026-12-22 10:00 | 4.3 | 10.0% | 0.85 | $492 | $0.76 | -$8.26 | $0.30 | -$7.79 |
| 142 | FET | TAO | better pair | 2026-12-22 01:00 | 2026-12-23 18:00 | 1.7 | 27.3% | 0.76 | $483 | $1.13 | $2.89 | $0.67 | $3.35 |
| 143 | WLD | SOL | better pair | 2026-12-22 11:00 | 2026-12-25 | 2.5 | 17.9% | 0.84 | $484 | $1.08 | -$36.23 | $0.29 | -$35.43 |
| 144 | AAVE | ETH | funding gone | 2026-12-23 19:00 | 2026-12-25 10:00 | 1.6 | 12.0% | 0.86 | $483 | $0.08 | -$0.30 | $0.30 | -$0.52 |
| 145 | ADA | LINK | better pair | 2026-12-19 03:00 | 2026-12-27 | 7.9 | 11.0% | 0.90 | $486 | $2.12 | -$15.05 | $0.29 | -$13.22 |
| 146 | GALA | SOL | no longer qualifies | 2026-12-25 01:00 | 2026-12-27 | 2 | 39.0% | 0.56 | $476 | $0.75 | -$42.88 | $0.28 | -$42.41 |
| 147 | TRUMP | PUMP | no longer qualifies | 2026-12-13 01:00 | 2026-12-27 01:00 | 14 | 36.5% | 0.55 | $491 | $12.10 | -$154.37 | $0.71 | -$142.98 |
| 148 | MOVE | UNI | no longer qualifies | 2026-12-27 01:00 | 2026-12-28 | 1 | 100.0% | 0.42 | $470 | $6.04 | -$25.76 | $0.28 | -$20.01 |
| 149 | ONDO | BTC | better pair | 2026-12-21 01:00 | 2026-12-30 03:00 | 9.1 | 12.3% | 0.66 | $485 | $3.98 | -$127.41 | $0.58 | -$124.02 |
| 150 | kPEPE | TAO | funding gone | 2026-12-25 11:00 | 2026-12-30 08:00 | 4.9 | 16.9% | 0.79 | $476 | $2.38 | -$3.91 | $0.28 | -$1.80 |
| 151 | ADA | ETH | end of test | 2026-12-27 01:00 | 2026-12-31 | 4 | 17.3% | 0.88 | $470 | $1.23 | -$3.86 | $1.04 | -$3.67 |
| 152 | WLD | PUMP | end of test | 2026-12-27 02:00 | 2026-12-31 | 3.9 | 26.0% | 0.73 | $469 | $1.92 | -$45.02 | $1.09 | -$44.19 |
| 153 | AAVE | LINK | end of test | 2026-12-28 01:00 | 2026-12-31 | 3 | 12.9% | 0.82 | $466 | $0.50 | $16.09 | $1.03 | $15.56 |
| 154 | SUI | BTC | end of test | 2026-12-30 04:00 | 2026-12-31 | 0.8 | 10.3% | 0.78 | $465 | $0.11 | -$11.97 | $1.05 | -$12.91 |
| 155 | CC | CRV | end of test | 2026-12-30 09:00 | 2026-12-31 | 0.6 | 10.3% | 0.69 | $469 | $0.01 | -$0.18 | $1.01 | -$1.18 |

### Original rule, 1x with limits, 180 days

42 trades, 24 profitable. Final value $10,714.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | BABY | HEMI | under 9% APY | 2026-07-04 | 2026-07-08 | 4 | 169.9% | -0.08 | $1,650 | $2.50 | $84.23 | $2.20 | $84.54 |
| 2 | TNSR | HEMI | under 9% APY | 2026-07-08 | 2026-07-09 | 1 | 170.2% | 0.20 | $1,828 | $0.15 | $10.15 | $1.78 | $8.52 |
| 3 | BLUR | HEMI | under 9% APY | 2026-07-09 | 2026-07-11 | 2 | 176.0% | 0.33 | $2,280 | $2.51 | -$47.70 | $2.33 | -$47.53 |
| 4 | BLUR | XMR | 5-day limit | 2026-07-11 | 2026-07-16 | 5 | 146.4% | 0.19 | $2,445 | $12.26 | -$376.88 | $2.86 | -$367.47 |
| 5 | BLUR | CASHCAT | 5-day limit | 2026-07-16 | 2026-07-21 | 5 | 455.0% | -0.62 | $819 | $12.96 | $185.49 | $0.72 | $197.73 |
| 6 | TNSR | CASHCAT | 5-day limit | 2026-07-21 | 2026-07-26 | 5 | 370.3% | -0.37 | $808 | $15.53 | $242.11 | $0.82 | $256.81 |
| 7 | BLUR | CASHCAT | 5-day limit | 2026-07-26 | 2026-07-31 | 5 | 327.4% | -0.11 | $1,018 | $7.08 | $33.08 | $0.67 | $39.48 |
| 8 | BLUR | CASHCAT | 5-day limit | 2026-07-31 | 2026-08-05 | 5 | 291.0% | 0.24 | $951 | $3.90 | -$623.64 | $0.75 | -$620.50 |
| 9 | ACE | CASHCAT | 5-day limit | 2026-08-05 | 2026-08-10 | 5 | 286.6% | 0.15 | $773 | $196.35 | $25.04 | $0.89 | $220.50 |
| 10 | ACE | CASHCAT | intraday limit | 2026-08-10 | 2026-08-15 | 5 | 448.7% | 0.11 | $711 | $22.25 | $772.36 | $0.66 | $793.96 |
| 11 | KAITO | CASHCAT | 5-day limit | 2026-08-15 | 2026-08-20 | 5 | 433.2% | -0.24 | $860 | $13.09 | -$18.06 | $0.88 | -$5.85 |
| 12 | ACE | CASHCAT | 5-day limit | 2026-08-20 | 2026-08-25 | 5 | 547.3% | -0.18 | $566 | $49.98 | -$336.66 | $0.48 | -$287.16 |
| 13 | ACE | CASHCAT | 5-day limit | 2026-08-25 | 2026-08-30 | 5 | 566.0% | -0.26 | $540 | $33.10 | -$83.47 | $0.01 | -$50.38 |
| 14 | ACE | CASHCAT | 5-day limit | 2026-08-30 | 2026-09-04 | 5 | 606.3% | -0.26 | $563 | $54.15 | -$254.19 | $0.36 | -$200.40 |
| 15 | ACE | CASHCAT | 5-day limit | 2026-09-04 | 2026-09-09 | 5 | 683.2% | -0.27 | $285 | $21.91 | $84.40 | $0.00 | $106.31 |
| 16 | ACE | CASHCAT | 5-day limit | 2026-09-09 | 2026-09-14 | 5 | 596.0% | -0.27 | $615 | $13.36 | $14.90 | $0.35 | $27.90 |
| 17 | ACE | CASHCAT | 5-day limit | 2026-09-14 | 2026-09-19 | 5 | 597.1% | -0.21 | $922 | $31.06 | -$324.49 | $1.21 | -$294.64 |
| 18 | SKR | CASHCAT | under 9% APY | 2026-09-19 | 2026-09-20 | 1 | 449.1% | -0.07 | $358 | $0.02 | $61.31 | $0.29 | $61.04 |
| 19 | SKR | PONS | 5-day limit | 2026-09-20 | 2026-09-25 | 5 | 428.9% | -0.21 | $497 | $2.53 | $8.86 | $0.29 | $11.11 |
| 20 | SKR | PONS | under 9% APY | 2026-09-25 | 2026-09-30 | 5 | 429.7% | -0.19 | $537 | $1.36 | $35.73 | $0.21 | $36.88 |
| 21 | SKR | PURR | under 9% APY | 2026-09-30 | 2026-10-01 | 1 | 343.4% | -0.12 | $865 | $0.01 | -$128.07 | $1.39 | -$129.45 |
| 22 | ACE | AZTEC | under 9% APY | 2026-10-01 | 2026-10-06 | 5 | 286.0% | -0.05 | $1,156 | $4.32 | $53.82 | $2.10 | $56.04 |
| 23 | SOPH | GOAT | under 9% APY | 2026-10-06 | 2026-10-08 | 2 | 171.5% | 0.15 | $932 | $0.68 | $42.35 | $1.63 | $41.40 |
| 24 | SAND | APEX | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 126.8% | -0.01 | $752 | $8.93 | -$141.37 | $1.00 | -$133.44 |
| 25 | SAND | GRIFFAIN | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 134.3% | -0.17 | $584 | $0.63 | -$0.23 | $0.76 | -$0.36 |
| 26 | BLUR | APEX | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 143.5% | 0.35 | $1,166 | $36.77 | -$178.89 | $2.04 | -$144.16 |
| 27 | SAND | GRIFFAIN | under 9% APY | 2026-10-21 | 2026-10-25 | 4 | 187.6% | -0.18 | $572 | $2.35 | -$48.19 | $0.76 | -$46.60 |
| 28 | SAND | APEX | 5-day limit | 2026-10-25 | 2026-10-30 | 5 | 182.0% | 0.07 | $771 | $2.10 | -$12.49 | $1.10 | -$11.49 |
| 29 | BLUR | GRIFFAIN | 5-day limit | 2026-10-30 | 2026-11-04 | 5 | 282.2% | 0.14 | $834 | $36.62 | $63.04 | $1.10 | $98.56 |
| 30 | BLUR | XMR | 5-day limit | 2026-11-04 | 2026-11-09 | 5 | 318.4% | -0.12 | $1,133 | $13.30 | -$87.14 | $0.64 | -$74.49 |
| 31 | BLUR | XMR | 5-day limit | 2026-11-09 | 2026-11-14 | 5 | 331.4% | -0.08 | $1,148 | $24.76 | $105.94 | $0.80 | $129.90 |
| 32 | INIT | XMR | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 334.0% | -0.13 | $577 | $37.35 | -$14.76 | $0.26 | $22.33 |
| 33 | INIT | XMR | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 415.8% | -0.01 | $586 | $61.76 | -$83.54 | $0.29 | -$22.07 |
| 34 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $612 | $38.50 | $50.56 | $0.46 | $88.60 |
| 35 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $508 | $0.11 | $15.26 | $0.24 | $15.12 |
| 36 | INIT | RESOLV | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 565.2% | 0.15 | $491 | $1.33 | $206.74 | $0.41 | $207.66 |
| 37 | INIT | XMR | 5-day limit | 2026-12-04 | 2026-12-09 | 5 | 568.0% | -0.14 | $955 | $5.88 | $245.47 | $0.99 | $250.36 |
| 38 | INIT | SAGA | intraday limit | 2026-12-09 | 2026-12-13 23:00 | 5.0 | 671.2% | 0.31 | $1,241 | $31.31 | $268.08 | $1.77 | $297.62 |
| 39 | MEME | XTEN | 5-day limit | 2026-12-13 23:00 | 2026-12-18 | 4.0 | 431.1% | -0.23 | $953 | $118.27 | -$5.57 | $1.31 | $111.38 |
| 40 | MEME | SAGA | 5-day limit | 2026-12-18 | 2026-12-23 | 5 | 656.4% | 0.22 | $1,150 | $44.79 | $103.74 | $1.23 | $147.29 |
| 41 | MEME | XTEN | 5-day limit | 2026-12-23 | 2026-12-28 | 5 | 625.2% | -0.24 | $948 | $23.62 | -$74.07 | $1.30 | -$51.74 |
| 42 | INIT | MEGA | end of test | 2026-12-28 | 2026-12-31 | 3 | 856.0% | -0.16 | $1,590 | $95.45 | -$202.14 | $2.82 | -$109.52 |

### Original rule, 0.5x, 180 days

42 trades, 25 profitable. Final value $13,501.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | BABY | HEMI | under 9% APY | 2026-07-04 | 2026-07-08 | 4 | 169.9% | -0.08 | $2,500 | $3.79 | $127.60 | $3.33 | $128.06 |
| 2 | TNSR | HEMI | under 9% APY | 2026-07-08 | 2026-07-09 | 1 | 170.2% | 0.20 | $2,532 | $0.21 | $14.06 | $2.37 | $11.89 |
| 3 | BLUR | HEMI | under 9% APY | 2026-07-09 | 2026-07-11 | 2 | 176.0% | 0.33 | $2,535 | $2.79 | -$53.05 | $2.42 | -$52.68 |
| 4 | BLUR | XMR | 5-day limit | 2026-07-11 | 2026-07-16 | 5 | 146.4% | 0.19 | $2,522 | $12.65 | -$388.75 | $2.30 | -$378.39 |
| 5 | BLUR | CASHCAT | 5-day limit | 2026-07-16 | 2026-07-21 | 5 | 455.0% | -0.62 | $2,428 | $38.40 | $549.55 | $2.24 | $585.71 |
| 6 | TNSR | CASHCAT | 5-day limit | 2026-07-21 | 2026-07-26 | 5 | 370.3% | -0.37 | $2,574 | $49.45 | $770.88 | $2.68 | $817.65 |
| 7 | BLUR | CASHCAT | 5-day limit | 2026-07-26 | 2026-07-31 | 5 | 327.4% | -0.11 | $2,778 | $19.31 | $90.25 | $1.68 | $107.88 |
| 8 | BLUR | CASHCAT | 5-day limit | 2026-07-31 | 2026-08-05 | 5 | 291.0% | 0.24 | $2,805 | $11.50 | -$1,840.08 | $2.35 | -$1,830.93 |
| 9 | ACE | CASHCAT | 5-day limit | 2026-08-05 | 2026-08-10 | 5 | 286.6% | 0.15 | $2,348 | $596.66 | $76.10 | $2.39 | $670.36 |
| 10 | ACE | CASHCAT | 5-day limit | 2026-08-10 | 2026-08-15 | 5 | 448.7% | 0.11 | $2,515 | $78.69 | $2,731.35 | $2.33 | $2,807.71 |
| 11 | KAITO | CASHCAT | 5-day limit | 2026-08-15 | 2026-08-20 | 5 | 433.2% | -0.24 | $3,217 | $48.94 | -$67.53 | $3.04 | -$21.63 |
| 12 | ACE | CASHCAT | 5-day limit | 2026-08-20 | 2026-08-25 | 5 | 547.3% | -0.18 | $3,212 | $283.70 | -$1,910.98 | $3.14 | -$1,630.41 |
| 13 | ACE | CASHCAT | 5-day limit | 2026-08-25 | 2026-08-30 | 5 | 566.0% | -0.26 | $2,804 | $171.99 | -$433.66 | $0.15 | -$261.82 |
| 14 | ACE | CASHCAT | 5-day limit | 2026-08-30 | 2026-09-04 | 5 | 606.3% | -0.26 | $2,738 | $263.41 | -$1,236.51 | $0.68 | -$973.77 |
| 15 | ACE | CASHCAT | 5-day limit | 2026-09-04 | 2026-09-09 | 5 | 683.2% | -0.27 | $2,495 | $191.62 | $738.19 | $0.00 | $929.81 |
| 16 | ACE | CASHCAT | 5-day limit | 2026-09-09 | 2026-09-14 | 5 | 596.0% | -0.27 | $2,727 | $59.27 | $66.09 | $0.71 | $124.65 |
| 17 | ACE | CASHCAT | 5-day limit | 2026-09-14 | 2026-09-19 | 5 | 597.1% | -0.21 | $2,759 | $92.88 | -$970.33 | $2.27 | -$879.72 |
| 18 | SKR | CASHCAT | under 9% APY | 2026-09-19 | 2026-09-20 | 1 | 449.1% | -0.07 | $2,539 | $0.16 | $434.70 | $2.07 | $432.79 |
| 19 | SKR | PONS | 5-day limit | 2026-09-20 | 2026-09-25 | 5 | 428.9% | -0.21 | $2,647 | $13.50 | $47.21 | $1.39 | $59.32 |
| 20 | SKR | PONS | under 9% APY | 2026-09-25 | 2026-09-30 | 5 | 429.7% | -0.19 | $2,662 | $6.74 | $177.18 | $0.98 | $182.94 |
| 21 | SKR | PURR | under 9% APY | 2026-09-30 | 2026-10-01 | 1 | 343.4% | -0.12 | $2,708 | $0.03 | -$401.01 | $3.95 | -$404.93 |
| 22 | ACE | AZTEC | under 9% APY | 2026-10-01 | 2026-10-06 | 5 | 286.0% | -0.05 | $2,607 | $9.75 | $121.34 | $4.73 | $126.37 |
| 23 | SOPH | GOAT | under 9% APY | 2026-10-06 | 2026-10-08 | 2 | 171.5% | 0.15 | $2,638 | $1.92 | $119.89 | $4.62 | $117.19 |
| 24 | SAND | APEX | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 126.8% | -0.01 | $2,668 | $31.67 | -$501.47 | $3.55 | -$473.35 |
| 25 | SAND | GRIFFAIN | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 134.3% | -0.17 | $2,549 | $2.76 | -$1.03 | $3.52 | -$1.79 |
| 26 | BLUR | APEX | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 143.5% | 0.35 | $2,549 | $80.39 | -$391.06 | $4.47 | -$315.14 |
| 27 | SAND | GRIFFAIN | under 9% APY | 2026-10-21 | 2026-10-25 | 4 | 187.6% | -0.18 | $2,470 | $10.15 | -$208.03 | $3.26 | -$201.14 |
| 28 | SAND | APEX | 5-day limit | 2026-10-25 | 2026-10-30 | 5 | 182.0% | 0.07 | $2,419 | $6.58 | -$39.19 | $3.18 | -$35.79 |
| 29 | BLUR | GRIFFAIN | 5-day limit | 2026-10-30 | 2026-11-04 | 5 | 282.2% | 0.14 | $2,411 | $105.88 | $182.26 | $3.18 | $284.96 |
| 30 | BLUR | XMR | 5-day limit | 2026-11-04 | 2026-11-09 | 5 | 318.4% | -0.12 | $2,482 | $29.14 | -$190.92 | $1.15 | -$162.93 |
| 31 | BLUR | XMR | 5-day limit | 2026-11-09 | 2026-11-14 | 5 | 331.4% | -0.08 | $2,441 | $52.64 | $225.26 | $1.23 | $276.67 |
| 32 | INIT | XMR | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 334.0% | -0.13 | $2,510 | $162.54 | -$64.24 | $1.29 | $97.02 |
| 33 | INIT | XMR | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 415.8% | -0.01 | $2,534 | $267.28 | -$361.52 | $1.25 | -$95.49 |
| 34 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $2,511 | $157.88 | $207.36 | $1.39 | $363.85 |
| 35 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $2,601 | $0.54 | $78.15 | $1.23 | $77.46 |
| 36 | INIT | RESOLV | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 565.2% | 0.15 | $2,621 | $7.12 | $1,104.43 | $2.38 | $1,109.16 |
| 37 | INIT | XMR | 5-day limit | 2026-12-04 | 2026-12-09 | 5 | 568.0% | -0.14 | $2,898 | $17.85 | $745.04 | $2.77 | $760.12 |
| 38 | INIT | SAGA | 5-day limit | 2026-12-09 | 2026-12-14 | 5 | 671.2% | 0.31 | $3,088 | $77.88 | $611.81 | $2.97 | $686.72 |
| 39 | BIGTIME | SAGA | 5-day limit | 2026-12-14 | 2026-12-19 | 5 | 563.6% | 0.03 | $3,260 | $64.83 | $139.50 | $3.12 | $201.21 |
| 40 | MEME | SAGA | 5-day limit | 2026-12-19 | 2026-12-24 | 5 | 648.7% | 0.22 | $3,310 | $136.73 | $232.52 | $3.00 | $366.25 |
| 41 | MEME | XTEN | 5-day limit | 2026-12-24 | 2026-12-29 | 5 | 636.9% | -0.25 | $3,402 | $64.58 | $81.21 | $4.61 | $141.18 |
| 42 | INIT | MEGA | end of test | 2026-12-29 | 2026-12-31 | 2 | 898.0% | -0.12 | $3,438 | $84.69 | -$324.76 | $6.30 | -$246.37 |

### Original rule, 1x, 180 days

42 trades, 25 profitable. Final value $15,271.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | BABY | HEMI | under 9% APY | 2026-07-04 | 2026-07-08 | 4 | 169.9% | -0.08 | $5,000 | $7.58 | $255.19 | $6.66 | $256.12 |
| 2 | TNSR | HEMI | under 9% APY | 2026-07-08 | 2026-07-09 | 1 | 170.2% | 0.20 | $5,129 | $0.43 | $28.47 | $4.84 | $24.06 |
| 3 | BLUR | HEMI | under 9% APY | 2026-07-09 | 2026-07-11 | 2 | 176.0% | 0.33 | $5,141 | $5.65 | -$107.58 | $4.91 | -$106.84 |
| 4 | BLUR | XMR | 5-day limit | 2026-07-11 | 2026-07-16 | 5 | 146.4% | 0.19 | $5,088 | $25.52 | -$784.23 | $4.63 | -$763.34 |
| 5 | BLUR | CASHCAT | 5-day limit | 2026-07-16 | 2026-07-21 | 5 | 455.0% | -0.62 | $4,706 | $74.45 | $1,065.40 | $4.27 | $1,135.58 |
| 6 | TNSR | CASHCAT | 5-day limit | 2026-07-21 | 2026-07-26 | 5 | 370.3% | -0.37 | $5,274 | $101.32 | $1,579.50 | $5.58 | $1,675.23 |
| 7 | BLUR | CASHCAT | 5-day limit | 2026-07-26 | 2026-07-31 | 5 | 327.4% | -0.11 | $6,112 | $42.48 | $198.52 | $3.83 | $237.18 |
| 8 | BLUR | CASHCAT | 5-day limit | 2026-07-31 | 2026-08-05 | 5 | 291.0% | 0.24 | $6,229 | $25.54 | -$4,086.19 | $5.72 | -$4,066.38 |
| 9 | ACE | CASHCAT | 5-day limit | 2026-08-05 | 2026-08-10 | 5 | 286.6% | 0.15 | $4,198 | $1,066.95 | $136.09 | $4.01 | $1,199.03 |
| 10 | ACE | CASHCAT | 5-day limit | 2026-08-10 | 2026-08-15 | 5 | 448.7% | 0.11 | $4,796 | $150.05 | $5,208.54 | $4.45 | $5,354.15 |
| 11 | KAITO | CASHCAT | 5-day limit | 2026-08-15 | 2026-08-20 | 5 | 433.2% | -0.24 | $7,475 | $113.70 | -$156.88 | $7.52 | -$50.70 |
| 12 | ACE | CASHCAT | 5-day limit | 2026-08-20 | 2026-08-25 | 5 | 547.3% | -0.18 | $7,448 | $657.95 | -$4,431.86 | $8.13 | -$3,782.04 |
| 13 | ACE | CASHCAT | 5-day limit | 2026-08-25 | 2026-08-30 | 5 | 566.0% | -0.26 | $5,558 | $340.90 | -$859.57 | $0.35 | -$519.02 |
| 14 | ACE | CASHCAT | 5-day limit | 2026-08-30 | 2026-09-04 | 5 | 606.3% | -0.26 | $5,297 | $509.50 | -$2,391.70 | $1.68 | -$1,883.87 |
| 15 | ACE | CASHCAT | 5-day limit | 2026-09-04 | 2026-09-09 | 5 | 683.2% | -0.27 | $4,355 | $334.49 | $1,288.59 | $0.00 | $1,623.08 |
| 16 | ACE | CASHCAT | 5-day limit | 2026-09-09 | 2026-09-14 | 5 | 596.0% | -0.27 | $5,166 | $112.27 | $125.19 | $1.61 | $235.85 |
| 17 | ACE | CASHCAT | 5-day limit | 2026-09-14 | 2026-09-19 | 5 | 597.1% | -0.21 | $5,284 | $177.92 | -$1,858.70 | $4.59 | -$1,685.37 |
| 18 | SKR | CASHCAT | under 9% APY | 2026-09-19 | 2026-09-20 | 1 | 449.1% | -0.07 | $4,443 | $0.29 | $760.71 | $3.63 | $757.37 |
| 19 | SKR | PONS | 5-day limit | 2026-09-20 | 2026-09-25 | 5 | 428.9% | -0.21 | $4,821 | $24.58 | $85.98 | $2.58 | $107.98 |
| 20 | SKR | PONS | under 9% APY | 2026-09-25 | 2026-09-30 | 5 | 429.7% | -0.19 | $4,874 | $12.34 | $324.47 | $1.80 | $335.01 |
| 21 | SKR | PURR | under 9% APY | 2026-09-30 | 2026-10-01 | 1 | 343.4% | -0.12 | $5,042 | $0.06 | -$746.81 | $7.39 | -$754.15 |
| 22 | ACE | AZTEC | under 9% APY | 2026-10-01 | 2026-10-06 | 5 | 286.0% | -0.05 | $4,667 | $17.46 | $217.24 | $8.46 | $226.23 |
| 23 | SOPH | GOAT | under 9% APY | 2026-10-06 | 2026-10-08 | 2 | 171.5% | 0.15 | $4,780 | $3.48 | $217.20 | $8.38 | $212.30 |
| 24 | SAND | APEX | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 126.8% | -0.01 | $4,886 | $58.00 | -$918.47 | $6.50 | -$866.97 |
| 25 | SAND | GRIFFAIN | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 134.3% | -0.17 | $4,451 | $4.82 | -$1.79 | $6.07 | -$3.05 |
| 26 | BLUR | APEX | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 143.5% | 0.35 | $4,451 | $140.37 | -$682.86 | $7.80 | -$550.30 |
| 27 | SAND | GRIFFAIN | under 9% APY | 2026-10-21 | 2026-10-25 | 4 | 187.6% | -0.18 | $4,175 | $17.16 | -$351.68 | $5.52 | -$340.03 |
| 28 | SAND | APEX | 5-day limit | 2026-10-25 | 2026-10-30 | 5 | 182.0% | 0.07 | $4,004 | $10.89 | -$64.86 | $5.23 | -$59.20 |
| 29 | BLUR | GRIFFAIN | 5-day limit | 2026-10-30 | 2026-11-04 | 5 | 282.2% | 0.14 | $3,976 | $174.60 | $300.57 | $5.24 | $469.94 |
| 30 | BLUR | XMR | 5-day limit | 2026-11-04 | 2026-11-09 | 5 | 318.4% | -0.12 | $4,210 | $49.42 | -$323.86 | $1.99 | -$276.43 |
| 31 | BLUR | XMR | 5-day limit | 2026-11-09 | 2026-11-14 | 5 | 331.4% | -0.08 | $4,071 | $87.80 | $375.70 | $2.00 | $461.50 |
| 32 | INIT | XMR | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 334.0% | -0.13 | $4,302 | $278.59 | -$110.10 | $2.26 | $166.24 |
| 33 | INIT | XMR | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 415.8% | -0.01 | $4,385 | $462.45 | -$625.51 | $2.19 | -$165.25 |
| 34 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $4,303 | $270.60 | $355.40 | $2.30 | $623.70 |
| 35 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $4,614 | $0.96 | $138.61 | $2.23 | $137.34 |
| 36 | INIT | RESOLV | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 565.2% | 0.15 | $4,684 | $12.72 | $1,973.62 | $4.04 | $1,982.30 |
| 37 | INIT | XMR | 5-day limit | 2026-12-04 | 2026-12-09 | 5 | 568.0% | -0.14 | $5,675 | $34.95 | $1,458.78 | $5.26 | $1,488.48 |
| 38 | INIT | SAGA | 5-day limit | 2026-12-09 | 2026-12-14 | 5 | 671.2% | 0.31 | $6,419 | $161.88 | $1,271.69 | $6.18 | $1,427.40 |
| 39 | BIGTIME | SAGA | 5-day limit | 2026-12-14 | 2026-12-19 | 5 | 563.6% | 0.03 | $7,133 | $141.85 | $305.25 | $6.98 | $440.13 |
| 40 | MEME | SAGA | 5-day limit | 2026-12-19 | 2026-12-24 | 5 | 648.7% | 0.22 | $7,353 | $303.72 | $516.51 | $6.68 | $813.55 |
| 41 | MEME | XTEN | 5-day limit | 2026-12-24 | 2026-12-29 | 5 | 636.9% | -0.25 | $7,760 | $147.32 | $185.25 | $10.59 | $321.99 |
| 42 | INIT | MEGA | end of test | 2026-12-29 | 2026-12-31 | 2 | 898.0% | -0.12 | $7,923 | $195.19 | -$748.52 | $14.52 | -$567.85 |

### Original rule, 2x, 180 days

8 trades, 5 profitable. Final value $0.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | BABY | HEMI | under 9% APY | 2026-07-04 | 2026-07-08 | 4 | 169.9% | -0.08 | $10,000 | $15.16 | $510.38 | $13.31 | $512.23 |
| 2 | TNSR | HEMI | under 9% APY | 2026-07-08 | 2026-07-09 | 1 | 170.2% | 0.20 | $10,517 | $0.88 | $58.37 | $10.02 | $49.24 |
| 3 | BLUR | HEMI | under 9% APY | 2026-07-09 | 2026-07-11 | 2 | 176.0% | 0.33 | $10,566 | $11.62 | -$221.10 | $10.16 | -$219.64 |
| 4 | BLUR | XMR | 5-day limit | 2026-07-11 | 2026-07-16 | 5 | 146.4% | 0.19 | $10,347 | $51.90 | -$1,594.84 | $9.52 | -$1,552.46 |
| 5 | BLUR | CASHCAT | 5-day limit | 2026-07-16 | 2026-07-21 | 5 | 455.0% | -0.62 | $8,794 | $139.13 | $1,990.87 | $7.75 | $2,122.25 |
| 6 | TNSR | CASHCAT | 5-day limit | 2026-07-21 | 2026-07-26 | 5 | 370.3% | -0.37 | $10,915 | $209.70 | $3,269.16 | $11.87 | $3,466.99 |
| 7 | BLUR | CASHCAT | 5-day limit | 2026-07-26 | 2026-07-31 | 5 | 327.4% | -0.11 | $14,384 | $99.99 | $467.22 | $9.48 | $557.72 |
| 8 | BLUR | CASHCAT | liquidated | 2026-07-31 | 2026-08-05 | 5 | 291.0% | 0.24 | $14,936 | $61.23 | -$14,996.32 | $1.23 | -$14,936.32 |

### Original rule, 3x, 180 days

7 trades, 4 profitable. Final value $0.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | BABY | HEMI | under 9% APY | 2026-07-04 | 2026-07-08 | 4 | 169.9% | -0.08 | $15,000 | $22.75 | $765.57 | $19.97 | $768.35 |
| 2 | TNSR | HEMI | under 9% APY | 2026-07-08 | 2026-07-09 | 1 | 170.2% | 0.20 | $16,162 | $1.35 | $89.71 | $15.54 | $75.52 |
| 3 | BLUR | HEMI | under 9% APY | 2026-07-09 | 2026-07-11 | 2 | 176.0% | 0.33 | $16,276 | $17.90 | -$340.59 | $15.74 | -$338.44 |
| 4 | BLUR | XMR | 5-day limit | 2026-07-11 | 2026-07-16 | 5 | 146.4% | 0.19 | $15,770 | $79.10 | -$2,430.76 | $15.04 | -$2,366.70 |
| 5 | BLUR | CASHCAT | 5-day limit | 2026-07-16 | 2026-07-21 | 5 | 455.0% | -0.62 | $12,220 | $193.32 | $2,766.41 | $10.76 | $2,948.97 |
| 6 | TNSR | CASHCAT | 5-day limit | 2026-07-21 | 2026-07-26 | 5 | 370.3% | -0.37 | $16,639 | $319.66 | $4,983.50 | $18.48 | $5,284.68 |
| 7 | BLUR | CASHCAT | liquidated | 2026-07-26 | 2026-07-30 | 4 | 327.4% | -0.11 | $24,570 | $140.91 | -$16,496.45 | $16.83 | -$16,372.37 |

### Original rule, 1x with limits, 90 days

22 trades, 12 profitable. Final value $11,100.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | ACE | AZTEC | under 9% APY | 2026-10-02 | 2026-10-06 | 4 | 253.3% | -0.10 | $2,442 | $8.10 | $146.44 | $4.42 | $150.11 |
| 2 | SOPH | GOAT | under 9% APY | 2026-10-06 | 2026-10-08 | 2 | 171.5% | 0.15 | $1,912 | $1.39 | $86.87 | $3.35 | $84.92 |
| 3 | SAND | APEX | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 126.8% | -0.01 | $1,549 | $18.39 | -$291.19 | $2.06 | -$274.87 |
| 4 | SAND | GRIFFAIN | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 134.3% | -0.17 | $1,186 | $1.28 | -$0.48 | $1.53 | -$0.73 |
| 5 | BLUR | APEX | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 143.5% | 0.35 | $2,369 | $74.71 | -$363.42 | $4.15 | -$292.87 |
| 6 | SAND | GRIFFAIN | under 9% APY | 2026-10-21 | 2026-10-25 | 4 | 187.6% | -0.18 | $1,145 | $4.71 | -$96.45 | $1.51 | -$93.26 |
| 7 | SAND | APEX | 5-day limit | 2026-10-25 | 2026-10-30 | 5 | 182.0% | 0.07 | $1,536 | $4.18 | -$24.87 | $2.18 | -$22.88 |
| 8 | BLUR | GRIFFAIN | 5-day limit | 2026-10-30 | 2026-11-04 | 5 | 282.2% | 0.14 | $1,659 | $72.85 | $125.40 | $2.19 | $196.06 |
| 9 | BLUR | XMR | 5-day limit | 2026-11-04 | 2026-11-09 | 5 | 318.4% | -0.12 | $2,276 | $26.72 | -$175.10 | $1.30 | -$149.68 |
| 10 | BLUR | XMR | 5-day limit | 2026-11-09 | 2026-11-14 | 5 | 331.4% | -0.08 | $2,289 | $49.36 | $211.22 | $1.58 | $259.00 |
| 11 | INIT | XMR | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 334.0% | -0.13 | $1,166 | $75.47 | -$29.83 | $0.52 | $45.12 |
| 12 | INIT | XMR | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 415.8% | -0.01 | $1,186 | $125.06 | -$169.16 | $0.59 | -$44.69 |
| 13 | INIT | SAGA | intraday limit | 2026-11-24 | 2026-11-27 14:00 | 3.6 | 592.7% | 0.15 | $1,237 | $74.78 | $281.46 | $2.03 | $354.20 |
| 14 | BIGTIME | XTEN | daily limit | 2026-11-27 14:00 | 2026-11-27 19:00 | 0.2 | 169.9% | -0.21 | $1,464 | $3.52 | -$283.45 | $2.69 | -$282.63 |
| 15 | INIT | SAGA | under 9% APY | 2026-11-28 | 2026-11-30 | 2 | 653.0% | 0.30 | $1,012 | $2.53 | $80.85 | $1.36 | $82.02 |
| 16 | INIT | RESOLV | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 565.2% | 0.15 | $996 | $2.71 | $419.74 | $0.96 | $421.49 |
| 17 | INIT | XMR | 5-day limit | 2026-12-04 | 2026-12-09 | 5 | 568.0% | -0.14 | $989 | $6.09 | $254.33 | $0.88 | $259.55 |
| 18 | INIT | SAGA | intraday limit | 2026-12-09 | 2026-12-13 23:00 | 5.0 | 671.2% | 0.31 | $1,286 | $32.43 | $277.75 | $1.83 | $308.35 |
| 19 | MEME | XTEN | 5-day limit | 2026-12-13 23:00 | 2026-12-18 | 4.0 | 431.1% | -0.23 | $987 | $122.53 | -$5.77 | $1.36 | $115.40 |
| 20 | MEME | SAGA | 5-day limit | 2026-12-18 | 2026-12-23 | 5 | 656.4% | 0.22 | $1,192 | $46.40 | $107.48 | $1.28 | $152.60 |
| 21 | MEME | XTEN | 5-day limit | 2026-12-23 | 2026-12-28 | 5 | 625.2% | -0.24 | $982 | $24.47 | -$76.74 | $1.34 | -$53.61 |
| 22 | INIT | MEGA | end of test | 2026-12-28 | 2026-12-31 | 3 | 856.0% | -0.16 | $1,648 | $98.89 | -$209.43 | $2.92 | -$113.47 |

### Original rule, 0.5x, 90 days

21 trades, 13 profitable. Final value $12,992.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | ACE | AZTEC | under 9% APY | 2026-10-02 | 2026-10-06 | 4 | 253.3% | -0.10 | $2,500 | $8.29 | $149.93 | $4.53 | $153.69 |
| 2 | SOPH | GOAT | under 9% APY | 2026-10-06 | 2026-10-08 | 2 | 171.5% | 0.15 | $2,539 | $1.85 | $115.38 | $4.45 | $112.78 |
| 3 | SAND | APEX | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 126.8% | -0.01 | $2,567 | $30.48 | -$482.60 | $3.41 | -$455.54 |
| 4 | SAND | GRIFFAIN | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 134.3% | -0.17 | $2,453 | $2.65 | -$0.99 | $3.39 | -$1.72 |
| 5 | BLUR | APEX | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 143.5% | 0.35 | $2,453 | $77.36 | -$376.34 | $4.30 | -$303.28 |
| 6 | SAND | GRIFFAIN | under 9% APY | 2026-10-21 | 2026-10-25 | 4 | 187.6% | -0.18 | $2,377 | $9.77 | -$200.20 | $3.14 | -$193.57 |
| 7 | SAND | APEX | 5-day limit | 2026-10-25 | 2026-10-30 | 5 | 182.0% | 0.07 | $2,328 | $6.33 | -$37.71 | $3.06 | -$34.44 |
| 8 | BLUR | GRIFFAIN | 5-day limit | 2026-10-30 | 2026-11-04 | 5 | 282.2% | 0.14 | $2,320 | $101.89 | $175.40 | $3.06 | $274.23 |
| 9 | BLUR | XMR | 5-day limit | 2026-11-04 | 2026-11-09 | 5 | 318.4% | -0.12 | $2,388 | $28.04 | -$183.73 | $1.10 | -$156.80 |
| 10 | BLUR | XMR | 5-day limit | 2026-11-09 | 2026-11-14 | 5 | 331.4% | -0.08 | $2,349 | $50.66 | $216.78 | $1.19 | $266.26 |
| 11 | INIT | XMR | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 334.0% | -0.13 | $2,416 | $156.42 | -$61.82 | $1.24 | $93.36 |
| 12 | INIT | XMR | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 415.8% | -0.01 | $2,439 | $257.22 | -$347.92 | $1.20 | -$91.89 |
| 13 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $2,416 | $151.94 | $199.55 | $1.34 | $350.15 |
| 14 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $2,503 | $0.52 | $75.21 | $1.18 | $74.55 |
| 15 | INIT | RESOLV | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 565.2% | 0.15 | $2,522 | $6.85 | $1,062.86 | $2.30 | $1,067.41 |
| 16 | INIT | XMR | 5-day limit | 2026-12-04 | 2026-12-09 | 5 | 568.0% | -0.14 | $2,789 | $17.18 | $717.00 | $2.67 | $731.51 |
| 17 | INIT | SAGA | 5-day limit | 2026-12-09 | 2026-12-14 | 5 | 671.2% | 0.31 | $2,972 | $74.95 | $588.78 | $2.86 | $660.87 |
| 18 | BIGTIME | SAGA | 5-day limit | 2026-12-14 | 2026-12-19 | 5 | 563.6% | 0.03 | $3,137 | $62.39 | $134.25 | $3.01 | $193.64 |
| 19 | MEME | SAGA | 5-day limit | 2026-12-19 | 2026-12-24 | 5 | 648.7% | 0.22 | $3,186 | $131.58 | $223.77 | $2.89 | $352.46 |
| 20 | MEME | XTEN | 5-day limit | 2026-12-24 | 2026-12-29 | 5 | 636.9% | -0.25 | $3,274 | $62.15 | $78.15 | $4.44 | $135.87 |
| 21 | INIT | MEGA | end of test | 2026-12-29 | 2026-12-31 | 2 | 898.0% | -0.12 | $3,308 | $81.50 | -$312.54 | $6.06 | -$237.10 |

### Original rule, 1x, 90 days

21 trades, 13 profitable. Final value $16,473.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | ACE | AZTEC | under 9% APY | 2026-10-02 | 2026-10-06 | 4 | 253.3% | -0.10 | $5,000 | $16.58 | $299.85 | $9.05 | $307.38 |
| 2 | SOPH | GOAT | under 9% APY | 2026-10-06 | 2026-10-08 | 2 | 171.5% | 0.15 | $5,156 | $3.76 | $234.30 | $9.04 | $229.02 |
| 3 | SAND | APEX | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 126.8% | -0.01 | $5,270 | $62.57 | -$990.77 | $7.01 | -$935.22 |
| 4 | SAND | GRIFFAIN | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 134.3% | -0.17 | $4,802 | $5.20 | -$1.93 | $6.55 | -$3.29 |
| 5 | BLUR | APEX | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 143.5% | 0.35 | $4,801 | $151.42 | -$736.62 | $8.42 | -$593.62 |
| 6 | SAND | GRIFFAIN | under 9% APY | 2026-10-21 | 2026-10-25 | 4 | 187.6% | -0.18 | $4,504 | $18.51 | -$379.36 | $5.95 | -$366.80 |
| 7 | SAND | APEX | 5-day limit | 2026-10-25 | 2026-10-30 | 5 | 182.0% | 0.07 | $4,320 | $11.75 | -$69.97 | $5.64 | -$63.86 |
| 8 | BLUR | GRIFFAIN | 5-day limit | 2026-10-30 | 2026-11-04 | 5 | 282.2% | 0.14 | $4,289 | $188.35 | $324.23 | $5.65 | $506.93 |
| 9 | BLUR | XMR | 5-day limit | 2026-11-04 | 2026-11-09 | 5 | 318.4% | -0.12 | $4,541 | $53.32 | -$349.36 | $2.15 | -$298.19 |
| 10 | BLUR | XMR | 5-day limit | 2026-11-09 | 2026-11-14 | 5 | 331.4% | -0.08 | $4,391 | $94.71 | $405.28 | $2.15 | $497.83 |
| 11 | INIT | XMR | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 334.0% | -0.13 | $4,641 | $300.52 | -$118.77 | $2.43 | $179.32 |
| 12 | INIT | XMR | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 415.8% | -0.01 | $4,730 | $498.86 | -$674.75 | $2.36 | -$178.26 |
| 13 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $4,642 | $291.90 | $383.38 | $2.48 | $672.80 |
| 14 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $4,977 | $1.04 | $149.52 | $2.41 | $148.15 |
| 15 | INIT | RESOLV | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 565.2% | 0.15 | $5,052 | $13.72 | $2,128.99 | $4.36 | $2,138.35 |
| 16 | INIT | XMR | 5-day limit | 2026-12-04 | 2026-12-09 | 5 | 568.0% | -0.14 | $6,121 | $37.71 | $1,573.62 | $5.68 | $1,605.66 |
| 17 | INIT | SAGA | 5-day limit | 2026-12-09 | 2026-12-14 | 5 | 671.2% | 0.31 | $6,925 | $174.63 | $1,371.81 | $6.66 | $1,539.77 |
| 18 | BIGTIME | SAGA | 5-day limit | 2026-12-14 | 2026-12-19 | 5 | 563.6% | 0.03 | $7,695 | $153.02 | $329.28 | $7.53 | $474.77 |
| 19 | MEME | SAGA | 5-day limit | 2026-12-19 | 2026-12-24 | 5 | 648.7% | 0.22 | $7,932 | $327.63 | $557.17 | $7.20 | $877.60 |
| 20 | MEME | XTEN | 5-day limit | 2026-12-24 | 2026-12-29 | 5 | 636.9% | -0.25 | $8,371 | $158.92 | $199.84 | $11.42 | $347.34 |
| 21 | INIT | MEGA | end of test | 2026-12-29 | 2026-12-31 | 2 | 898.0% | -0.12 | $8,547 | $210.56 | -$807.45 | $15.66 | -$612.55 |

### Original rule, 2x, 90 days

21 trades, 13 profitable. Final value $24,803.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | ACE | AZTEC | under 9% APY | 2026-10-02 | 2026-10-06 | 4 | 253.3% | -0.10 | $10,000 | $33.16 | $599.71 | $18.10 | $614.76 |
| 2 | SOPH | GOAT | under 9% APY | 2026-10-06 | 2026-10-08 | 2 | 171.5% | 0.15 | $10,624 | $7.74 | $482.77 | $18.62 | $471.89 |
| 3 | SAND | APEX | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 126.8% | -0.01 | $11,096 | $131.72 | -$2,085.87 | $14.76 | -$1,968.91 |
| 4 | SAND | GRIFFAIN | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 134.3% | -0.17 | $9,123 | $9.87 | -$3.67 | $12.07 | -$5.87 |
| 5 | BLUR | APEX | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 143.5% | 0.35 | $9,120 | $287.63 | -$1,399.23 | $15.99 | -$1,127.59 |
| 6 | SAND | GRIFFAIN | under 9% APY | 2026-10-21 | 2026-10-25 | 4 | 187.6% | -0.18 | $7,992 | $32.85 | -$673.12 | $10.56 | -$650.84 |
| 7 | SAND | APEX | 5-day limit | 2026-10-25 | 2026-10-30 | 5 | 182.0% | 0.07 | $7,337 | $19.96 | -$118.84 | $9.45 | -$108.34 |
| 8 | BLUR | GRIFFAIN | 5-day limit | 2026-10-30 | 2026-11-04 | 5 | 282.2% | 0.14 | $7,231 | $317.58 | $546.69 | $9.53 | $854.75 |
| 9 | BLUR | XMR | 5-day limit | 2026-11-04 | 2026-11-09 | 5 | 318.4% | -0.12 | $8,083 | $94.90 | -$621.83 | $4.07 | -$531.00 |
| 10 | BLUR | XMR | 5-day limit | 2026-11-09 | 2026-11-14 | 5 | 331.4% | -0.08 | $7,549 | $162.81 | $696.71 | $3.53 | $856.00 |
| 11 | INIT | XMR | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 334.0% | -0.13 | $8,408 | $544.46 | -$215.17 | $4.57 | $324.72 |
| 12 | INIT | XMR | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 415.8% | -0.01 | $8,730 | $920.73 | -$1,245.38 | $4.50 | -$329.14 |
| 13 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $8,404 | $528.52 | $694.15 | $4.34 | $1,218.33 |
| 14 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $9,619 | $2.01 | $288.97 | $5.03 | $285.95 |
| 15 | INIT | RESOLV | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 565.2% | 0.15 | $9,909 | $26.91 | $4,175.63 | $8.26 | $4,194.27 |
| 16 | INIT | XMR | 5-day limit | 2026-12-04 | 2026-12-09 | 5 | 568.0% | -0.14 | $14,103 | $86.87 | $3,625.44 | $13.15 | $3,699.17 |
| 17 | INIT | SAGA | 5-day limit | 2026-12-09 | 2026-12-14 | 5 | 671.2% | 0.31 | $17,804 | $448.99 | $3,527.16 | $17.37 | $3,958.78 |
| 18 | BIGTIME | SAGA | 5-day limit | 2026-12-14 | 2026-12-19 | 5 | 563.6% | 0.03 | $21,766 | $432.85 | $931.43 | $22.05 | $1,342.23 |
| 19 | MEME | SAGA | 5-day limit | 2026-12-19 | 2026-12-24 | 5 | 648.7% | 0.22 | $23,109 | $954.51 | $1,623.24 | $21.28 | $2,556.48 |
| 20 | MEME | XTEN | 5-day limit | 2026-12-24 | 2026-12-29 | 5 | 636.9% | -0.25 | $25,666 | $487.26 | $612.72 | $35.58 | $1,064.40 |
| 21 | INIT | MEGA | end of test | 2026-12-29 | 2026-12-31 | 2 | 898.0% | -0.12 | $26,743 | $658.85 | -$2,526.60 | $49.00 | -$1,916.74 |

### Original rule, 3x, 90 days

21 trades, 13 profitable. Final value $34,518.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | ACE | AZTEC | under 9% APY | 2026-10-02 | 2026-10-06 | 4 | 253.3% | -0.10 | $15,000 | $49.74 | $899.56 | $27.16 | $922.14 |
| 2 | SOPH | GOAT | under 9% APY | 2026-10-06 | 2026-10-08 | 2 | 171.5% | 0.15 | $16,404 | $11.95 | $745.42 | $28.76 | $728.62 |
| 3 | SAND | APEX | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 126.8% | -0.01 | $17,497 | $207.71 | -$3,289.26 | $23.55 | -$3,105.10 |
| 4 | SAND | GRIFFAIN | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 134.3% | -0.17 | $12,830 | $13.88 | -$5.16 | $16.60 | -$7.88 |
| 5 | BLUR | APEX | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 143.5% | 0.35 | $12,823 | $404.43 | -$1,967.44 | $22.49 | -$1,585.50 |
| 6 | SAND | GRIFFAIN | under 9% APY | 2026-10-21 | 2026-10-25 | 4 | 187.6% | -0.18 | $10,445 | $42.93 | -$879.71 | $13.80 | -$850.58 |
| 7 | SAND | APEX | 5-day limit | 2026-10-25 | 2026-10-30 | 5 | 182.0% | 0.07 | $9,159 | $24.92 | -$148.36 | $11.62 | -$135.07 |
| 8 | BLUR | GRIFFAIN | 5-day limit | 2026-10-30 | 2026-11-04 | 5 | 282.2% | 0.14 | $8,961 | $393.56 | $677.49 | $11.81 | $1,059.25 |
| 9 | BLUR | XMR | 5-day limit | 2026-11-04 | 2026-11-09 | 5 | 318.4% | -0.12 | $10,544 | $123.80 | -$811.20 | $5.68 | -$693.08 |
| 10 | BLUR | XMR | 5-day limit | 2026-11-09 | 2026-11-14 | 5 | 331.4% | -0.08 | $9,500 | $204.89 | $876.75 | $4.30 | $1,077.33 |
| 11 | INIT | XMR | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 334.0% | -0.13 | $11,121 | $720.15 | -$284.60 | $6.24 | $429.31 |
| 12 | INIT | XMR | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 415.8% | -0.01 | $11,759 | $1,240.27 | -$1,677.58 | $6.23 | -$443.55 |
| 13 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $11,102 | $698.15 | $916.93 | $5.65 | $1,609.43 |
| 14 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $13,508 | $2.82 | $405.81 | $7.71 | $400.92 |
| 15 | INIT | RESOLV | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 565.2% | 0.15 | $14,119 | $38.34 | $5,949.48 | $11.85 | $5,975.97 |
| 16 | INIT | XMR | 5-day limit | 2026-12-04 | 2026-12-09 | 5 | 568.0% | -0.14 | $23,081 | $142.18 | $5,933.62 | $22.72 | $6,053.08 |
| 17 | INIT | SAGA | 5-day limit | 2026-12-09 | 2026-12-14 | 5 | 671.2% | 0.31 | $32,168 | $811.22 | $6,372.72 | $32.71 | $7,151.23 |
| 18 | BIGTIME | SAGA | 5-day limit | 2026-12-14 | 2026-12-19 | 5 | 563.6% | 0.03 | $42,905 | $853.21 | $1,836.01 | $44.69 | $2,644.53 |
| 19 | MEME | SAGA | 5-day limit | 2026-12-19 | 2026-12-24 | 5 | 648.7% | 0.22 | $46,876 | $1,936.20 | $3,292.69 | $43.71 | $5,185.18 |
| 20 | MEME | XTEN | 5-day limit | 2026-12-24 | 2026-12-29 | 5 | 636.9% | -0.25 | $54,655 | $1,037.63 | $1,304.78 | $76.86 | $2,265.55 |
| 21 | INIT | MEGA | end of test | 2026-12-29 | 2026-12-31 | 2 | 898.0% | -0.12 | $58,097 | $1,431.28 | -$5,488.76 | $106.44 | -$4,163.92 |

### Hedged rule, 1x with limits, 180 days

46 trades, 27 profitable. Final value $11,814.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | TNSR | HEMI | under 9% APY | 2026-07-04 | 2026-07-09 | 5 | 169.1% | 0.20 | $1,820 | $4.58 | $106.34 | $2.41 | $108.51 |
| 2 | BLUR | HEMI | under 9% APY | 2026-07-09 | 2026-07-11 | 2 | 176.0% | 0.33 | $2,283 | $2.51 | -$47.78 | $2.41 | -$47.68 |
| 3 | BLUR | ZRO | 5-day limit | 2026-07-11 | 2026-07-16 | 5 | 139.4% | 0.40 | $2,566 | $13.66 | -$43.88 | $3.28 | -$33.49 |
| 4 | TNSR | CASHCAT | 5-day limit | 2026-07-16 | 2026-07-21 | 5 | 446.5% | 0.30 | $941 | $14.68 | $230.15 | $1.26 | $243.57 |
| 5 | BLUR | CASHCAT | 5-day limit | 2026-07-21 | 2026-07-26 | 5 | 371.9% | -0.06 | $882 | $12.11 | $204.97 | $0.48 | $216.59 |
| 6 | BLUR | CASHCAT | 5-day limit | 2026-07-26 | 2026-07-31 | 5 | 327.4% | -0.11 | $1,054 | $7.33 | $34.23 | $0.31 | $41.25 |
| 7 | BLUR | CASHCAT | 5-day limit | 2026-07-31 | 2026-08-05 | 5 | 291.0% | 0.24 | $984 | $4.03 | -$645.51 | $0.78 | -$642.25 |
| 8 | ACE | CASHCAT | 5-day limit | 2026-08-05 | 2026-08-10 | 5 | 286.6% | 0.15 | $800 | $203.23 | $25.92 | $0.92 | $228.23 |
| 9 | ACE | CASHCAT | intraday limit | 2026-08-10 | 2026-08-15 | 5 | 448.7% | 0.11 | $736 | $23.03 | $799.44 | $0.59 | $821.88 |
| 10 | ACE | SAGA | 5-day limit | 2026-08-15 | 2026-08-20 | 5 | 412.8% | 0.41 | $913 | $100.76 | -$262.92 | $0.46 | -$162.62 |
| 11 | ACE | SAGA | 5-day limit | 2026-08-20 | 2026-08-25 | 5 | 560.2% | 0.41 | $846 | $80.54 | $7.67 | $0.17 | $88.05 |
| 12 | ACE | SAGA | 5-day limit | 2026-08-25 | 2026-08-30 | 5 | 590.0% | 0.27 | $827 | $40.21 | -$61.17 | $0.00 | -$20.96 |
| 13 | ACE | SAGA | 5-day limit | 2026-08-30 | 2026-09-04 | 5 | 582.1% | 0.26 | $830 | $72.37 | -$37.46 | $0.03 | $34.89 |
| 14 | ACE | SAGA | 5-day limit | 2026-09-04 | 2026-09-09 | 5 | 632.3% | 0.27 | $812 | $60.25 | -$55.35 | $0.38 | $4.52 |
| 15 | ACE | PONS | 5-day limit | 2026-09-09 | 2026-09-14 | 5 | 587.5% | -0.02 | $850 | $19.03 | $158.27 | $0.69 | $176.61 |
| 16 | ACE | PUMP | 5-day limit | 2026-09-14 | 2026-09-19 | 5 | 552.7% | 0.57 | $1,874 | $53.77 | -$307.61 | $3.27 | -$257.11 |
| 17 | SKR | USELESS | intraday limit | 2026-09-19 | 2026-09-22 22:00 | 3.9 | 412.3% | 0.47 | $2,146 | $17.01 | -$250.39 | $4.14 | -$237.52 |
| 18 | ACE | SKY | under 9% APY | 2026-09-22 22:00 | 2026-09-25 | 2.1 | 372.0% | 0.44 | $2,883 | $6.44 | $122.95 | $5.38 | $124.01 |
| 19 | SKR | XMR | under 9% APY | 2026-09-25 | 2026-09-27 | 2 | 434.0% | 0.20 | $933 | $0.51 | -$29.31 | $1.25 | -$30.06 |
| 20 | SKR | MNT | under 9% APY | 2026-09-27 | 2026-09-29 | 2 | 406.9% | 0.35 | $965 | $0.74 | -$4.55 | $0.88 | -$4.69 |
| 21 | SKR | GOAT | 5-day limit | 2026-09-29 | 2026-10-04 | 5 | 419.8% | 0.20 | $2,735 | $15.24 | -$211.21 | $3.20 | -$199.16 |
| 22 | ACE | GOAT | under 9% APY | 2026-10-04 | 2026-10-08 | 4 | 196.7% | 0.15 | $3,264 | $9.57 | $210.41 | $3.60 | $216.38 |
| 23 | SAND | GOAT | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 131.5% | 0.12 | $1,866 | $22.16 | -$260.18 | $0.84 | -$238.85 |
| 24 | SAND | GOAT | intraday limit | 2026-10-13 | 2026-10-15 13:00 | 2.5 | 143.8% | 0.19 | $1,827 | $2.02 | -$148.09 | $1.79 | -$147.86 |
| 25 | MINA | APEX | 5-day limit | 2026-10-15 13:00 | 2026-10-20 | 4.5 | 118.8% | 0.31 | $1,017 | $5.42 | -$89.31 | $1.85 | -$85.74 |
| 26 | BLUR | GOAT | 5-day limit | 2026-10-20 | 2026-10-25 | 5 | 175.6% | 0.51 | $1,622 | $12.26 | -$220.82 | $1.46 | -$210.02 |
| 27 | BLUR | GOAT | under 9% APY | 2026-10-25 | 2026-10-27 | 2 | 174.1% | 0.51 | $1,735 | $1.27 | -$68.42 | $1.73 | -$68.88 |
| 28 | SAND | APE | under 9% APY | 2026-10-27 | 2026-10-28 | 1 | 165.2% | 0.58 | $1,037 | $0.13 | -$18.05 | $1.86 | -$19.79 |
| 29 | BLUR | GOAT | 5-day limit | 2026-10-28 | 2026-11-02 | 5 | 170.0% | 0.51 | $1,729 | $237.03 | $149.67 | $2.36 | $384.34 |
| 30 | BLUR | PNUT | under 9% APY | 2026-11-02 | 2026-11-07 | 5 | 300.6% | 0.70 | $1,782 | $13.51 | $43.40 | $1.56 | $55.35 |
| 31 | BLUR | GOAT | 5-day limit | 2026-11-07 | 2026-11-12 | 5 | 319.6% | 0.58 | $1,601 | $8.88 | -$36.56 | $0.72 | -$28.39 |
| 32 | BLUR | GOAT | under 9% APY | 2026-11-12 | 2026-11-13 | 1 | 316.1% | 0.55 | $2,236 | $0.10 | $66.42 | $1.69 | $64.82 |
| 33 | BLUR | SAGA | under 9% APY | 2026-11-13 | 2026-11-14 | 1 | 276.5% | 0.54 | $2,328 | $0.09 | $65.68 | $3.11 | $62.66 |
| 34 | INIT | XTEN | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 287.2% | 0.59 | $1,151 | $78.16 | -$23.65 | $1.53 | $52.98 |
| 35 | INIT | SAGA | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 423.4% | 0.13 | $1,290 | $168.34 | -$166.05 | $0.68 | $1.61 |
| 36 | INIT | SAGA | intraday limit | 2026-11-24 | 2026-11-27 14:00 | 3.6 | 592.7% | 0.15 | $1,316 | $79.59 | $299.57 | $1.60 | $377.56 |
| 37 | MOVE | GOAT | intraday limit | 2026-11-27 14:00 | 2026-11-28 16:00 | 1.1 | 153.3% | 0.89 | $5,435 | $41.44 | -$297.01 | $9.56 | -$265.12 |
| 38 | INIT | SAGA | under 9% APY | 2026-11-28 16:00 | 2026-11-30 | 1.3 | 653.0% | 0.30 | $1,081 | $1.04 | $19.27 | $1.46 | $18.85 |
| 39 | INIT | GOAT | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 557.4% | 0.34 | $1,099 | $3.23 | $357.90 | $1.15 | $359.97 |
| 40 | INIT | CASHCAT | under 9% APY | 2026-12-04 | 2026-12-06 | 2 | 548.3% | 0.05 | $983 | $1.33 | $27.54 | $0.84 | $28.03 |
| 41 | INIT | SAGA | 5-day limit | 2026-12-06 | 2026-12-11 | 5 | 652.2% | 0.24 | $1,147 | $40.90 | $237.10 | $0.66 | $277.33 |
| 42 | INIT | SAGA | intraday limit | 2026-12-11 | 2026-12-13 23:00 | 3.0 | 559.2% | 0.30 | $1,440 | $18.49 | $131.49 | $1.53 | $148.45 |
| 43 | BIGTIME | VVV | 5-day limit | 2026-12-13 23:00 | 2026-12-18 | 4.0 | 417.3% | 0.47 | $2,055 | $40.76 | -$125.16 | $3.85 | -$88.26 |
| 44 | MEME | SAGA | 5-day limit | 2026-12-18 | 2026-12-23 | 5 | 656.4% | 0.22 | $1,217 | $47.39 | $109.75 | $1.14 | $156.00 |
| 45 | MEME | SAGA | under 9% APY | 2026-12-23 | 2026-12-27 | 4 | 662.3% | 0.22 | $1,229 | $17.52 | $171.91 | $1.01 | $188.42 |
| 46 | INIT | XTEN | end of test | 2026-12-27 | 2026-12-31 | 4 | 775.3% | 0.35 | $1,898 | $307.18 | -$182.05 | $3.29 | $121.84 |

### Hedged rule, 0.5x, 180 days

44 trades, 27 profitable. Final value $17,690.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | TNSR | HEMI | under 9% APY | 2026-07-04 | 2026-07-09 | 5 | 169.1% | 0.20 | $2,500 | $6.30 | $146.09 | $3.31 | $149.07 |
| 2 | BLUR | HEMI | under 9% APY | 2026-07-09 | 2026-07-11 | 2 | 176.0% | 0.33 | $2,538 | $2.79 | -$53.10 | $2.53 | -$52.84 |
| 3 | BLUR | ZRO | 5-day limit | 2026-07-11 | 2026-07-16 | 5 | 139.4% | 0.40 | $2,524 | $13.44 | -$43.16 | $3.13 | -$32.85 |
| 4 | TNSR | CASHCAT | 5-day limit | 2026-07-16 | 2026-07-21 | 5 | 446.5% | 0.30 | $2,516 | $39.24 | $615.29 | $3.37 | $651.17 |
| 5 | BLUR | CASHCAT | 5-day limit | 2026-07-21 | 2026-07-26 | 5 | 371.9% | -0.06 | $2,679 | $36.80 | $622.86 | $1.58 | $658.08 |
| 6 | BLUR | CASHCAT | 5-day limit | 2026-07-26 | 2026-07-31 | 5 | 327.4% | -0.11 | $2,843 | $19.76 | $92.35 | $0.58 | $111.54 |
| 7 | BLUR | CASHCAT | 5-day limit | 2026-07-31 | 2026-08-05 | 5 | 291.0% | 0.24 | $2,871 | $11.77 | -$1,883.39 | $2.41 | -$1,874.02 |
| 8 | ACE | CASHCAT | 5-day limit | 2026-08-05 | 2026-08-10 | 5 | 286.6% | 0.15 | $2,403 | $610.70 | $77.89 | $2.45 | $686.14 |
| 9 | ACE | CASHCAT | 5-day limit | 2026-08-10 | 2026-08-15 | 5 | 448.7% | 0.11 | $2,574 | $80.54 | $2,795.63 | $2.03 | $2,874.14 |
| 10 | ACE | SAGA | 5-day limit | 2026-08-15 | 2026-08-20 | 5 | 412.8% | 0.41 | $3,293 | $363.37 | -$948.17 | $1.60 | -$586.40 |
| 11 | ACE | SAGA | 5-day limit | 2026-08-20 | 2026-08-25 | 5 | 560.2% | 0.41 | $3,146 | $299.58 | $28.54 | $0.51 | $327.61 |
| 12 | ACE | SAGA | 5-day limit | 2026-08-25 | 2026-08-30 | 5 | 590.0% | 0.27 | $3,228 | $157.00 | -$238.80 | $0.03 | -$81.83 |
| 13 | ACE | SAGA | 5-day limit | 2026-08-30 | 2026-09-04 | 5 | 582.1% | 0.26 | $3,207 | $279.76 | -$144.81 | $0.08 | $134.87 |
| 14 | ACE | SAGA | 5-day limit | 2026-09-04 | 2026-09-09 | 5 | 632.3% | 0.27 | $3,241 | $240.39 | -$220.84 | $1.58 | $17.96 |
| 15 | ACE | PONS | 5-day limit | 2026-09-09 | 2026-09-14 | 5 | 587.5% | -0.02 | $3,246 | $72.70 | $604.65 | $2.59 | $674.77 |
| 16 | ACE | PUMP | 5-day limit | 2026-09-14 | 2026-09-19 | 5 | 552.7% | 0.57 | $3,415 | $98.00 | -$560.60 | $5.29 | -$467.90 |
| 17 | SKR | USELESS | 5-day limit | 2026-09-19 | 2026-09-24 | 5 | 412.3% | 0.47 | $3,298 | $30.50 | $125.48 | $3.02 | $152.96 |
| 18 | SKR | USELESS | under 9% APY | 2026-09-24 | 2026-09-25 | 1 | 430.3% | 0.53 | $3,336 | -$0.01 | $163.67 | $1.44 | $162.22 |
| 19 | SKR | XMR | under 9% APY | 2026-09-25 | 2026-09-27 | 2 | 434.0% | 0.20 | $3,377 | $1.83 | -$106.09 | $3.03 | -$107.29 |
| 20 | SKR | MNT | under 9% APY | 2026-09-27 | 2026-09-29 | 2 | 406.9% | 0.35 | $3,350 | $2.57 | -$15.79 | $3.00 | -$16.23 |
| 21 | SKR | GOAT | 5-day limit | 2026-09-29 | 2026-10-04 | 5 | 419.8% | 0.20 | $3,346 | $18.65 | -$258.41 | $3.03 | -$242.79 |
| 22 | ACE | GOAT | under 9% APY | 2026-10-04 | 2026-10-08 | 4 | 196.7% | 0.15 | $3,285 | $9.63 | $211.76 | $2.91 | $218.48 |
| 23 | SAND | GOAT | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 131.5% | 0.12 | $3,340 | $39.67 | -$465.65 | $1.67 | -$427.65 |
| 24 | SAND | GOAT | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 143.8% | 0.19 | $3,232 | $3.63 | -$235.17 | $1.80 | -$233.34 |
| 25 | BLUR | GOAT | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 147.4% | 0.56 | $3,174 | $97.91 | -$248.28 | $1.43 | -$151.80 |
| 26 | BLUR | GOAT | 5-day limit | 2026-10-21 | 2026-10-26 | 5 | 175.3% | 0.47 | $3,136 | $17.92 | -$417.61 | $0.22 | -$399.91 |
| 27 | BLUR | GOAT | under 9% APY | 2026-10-26 | 2026-10-27 | 1 | 173.3% | 0.51 | $3,036 | $0.38 | -$40.47 | $2.98 | -$43.06 |
| 28 | SAND | APE | under 9% APY | 2026-10-27 | 2026-10-28 | 1 | 165.2% | 0.58 | $3,026 | $0.37 | -$52.68 | $5.44 | -$57.75 |
| 29 | BLUR | GOAT | 5-day limit | 2026-10-28 | 2026-11-02 | 5 | 170.0% | 0.51 | $3,012 | $412.82 | $260.67 | $4.08 | $669.41 |
| 30 | BLUR | PNUT | under 9% APY | 2026-11-02 | 2026-11-07 | 5 | 300.6% | 0.70 | $3,179 | $24.10 | $77.40 | $2.73 | $98.77 |
| 31 | BLUR | GOAT | 5-day limit | 2026-11-07 | 2026-11-12 | 5 | 319.6% | 0.58 | $3,203 | $17.77 | -$73.13 | $1.55 | -$56.90 |
| 32 | BLUR | GOAT | under 9% APY | 2026-11-12 | 2026-11-13 | 1 | 316.1% | 0.55 | $3,189 | $0.14 | $94.72 | $1.67 | $93.19 |
| 33 | BLUR | SAGA | under 9% APY | 2026-11-13 | 2026-11-14 | 1 | 276.5% | 0.54 | $3,212 | $0.13 | $90.64 | $4.25 | $86.52 |
| 34 | INIT | XTEN | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 287.2% | 0.59 | $3,234 | $219.67 | -$66.48 | $4.30 | $148.90 |
| 35 | INIT | SAGA | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 423.4% | 0.13 | $3,271 | $426.95 | -$421.14 | $1.59 | $4.22 |
| 36 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $3,272 | $205.76 | $270.24 | $0.43 | $475.57 |
| 37 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $3,391 | $0.71 | $101.87 | $1.60 | $100.97 |
| 38 | INIT | GOAT | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 557.4% | 0.34 | $3,416 | $10.03 | $1,112.72 | $3.29 | $1,119.45 |
| 39 | INIT | CASHCAT | under 9% APY | 2026-12-04 | 2026-12-06 | 2 | 548.3% | 0.05 | $3,696 | $5.00 | $103.54 | $3.15 | $105.40 |
| 40 | INIT | SAGA | 5-day limit | 2026-12-06 | 2026-12-11 | 5 | 652.2% | 0.24 | $3,723 | $132.75 | $769.65 | $2.34 | $900.06 |
| 41 | INIT | SAGA | 5-day limit | 2026-12-11 | 2026-12-16 | 5 | 559.2% | 0.30 | $3,947 | $56.11 | $502.84 | $1.96 | $556.99 |
| 42 | MEME | SAGA | 5-day limit | 2026-12-16 | 2026-12-21 | 5 | 638.3% | 0.22 | $4,087 | $210.03 | -$393.73 | $2.06 | -$185.76 |
| 43 | MEME | SAGA | 5-day limit | 2026-12-21 | 2026-12-26 | 5 | 640.9% | 0.21 | $4,040 | $164.39 | $910.18 | $2.06 | $1,072.51 |
| 44 | INIT | SAGA | under 9% APY | 2026-12-26 | 2026-12-31 | 5 | 683.1% | 0.22 | $4,309 | $1,062.00 | -$598.87 | $5.84 | $457.29 |

### Hedged rule, 1x, 180 days

44 trades, 27 profitable. Final value $27,511.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | TNSR | HEMI | under 9% APY | 2026-07-04 | 2026-07-09 | 5 | 169.1% | 0.20 | $5,000 | $12.60 | $292.17 | $6.62 | $298.15 |
| 2 | BLUR | HEMI | under 9% APY | 2026-07-09 | 2026-07-11 | 2 | 176.0% | 0.33 | $5,150 | $5.66 | -$107.77 | $5.19 | -$107.29 |
| 3 | BLUR | ZRO | 5-day limit | 2026-07-11 | 2026-07-16 | 5 | 139.4% | 0.40 | $5,097 | $27.13 | -$87.14 | $6.32 | -$66.33 |
| 4 | TNSR | CASHCAT | 5-day limit | 2026-07-16 | 2026-07-21 | 5 | 446.5% | 0.30 | $5,064 | $78.98 | $1,238.31 | $6.78 | $1,310.51 |
| 5 | BLUR | CASHCAT | 5-day limit | 2026-07-21 | 2026-07-26 | 5 | 371.9% | -0.06 | $5,719 | $78.56 | $1,329.61 | $3.48 | $1,404.69 |
| 6 | BLUR | CASHCAT | 5-day limit | 2026-07-26 | 2026-07-31 | 5 | 327.4% | -0.11 | $6,420 | $44.63 | $208.53 | $1.55 | $251.61 |
| 7 | BLUR | CASHCAT | 5-day limit | 2026-07-31 | 2026-08-05 | 5 | 291.0% | 0.24 | $6,546 | $26.83 | -$4,293.92 | $6.02 | -$4,273.11 |
| 8 | ACE | CASHCAT | 5-day limit | 2026-08-05 | 2026-08-10 | 5 | 286.6% | 0.15 | $4,412 | $1,121.20 | $143.01 | $4.21 | $1,259.99 |
| 9 | ACE | CASHCAT | 5-day limit | 2026-08-10 | 2026-08-15 | 5 | 448.7% | 0.11 | $5,040 | $157.68 | $5,473.33 | $3.35 | $5,627.67 |
| 10 | ACE | SAGA | 5-day limit | 2026-08-15 | 2026-08-20 | 5 | 412.8% | 0.41 | $7,855 | $866.70 | -$2,261.55 | $3.98 | -$1,398.82 |
| 11 | ACE | SAGA | 5-day limit | 2026-08-20 | 2026-08-25 | 5 | 560.2% | 0.41 | $7,154 | $681.22 | $64.90 | $0.88 | $745.24 |
| 12 | ACE | SAGA | 5-day limit | 2026-08-25 | 2026-08-30 | 5 | 590.0% | 0.27 | $7,526 | $366.07 | -$556.80 | $0.09 | -$190.82 |
| 13 | ACE | SAGA | 5-day limit | 2026-08-30 | 2026-09-04 | 5 | 582.1% | 0.26 | $7,431 | $648.12 | -$335.47 | $0.16 | $312.48 |
| 14 | ACE | SAGA | 5-day limit | 2026-09-04 | 2026-09-09 | 5 | 632.3% | 0.27 | $7,587 | $562.70 | -$516.95 | $3.77 | $41.98 |
| 15 | ACE | PONS | 5-day limit | 2026-09-09 | 2026-09-14 | 5 | 587.5% | -0.02 | $7,610 | $170.44 | $1,417.49 | $6.08 | $1,581.85 |
| 16 | ACE | PUMP | 5-day limit | 2026-09-14 | 2026-09-19 | 5 | 552.7% | 0.57 | $8,400 | $241.08 | -$1,379.10 | $13.17 | -$1,151.20 |
| 17 | SKR | USELESS | 5-day limit | 2026-09-19 | 2026-09-24 | 5 | 412.3% | 0.47 | $7,828 | $72.39 | $297.81 | $7.14 | $363.06 |
| 18 | SKR | USELESS | under 9% APY | 2026-09-24 | 2026-09-25 | 1 | 430.3% | 0.53 | $8,005 | -$0.02 | $392.78 | $3.49 | $389.26 |
| 19 | SKR | XMR | under 9% APY | 2026-09-25 | 2026-09-27 | 2 | 434.0% | 0.20 | $8,201 | $4.44 | -$257.67 | $7.40 | -$260.63 |
| 20 | SKR | MNT | under 9% APY | 2026-09-27 | 2026-09-29 | 2 | 406.9% | 0.35 | $8,071 | $6.19 | -$38.05 | $7.21 | -$39.07 |
| 21 | SKR | GOAT | 5-day limit | 2026-09-29 | 2026-10-04 | 5 | 419.8% | 0.20 | $8,051 | $44.88 | -$621.87 | $7.35 | -$584.34 |
| 22 | ACE | GOAT | under 9% APY | 2026-10-04 | 2026-10-08 | 4 | 196.7% | 0.15 | $7,759 | $22.75 | $500.20 | $6.88 | $516.07 |
| 23 | SAND | GOAT | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 131.5% | 0.12 | $8,017 | $95.23 | -$1,117.86 | $4.06 | -$1,026.69 |
| 24 | SAND | GOAT | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 143.8% | 0.19 | $7,502 | $8.42 | -$545.83 | $4.03 | -$541.44 |
| 25 | BLUR | GOAT | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 147.4% | 0.56 | $7,233 | $223.09 | -$565.74 | $3.25 | -$345.90 |
| 26 | BLUR | GOAT | 5-day limit | 2026-10-21 | 2026-10-26 | 5 | 175.3% | 0.47 | $7,058 | $40.32 | -$939.94 | $0.43 | -$900.05 |
| 27 | BLUR | GOAT | under 9% APY | 2026-10-26 | 2026-10-27 | 1 | 173.3% | 0.51 | $6,608 | $0.83 | -$88.09 | $6.30 | -$93.55 |
| 28 | SAND | APE | under 9% APY | 2026-10-27 | 2026-10-28 | 1 | 165.2% | 0.58 | $6,565 | $0.81 | -$114.29 | $11.80 | -$125.28 |
| 29 | BLUR | GOAT | 5-day limit | 2026-10-28 | 2026-11-02 | 5 | 170.0% | 0.51 | $6,502 | $891.30 | $562.80 | $8.75 | $1,445.34 |
| 30 | BLUR | PNUT | under 9% APY | 2026-11-02 | 2026-11-07 | 5 | 300.6% | 0.70 | $7,223 | $54.76 | $175.89 | $6.30 | $224.35 |
| 31 | BLUR | GOAT | 5-day limit | 2026-11-07 | 2026-11-12 | 5 | 319.6% | 0.58 | $7,335 | $40.70 | -$167.46 | $3.57 | -$130.33 |
| 32 | BLUR | GOAT | under 9% APY | 2026-11-12 | 2026-11-13 | 1 | 316.1% | 0.55 | $7,269 | $0.31 | $215.92 | $3.77 | $212.46 |
| 33 | BLUR | SAGA | under 9% APY | 2026-11-13 | 2026-11-14 | 1 | 276.5% | 0.54 | $7,377 | $0.30 | $208.14 | $9.78 | $198.66 |
| 34 | INIT | XTEN | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 287.2% | 0.59 | $7,477 | $507.87 | -$153.70 | $9.93 | $344.24 |
| 35 | INIT | SAGA | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 423.4% | 0.13 | $7,648 | $998.21 | -$984.62 | $3.75 | $9.84 |
| 36 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $7,651 | $481.17 | $631.96 | $0.88 | $1,112.25 |
| 37 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $8,207 | $1.71 | $246.57 | $3.97 | $244.31 |
| 38 | INIT | GOAT | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 557.4% | 0.34 | $8,331 | $24.45 | $2,713.56 | $7.72 | $2,730.29 |
| 39 | INIT | CASHCAT | under 9% APY | 2026-12-04 | 2026-12-06 | 2 | 548.3% | 0.05 | $9,697 | $13.13 | $271.63 | $8.26 | $276.50 |
| 40 | INIT | SAGA | 5-day limit | 2026-12-06 | 2026-12-11 | 5 | 652.2% | 0.24 | $9,835 | $350.73 | $2,033.39 | $5.71 | $2,378.40 |
| 41 | INIT | SAGA | 5-day limit | 2026-12-11 | 2026-12-16 | 5 | 559.2% | 0.30 | $11,023 | $156.69 | $1,404.12 | $5.50 | $1,555.31 |
| 42 | MEME | SAGA | 5-day limit | 2026-12-16 | 2026-12-21 | 5 | 638.3% | 0.22 | $11,803 | $606.54 | -$1,137.04 | $6.19 | -$536.68 |
| 43 | MEME | SAGA | 5-day limit | 2026-12-21 | 2026-12-26 | 5 | 640.9% | 0.21 | $11,532 | $469.22 | $2,597.96 | $5.81 | $3,061.37 |
| 44 | INIT | SAGA | under 9% APY | 2026-12-26 | 2026-12-31 | 5 | 683.1% | 0.22 | $13,065 | $3,220.26 | -$1,815.92 | $17.98 | $1,386.35 |

### Hedged rule, 2x, 180 days

7 trades, 4 profitable. Final value $0.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | TNSR | HEMI | under 9% APY | 2026-07-04 | 2026-07-09 | 5 | 169.1% | 0.20 | $10,000 | $25.19 | $584.35 | $13.24 | $596.30 |
| 2 | BLUR | HEMI | under 9% APY | 2026-07-09 | 2026-07-11 | 2 | 176.0% | 0.33 | $10,601 | $11.66 | -$221.82 | $10.84 | -$221.00 |
| 3 | BLUR | ZRO | 5-day limit | 2026-07-11 | 2026-07-16 | 5 | 139.4% | 0.40 | $10,381 | $55.26 | -$177.48 | $12.88 | -$135.10 |
| 4 | TNSR | CASHCAT | 5-day limit | 2026-07-16 | 2026-07-21 | 5 | 446.5% | 0.30 | $10,248 | $159.83 | $2,505.92 | $13.72 | $2,652.03 |
| 5 | BLUR | CASHCAT | 5-day limit | 2026-07-21 | 2026-07-26 | 5 | 371.9% | -0.06 | $12,897 | $177.16 | $2,998.56 | $8.24 | $3,167.48 |
| 6 | BLUR | CASHCAT | 5-day limit | 2026-07-26 | 2026-07-31 | 5 | 327.4% | -0.11 | $16,060 | $111.64 | $521.66 | $4.92 | $628.39 |
| 7 | BLUR | CASHCAT | liquidated | 2026-07-31 | 2026-08-05 | 5 | 291.0% | 0.24 | $16,688 | $68.41 | -$16,755.13 | $1.38 | -$16,688.10 |

### Hedged rule, 3x, 180 days

6 trades, 3 profitable. Final value $0.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | TNSR | HEMI | under 9% APY | 2026-07-04 | 2026-07-09 | 5 | 169.1% | 0.20 | $15,000 | $37.79 | $876.52 | $19.86 | $894.45 |
| 2 | BLUR | HEMI | under 9% APY | 2026-07-09 | 2026-07-11 | 2 | 176.0% | 0.33 | $16,351 | $17.98 | -$342.16 | $16.97 | -$341.14 |
| 3 | BLUR | ZRO | 5-day limit | 2026-07-11 | 2026-07-16 | 5 | 139.4% | 0.40 | $15,842 | $84.34 | -$270.86 | $19.65 | -$206.18 |
| 4 | TNSR | CASHCAT | 5-day limit | 2026-07-16 | 2026-07-21 | 5 | 446.5% | 0.30 | $15,539 | $242.35 | $3,799.69 | $20.81 | $4,021.23 |
| 5 | BLUR | CASHCAT | 5-day limit | 2026-07-21 | 2026-07-26 | 5 | 371.9% | -0.06 | $21,563 | $296.21 | $5,013.45 | $14.30 | $5,295.37 |
| 6 | BLUR | CASHCAT | liquidated | 2026-07-26 | 2026-07-30 | 4 | 327.4% | -0.11 | $29,496 | $169.16 | -$19,822.28 | $10.60 | -$19,663.73 |

### Hedged rule, 1x with limits, 90 days

26 trades, 17 profitable. Final value $11,051.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | ACE | APEX | under 9% APY | 2026-10-02 | 2026-10-03 | 1 | 266.3% | 0.26 | $2,273 | $0.00 | $100.05 | $3.04 | $97.00 |
| 2 | ACE | GOAT | under 9% APY | 2026-10-03 | 2026-10-08 | 5 | 226.5% | 0.18 | $3,164 | $14.47 | $23.19 | $3.67 | $33.99 |
| 3 | SAND | GOAT | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 131.5% | 0.12 | $1,772 | $21.05 | -$247.06 | $0.80 | -$226.81 |
| 4 | SAND | GOAT | intraday limit | 2026-10-13 | 2026-10-15 13:00 | 2.5 | 143.8% | 0.19 | $1,735 | $1.91 | -$140.62 | $1.70 | -$140.40 |
| 5 | MINA | APEX | 5-day limit | 2026-10-15 13:00 | 2026-10-20 | 4.5 | 118.8% | 0.31 | $1,931 | $10.30 | -$169.62 | $3.51 | -$162.83 |
| 6 | BLUR | GOAT | 5-day limit | 2026-10-20 | 2026-10-25 | 5 | 175.6% | 0.51 | $3,054 | $23.10 | -$415.89 | $3.81 | -$396.60 |
| 7 | BLUR | GOAT | under 9% APY | 2026-10-25 | 2026-10-27 | 2 | 174.1% | 0.51 | $1,599 | $1.17 | -$63.07 | $1.37 | -$63.27 |
| 8 | SAND | APE | under 9% APY | 2026-10-27 | 2026-10-28 | 1 | 165.2% | 0.58 | $956 | $0.12 | -$16.64 | $1.72 | -$18.24 |
| 9 | BLUR | GOAT | 5-day limit | 2026-10-28 | 2026-11-02 | 5 | 170.0% | 0.51 | $1,594 | $218.47 | $137.95 | $2.15 | $354.28 |
| 10 | BLUR | PNUT | under 9% APY | 2026-11-02 | 2026-11-07 | 5 | 300.6% | 0.70 | $3,285 | $24.91 | $80.00 | $3.57 | $101.33 |
| 11 | BLUR | GOAT | 5-day limit | 2026-11-07 | 2026-11-12 | 5 | 319.6% | 0.58 | $2,968 | $16.47 | -$67.75 | $1.34 | -$52.62 |
| 12 | BLUR | GOAT | under 9% APY | 2026-11-12 | 2026-11-13 | 1 | 316.1% | 0.55 | $4,132 | $0.18 | $122.75 | $3.12 | $119.81 |
| 13 | BLUR | SAGA | under 9% APY | 2026-11-13 | 2026-11-14 | 1 | 276.5% | 0.54 | $4,329 | $0.18 | $122.15 | $5.80 | $116.53 |
| 14 | INIT | XTEN | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 287.2% | 0.59 | $1,077 | $73.12 | -$22.13 | $1.43 | $49.56 |
| 15 | INIT | SAGA | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 423.4% | 0.13 | $1,206 | $157.46 | -$155.32 | $0.63 | $1.51 |
| 16 | INIT | SAGA | intraday limit | 2026-11-24 | 2026-11-27 14:00 | 3.6 | 592.7% | 0.15 | $1,231 | $74.45 | $280.21 | $1.49 | $353.17 |
| 17 | MOVE | GOAT | intraday limit | 2026-11-27 14:00 | 2026-11-28 16:00 | 1.1 | 153.3% | 0.89 | $5,084 | $38.76 | -$277.81 | $8.94 | -$247.99 |
| 18 | INIT | SAGA | under 9% APY | 2026-11-28 16:00 | 2026-11-30 | 1.3 | 653.0% | 0.30 | $1,011 | $0.97 | $18.02 | $1.37 | $17.63 |
| 19 | INIT | GOAT | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 557.4% | 0.34 | $1,028 | $3.02 | $334.77 | $1.08 | $336.71 |
| 20 | INIT | CASHCAT | under 9% APY | 2026-12-04 | 2026-12-06 | 2 | 548.3% | 0.05 | $920 | $1.24 | $25.76 | $0.78 | $26.22 |
| 21 | INIT | SAGA | 5-day limit | 2026-12-06 | 2026-12-11 | 5 | 652.2% | 0.24 | $1,073 | $38.25 | $221.77 | $0.62 | $259.41 |
| 22 | INIT | SAGA | intraday limit | 2026-12-11 | 2026-12-13 23:00 | 3.0 | 559.2% | 0.30 | $1,347 | $17.30 | $123.00 | $1.43 | $138.86 |
| 23 | BIGTIME | VVV | 5-day limit | 2026-12-13 23:00 | 2026-12-18 | 4.0 | 417.3% | 0.47 | $1,922 | $38.12 | -$117.07 | $3.60 | -$82.55 |
| 24 | MEME | SAGA | 5-day limit | 2026-12-18 | 2026-12-23 | 5 | 656.4% | 0.22 | $1,138 | $44.32 | $102.66 | $1.06 | $145.92 |
| 25 | MEME | SAGA | under 9% APY | 2026-12-23 | 2026-12-27 | 4 | 662.3% | 0.22 | $1,150 | $16.39 | $160.80 | $0.95 | $176.25 |
| 26 | INIT | XTEN | end of test | 2026-12-27 | 2026-12-31 | 4 | 775.3% | 0.35 | $1,775 | $287.33 | -$170.28 | $3.08 | $113.97 |

### Hedged rule, 0.5x, 90 days

24 trades, 16 profitable. Final value $13,422.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | ACE | APEX | under 9% APY | 2026-10-02 | 2026-10-03 | 1 | 266.3% | 0.26 | $2,500 | $0.00 | $110.06 | $3.36 | $106.70 |
| 2 | ACE | GOAT | under 9% APY | 2026-10-03 | 2026-10-08 | 5 | 226.5% | 0.18 | $2,527 | $11.56 | $18.52 | $2.21 | $27.87 |
| 3 | SAND | GOAT | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 131.5% | 0.12 | $2,534 | $30.10 | -$353.31 | $1.22 | -$324.44 |
| 4 | SAND | GOAT | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 143.8% | 0.19 | $2,453 | $2.75 | -$178.44 | $1.36 | -$177.05 |
| 5 | BLUR | GOAT | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 147.4% | 0.56 | $2,409 | $74.29 | -$188.38 | $1.08 | -$115.18 |
| 6 | BLUR | GOAT | 5-day limit | 2026-10-21 | 2026-10-26 | 5 | 175.3% | 0.47 | $2,379 | $13.59 | -$316.86 | $0.17 | -$303.44 |
| 7 | BLUR | GOAT | under 9% APY | 2026-10-26 | 2026-10-27 | 1 | 173.3% | 0.51 | $2,304 | $0.29 | -$30.71 | $2.26 | -$32.67 |
| 8 | SAND | APE | under 9% APY | 2026-10-27 | 2026-10-28 | 1 | 165.2% | 0.58 | $2,296 | $0.28 | -$39.97 | $4.13 | -$43.82 |
| 9 | BLUR | GOAT | 5-day limit | 2026-10-28 | 2026-11-02 | 5 | 170.0% | 0.51 | $2,285 | $313.23 | $197.79 | $3.10 | $507.92 |
| 10 | BLUR | PNUT | under 9% APY | 2026-11-02 | 2026-11-07 | 5 | 300.6% | 0.70 | $2,412 | $18.28 | $58.73 | $2.07 | $74.94 |
| 11 | BLUR | GOAT | 5-day limit | 2026-11-07 | 2026-11-12 | 5 | 319.6% | 0.58 | $2,430 | $13.48 | -$55.48 | $1.17 | -$43.17 |
| 12 | BLUR | GOAT | under 9% APY | 2026-11-12 | 2026-11-13 | 1 | 316.1% | 0.55 | $2,419 | $0.10 | $71.87 | $1.27 | $70.71 |
| 13 | BLUR | SAGA | under 9% APY | 2026-11-13 | 2026-11-14 | 1 | 276.5% | 0.54 | $2,437 | $0.10 | $68.77 | $3.23 | $65.65 |
| 14 | INIT | XTEN | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 287.2% | 0.59 | $2,454 | $166.68 | -$50.44 | $3.26 | $112.98 |
| 15 | INIT | SAGA | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 423.4% | 0.13 | $2,482 | $323.95 | -$319.54 | $1.21 | $3.20 |
| 16 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $2,483 | $156.12 | $205.05 | $0.32 | $360.84 |
| 17 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $2,573 | $0.54 | $77.29 | $1.22 | $76.61 |
| 18 | INIT | GOAT | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 557.4% | 0.34 | $2,592 | $7.61 | $844.28 | $2.50 | $849.39 |
| 19 | INIT | CASHCAT | under 9% APY | 2026-12-04 | 2026-12-06 | 2 | 548.3% | 0.05 | $2,805 | $3.80 | $78.56 | $2.39 | $79.97 |
| 20 | INIT | SAGA | 5-day limit | 2026-12-06 | 2026-12-11 | 5 | 652.2% | 0.24 | $2,825 | $100.73 | $583.98 | $1.78 | $682.93 |
| 21 | INIT | SAGA | 5-day limit | 2026-12-11 | 2026-12-16 | 5 | 559.2% | 0.30 | $2,995 | $42.57 | $381.53 | $1.48 | $422.62 |
| 22 | MEME | SAGA | 5-day limit | 2026-12-16 | 2026-12-21 | 5 | 638.3% | 0.22 | $3,101 | $159.36 | -$298.75 | $1.57 | -$140.95 |
| 23 | MEME | SAGA | 5-day limit | 2026-12-21 | 2026-12-26 | 5 | 640.9% | 0.21 | $3,065 | $124.73 | $690.60 | $1.56 | $813.78 |
| 24 | INIT | SAGA | under 9% APY | 2026-12-26 | 2026-12-31 | 5 | 683.1% | 0.22 | $3,269 | $805.80 | -$454.39 | $4.43 | $346.97 |

### Hedged rule, 1x, 90 days

24 trades, 16 profitable. Final value $17,624.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | ACE | APEX | under 9% APY | 2026-10-02 | 2026-10-03 | 1 | 266.3% | 0.26 | $5,000 | -$0.01 | $220.12 | $6.69 | $213.42 |
| 2 | ACE | GOAT | under 9% APY | 2026-10-03 | 2026-10-08 | 5 | 226.5% | 0.18 | $5,108 | $23.36 | $37.44 | $4.46 | $56.34 |
| 3 | SAND | GOAT | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 131.5% | 0.12 | $5,136 | $61.00 | -$716.13 | $2.48 | -$657.60 |
| 4 | SAND | GOAT | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 143.8% | 0.19 | $4,806 | $5.39 | -$349.68 | $2.58 | -$346.86 |
| 5 | BLUR | GOAT | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 147.4% | 0.56 | $4,634 | $142.92 | -$362.43 | $2.09 | -$221.59 |
| 6 | BLUR | GOAT | 5-day limit | 2026-10-21 | 2026-10-26 | 5 | 175.3% | 0.47 | $4,522 | $25.83 | -$602.15 | $0.27 | -$576.59 |
| 7 | BLUR | GOAT | under 9% APY | 2026-10-26 | 2026-10-27 | 1 | 173.3% | 0.51 | $4,234 | $0.53 | -$56.43 | $4.03 | -$59.93 |
| 8 | SAND | APE | under 9% APY | 2026-10-27 | 2026-10-28 | 1 | 165.2% | 0.58 | $4,205 | $0.52 | -$73.22 | $7.56 | -$80.26 |
| 9 | BLUR | GOAT | 5-day limit | 2026-10-28 | 2026-11-02 | 5 | 170.0% | 0.51 | $4,165 | $570.99 | $360.54 | $5.61 | $925.93 |
| 10 | BLUR | PNUT | under 9% APY | 2026-11-02 | 2026-11-07 | 5 | 300.6% | 0.70 | $4,627 | $35.08 | $112.68 | $4.04 | $143.73 |
| 11 | BLUR | GOAT | 5-day limit | 2026-11-07 | 2026-11-12 | 5 | 319.6% | 0.58 | $4,699 | $26.07 | -$107.28 | $2.29 | -$83.49 |
| 12 | BLUR | GOAT | under 9% APY | 2026-11-12 | 2026-11-13 | 1 | 316.1% | 0.55 | $4,657 | $0.20 | $138.32 | $2.41 | $136.11 |
| 13 | BLUR | SAGA | under 9% APY | 2026-11-13 | 2026-11-14 | 1 | 276.5% | 0.54 | $4,726 | $0.19 | $133.34 | $6.26 | $127.27 |
| 14 | INIT | XTEN | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 287.2% | 0.59 | $4,790 | $325.36 | -$98.46 | $6.36 | $220.53 |
| 15 | INIT | SAGA | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 423.4% | 0.13 | $4,900 | $639.48 | -$630.77 | $2.40 | $6.30 |
| 16 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $4,902 | $308.25 | $404.85 | $0.56 | $712.54 |
| 17 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $5,258 | $1.10 | $157.96 | $2.54 | $156.51 |
| 18 | INIT | GOAT | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 557.4% | 0.34 | $5,337 | $15.67 | $1,738.38 | $4.95 | $1,749.10 |
| 19 | INIT | CASHCAT | under 9% APY | 2026-12-04 | 2026-12-06 | 2 | 548.3% | 0.05 | $6,212 | $8.41 | $174.01 | $5.29 | $177.13 |
| 20 | INIT | SAGA | 5-day limit | 2026-12-06 | 2026-12-11 | 5 | 652.2% | 0.24 | $6,301 | $224.69 | $1,302.65 | $3.66 | $1,523.67 |
| 21 | INIT | SAGA | 5-day limit | 2026-12-11 | 2026-12-16 | 5 | 559.2% | 0.30 | $7,061 | $100.38 | $899.52 | $3.52 | $996.37 |
| 22 | MEME | SAGA | 5-day limit | 2026-12-16 | 2026-12-21 | 5 | 638.3% | 0.22 | $7,561 | $388.57 | -$728.42 | $3.96 | -$343.81 |
| 23 | MEME | SAGA | 5-day limit | 2026-12-21 | 2026-12-26 | 5 | 640.9% | 0.21 | $7,388 | $300.59 | $1,664.32 | $3.72 | $1,961.20 |
| 24 | INIT | SAGA | under 9% APY | 2026-12-26 | 2026-12-31 | 5 | 683.1% | 0.22 | $8,370 | $2,062.99 | -$1,163.33 | $11.52 | $888.14 |

### Hedged rule, 2x, 90 days

24 trades, 16 profitable. Final value $28,639.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | ACE | APEX | under 9% APY | 2026-10-02 | 2026-10-03 | 1 | 266.3% | 0.26 | $10,000 | -$0.02 | $440.24 | $13.39 | $426.83 |
| 2 | ACE | GOAT | under 9% APY | 2026-10-03 | 2026-10-08 | 5 | 226.5% | 0.18 | $10,431 | $47.70 | $76.47 | $9.21 | $114.96 |
| 3 | SAND | GOAT | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 131.5% | 0.12 | $10,546 | $125.27 | -$1,470.50 | $5.29 | -$1,350.52 |
| 4 | SAND | GOAT | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 143.8% | 0.19 | $9,191 | $10.31 | -$668.74 | $4.71 | -$663.14 |
| 5 | BLUR | GOAT | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 147.4% | 0.56 | $8,532 | $263.16 | -$667.36 | $3.84 | -$408.04 |
| 6 | BLUR | GOAT | 5-day limit | 2026-10-21 | 2026-10-26 | 5 | 175.3% | 0.47 | $8,120 | $46.39 | -$1,081.32 | $0.55 | -$1,035.48 |
| 7 | BLUR | GOAT | under 9% APY | 2026-10-26 | 2026-10-27 | 1 | 173.3% | 0.51 | $7,085 | $0.89 | -$94.44 | $6.55 | -$100.10 |
| 8 | SAND | APE | under 9% APY | 2026-10-27 | 2026-10-28 | 1 | 165.2% | 0.58 | $6,991 | $0.86 | -$121.71 | $12.56 | -$133.41 |
| 9 | BLUR | GOAT | 5-day limit | 2026-10-28 | 2026-11-02 | 5 | 170.0% | 0.51 | $6,857 | $940.02 | $593.56 | $9.23 | $1,524.35 |
| 10 | BLUR | PNUT | under 9% APY | 2026-11-02 | 2026-11-07 | 5 | 300.6% | 0.70 | $8,379 | $63.52 | $204.03 | $7.64 | $259.91 |
| 11 | BLUR | GOAT | 5-day limit | 2026-11-07 | 2026-11-12 | 5 | 319.6% | 0.58 | $8,639 | $47.93 | -$197.21 | $4.26 | -$153.54 |
| 12 | BLUR | GOAT | under 9% APY | 2026-11-12 | 2026-11-13 | 1 | 316.1% | 0.55 | $8,482 | $0.36 | $251.95 | $4.33 | $247.99 |
| 13 | BLUR | SAGA | under 9% APY | 2026-11-13 | 2026-11-14 | 1 | 276.5% | 0.54 | $8,734 | $0.35 | $246.43 | $11.63 | $235.15 |
| 14 | INIT | XTEN | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 287.2% | 0.59 | $8,973 | $609.42 | -$184.43 | $11.92 | $413.08 |
| 15 | INIT | SAGA | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 423.4% | 0.13 | $9,382 | $1,224.51 | -$1,207.84 | $4.68 | $11.98 |
| 16 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $9,390 | $590.52 | $775.57 | $0.98 | $1,365.11 |
| 17 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $10,755 | $2.25 | $323.11 | $5.63 | $319.73 |
| 18 | INIT | GOAT | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 557.4% | 0.34 | $11,080 | $32.52 | $3,608.66 | $9.72 | $3,631.47 |
| 19 | INIT | CASHCAT | under 9% APY | 2026-12-04 | 2026-12-06 | 2 | 548.3% | 0.05 | $14,711 | $19.91 | $412.09 | $12.80 | $419.21 |
| 20 | INIT | SAGA | 5-day limit | 2026-12-06 | 2026-12-11 | 5 | 652.2% | 0.24 | $15,131 | $539.61 | $3,128.45 | $8.05 | $3,660.01 |
| 21 | INIT | SAGA | 5-day limit | 2026-12-11 | 2026-12-16 | 5 | 559.2% | 0.30 | $18,786 | $267.04 | $2,393.07 | $10.19 | $2,649.93 |
| 22 | MEME | SAGA | 5-day limit | 2026-12-16 | 2026-12-21 | 5 | 638.3% | 0.22 | $21,445 | $1,102.06 | -$2,065.95 | $12.02 | -$975.91 |
| 23 | MEME | SAGA | 5-day limit | 2026-12-21 | 2026-12-26 | 5 | 640.9% | 0.21 | $20,461 | $832.53 | $4,609.51 | $10.10 | $5,431.94 |
| 24 | INIT | SAGA | under 9% APY | 2026-12-26 | 2026-12-31 | 5 | 683.1% | 0.22 | $25,902 | $6,384.21 | -$3,600.09 | $36.59 | $2,747.53 |

### Hedged rule, 3x, 90 days

4 trades, 2 profitable. Final value $0.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | ACE | APEX | under 9% APY | 2026-10-02 | 2026-10-03 | 1 | 266.3% | 0.26 | $15,000 | -$0.02 | $660.36 | $20.08 | $640.25 |
| 2 | ACE | GOAT | under 9% APY | 2026-10-03 | 2026-10-08 | 5 | 226.5% | 0.18 | $15,970 | $73.03 | $117.08 | $14.24 | $175.86 |
| 3 | SAND | GOAT | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 131.5% | 0.12 | $16,234 | $192.83 | -$2,263.61 | $8.64 | -$2,079.42 |
| 4 | SAND | GOAT | liquidated | 2026-10-13 | 2026-10-16 | 3 | 143.8% | 0.19 | $13,106 | $14.71 | -$8,751.11 | $0.29 | -$8,736.69 |
