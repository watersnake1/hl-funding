# The risk limits prevented the wipeouts, but did not make the strategy a reliable earner

Hyperliquid pair trade backtest with the new risk framework. $10,000 starting balance, data through December 20, 2026.

Over the 180 days to December 20, 2026, the dashboard's best pair turned $10,000 into $14,403 at 1x leverage. That result depends heavily on luck. Started on each of 30 consecutive days, the same rule lost the whole account 10 times. With the new drawdown limits and volatility sizing it was never wiped out, and its worst drawdown was 13%. That safety cost most of the gain: it ended at $10,915.

The keeper, the trading system that applies the full framework with its own coin selection, ended at $8,217 over 180 days and $10,886 over 90. Over the longer period it lost money from all 30 start dates.

|  | 180 days | Return | Max drawdown | 90 days | Return | Max drawdown |
|---|---:|---:|---:|---:|---:|---:|
| Original rule, 1x | $14,403 | 44.0% | 55% | $14,557 | 45.6% | 23% |
| Original rule, 2x | $0 | -100.0% | 100% | $19,173 | 91.7% | 42% |
| Original rule at 1x, with limits | $10,915 | 9.1% | 12% | $10,819 | 8.2% | 8% |
| Keeper | $8,217 | -17.8% | 21% | $10,886 | 8.9% | 16% |

Leverage is both legs added together, divided by equity. The original rule pays fees but no slippage; the keeper pays both. Drawdown uses end-of-day values for the original rule and hourly values for the keeper.

## What to take from this

- **Do not run the keeper with real money yet.** It stays with liquid coins, where funding was too small to outweigh price moves. Over 180 days it collected $141 in funding, lost $1,700 on price and paid $224 in costs. The 90-day gain came mostly from price moves ($992), which the signal does not try to predict.
- **The profits and the wipeouts come from the same place.** The original rule earned its return from thinly traded coins with extreme funding, and those are the coins that spiked. Limited to coins trading over $1 million a day, it lost 39.8% over 180 days.
- **Smaller positions did most of the protecting.** Volatility sizing cut the average position to about 0.2x equity. Trading a fixed 0.2x with no limits earned more over 180 days (14.0% against 9.1%) and was never wiped out either. The limits did reduce the worst drawdown across start dates, from 20% to 13%.
- **Drawdown stops alone are not enough.** At 1x without volatility sizing, the 20% limit halted trading on August 10 and the run ended 4.0% down.
- **One coin decided the 180-day result.** CASHCAT was the short leg of every trade from July 16 to September 20. On August 6 a further rise of about 2.5% would have liquidated the 1x run.

## Account value

Dollars, marked at the end of each UTC day. Original rule at 1x, the same rule with the new limits, and the keeper. The dashed line is the starting balance.

![Account value by day for the original rule, the same rule with limits, and the keeper, 180 and 90 days](report_images/compare.png)

## What each part of the framework did

Each row adds one part to the row above it, except the last, which is a separate system. Stops are counted over 180 days.

|  | 180 days | Max drawdown | 90 days | Max drawdown | 5% stops | 8% stops | 20% stops |
|---|---:|---:|---:|---:|---:|---:|---:|
| Original rule, 1x, no limits | 44.0% | 55% | 45.6% | 23% | 0 | 0 | 0 |
| Drawdown limits added | -4.0% | 21% | 18.8% | 16% | 13 | 1 | 1 |
| Volatility sizing added | 9.1% | 12% | 8.2% | 8% | 2 | 0 | 0 |
| Coins under $1M/day removed | -12.7% | 14% | -0.5% | 7% | 0 | 0 | 0 |
| Keeper: its own ranking and rules | -17.8% | 21% | 8.9% | 16% | 1 | 0 | 1 |

The $1 million row also requires 30 days of price history. Drawdown is measured at the end of each day, except for the keeper.

The start date matters more than any setting. These are the final values from 30 consecutive start dates, June 24 to July 23, all ending on December 20, 2026:

|  | Lowest | Median | Highest | Lost money | Wiped out | Worst drawdown |
|---|---:|---:|---:|---:|---:|---:|
| Original rule, 1x | $0 | $13,704 | $15,527 | 10 of 30 | 10 of 30 | 100% |
| Original rule, fixed 0.2x | $9,786 | $11,277 | $11,550 | 1 of 30 | 0 of 30 | 20% |
| Original rule at 1x, with limits | $9,974 | $10,786 | $12,339 | 1 of 30 | 0 of 30 | 13% |
| Keeper | $8,217 | $8,440 | $9,756 | 30 of 30 | 0 of 30 | 21% |

## The risk framework

Losses are measured on the whole account, so both legs, funding and fees count together. The 8% daily limit was the requested starting point. The other settings are estimates chosen on risk grounds, not fitted to this history.

| Rule | Setting | What happens |
|---|---|---|
| Fall from the day's high | 5% | Close, and move to the best pair without those coins. Go to cash if a pair was already opened that day |
| Fall from the day's open | 8% | Close, and stay in cash until the next daily cycle |
| Fall from the all-time high | 20% | Close, and stay out until a person resumes |
| Total drawdown so far | 10% | New positions are half size |
| Position size | 1x equity | Both legs together. Smaller for volatile pairs, so a 4-sigma day costs at most 8% |
| Open interest and 24h volume | $5M each | Coins below either are not traded |
| Share of the market per leg | 1% / 0.5% | Limits size by open interest and by volume |
| Fall in open interest since entry | 40% | Close, and move to another pair |

The original rule was tested with the first five rows. The keeper was tested with all of them except open interest, because Hyperliquid publishes no history for it. Its volume rules were tested.

## What changed since the last report

- **Three more days of data,** through December 20, 2026. The 180-day run now starts on June 24 and the 90-day run on September 22.
- **The original rule earned less.** At 1x it returned 44.0% over 180 days (46.8% before) and 45.6% over 90 (69.9% before).
- **One variant went from a gain to a wipeout.** Waiting in cash after an early exit had returned 39.1% over 180 days. Shifted by three days, the same rule was liquidated on August 5.
- **The keeper's 90-day result was corrected.** An earlier test showed an 11.0% loss, using estimated intraday prices for most days. With hourly prices for every coin, the same dates show a 15.2% gain. The 180-day loss did not change.

## Leverage under the original rule

Dollars, marked at the end of each UTC day, after fees and with no risk limits. The 2x and 3x runs were liquidated in the CASHCAT spike, on August 4 and July 29. The 90-day run starts after that spike, so its higher returns show what happens without one.

![Account value by day under the original rule at four leverages, 180 and 90 days](report_images/app_equity.png)

## Daily funding yield, annualized

Funding collected each day as a share of equity, times 365, at 1x leverage under the original rule. It excludes price gains and losses. Pairs showed an average 376% APY when chosen, but paid 90% on the median day they were held.

![Daily annualized funding yield under the original rule at 1x, 180 and 90 days](report_images/app_apy.png)

## How the simulations work

- **Original rule.** All equity goes into the dashboard's top-ranked pair, split equally between the legs, using only data available at 00:00 UTC. A pair must show more than 9% APY on both its 30-day average and its last 24 hours. It is closed after 5 days, or after a day that pays less than 9%.
- **Original rule with limits.** The same picks and holding rules, with smaller positions for volatile pairs and the three drawdown limits. Limits are checked hourly, and positions close one hour after a breach.
- **Keeper.** The live system's own decision code, replayed. It ranks pairs once a day and only trades coins with $5 million in daily volume, at least 21 days of prices, and legs that move together. It rotates only when the extra funding should cover the switching cost.
- **Liquidation** is checked every hour at the worst traded prices and is assumed to take the whole account. Hyperliquid's mark price can be less extreme.
- **Costs.** The original rule pays the 0.045% taker fee. Order books on December 18 suggested about 0.30% slippage per fill at $10,000 a leg in these coins. With that added, the 1x run ends at $12,566 over 180 days, and $10,405 with limits. The keeper pays the fee plus 0.05%, and a further 0.10% on risk exits.

## Where this differs from the dashboard

- **Funding frequency.** Hyperliquid pays funding hourly. The dashboard assumes three payments a day, so the APYs it shows are 8 times too low.
- **Missing days.** The dashboard asks for 30 days of funding but receives the oldest 500 hours, about 21 days. These tests use all 30.
- **New coins.** The dashboard matches daily returns by position, not date, which distorts correlations for recent listings.
- **Correlation.** The dashboard rewards pairs that move in opposite directions. With one leg long and the other short, that makes both legs win or lose together. The "hedged" rule and the keeper reward pairs that move together. Under the original holding rules, hedged did better over 180 days at 1x ($23,430 against $14,403) and worse over 90 ($13,832 against $14,557).

## Limits of this test

- It covers one period dominated by a few coins. Treat it as evidence about risk, not a forecast.
- The 30 start dates overlap, so they are not 30 independent tests.
- A stop is a trigger, not a guarantee. In the keeper's 90-day run, a 5% intraday stop on October 22 closed at a loss of 8.9% because prices moved fast. These tests close an hour after a breach; the live keeper checks every minute, but a thin coin in a spike could still be worse.
- Open interest rules could not be tested.
- The keeper has not yet placed a real order.

## Appendix A: original backtests, every scenario

Each run starts from $10,000. Average daily APY covers the days before any liquidation. The 2x and 3x runs with drawdown limits only are not evidence for higher leverage: over 180 days they caught the CASHCAT fall in July, then hit the 20% limit within six weeks and stayed out.

### Original rule, 180 days

| Leverage and variant | Final value | Return | Funding | Price | Fees | Max drawdown | Avg daily APY | Trades | Won |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.2x | $11,399 | 14.0% | $1,229 | $212 | $42 | 13.3% | 24.1% | 43 | 25 |
| 0.5x | $13,131 | 31.3% | $3,107 | $132 | $107 | 31.0% | 59.7% | 43 | 25 |
| 1x | $14,403 | 44.0% | $5,815 | -$1,204 | $208 | 54.7% | 118.6% | 43 | 25 |
| 2x | $0 | -100.0% | $817 | -$10,699 | $119 | 100.0% | 62.2% | 11 | 7 |
| 3x | $0 | -100.0% | $1,076 | -$10,899 | $177 | 100.0% | 97.2% | 10 | 6 |
| 1x, no fees | $14,700 | 47.0% | $5,873 | -$1,174 | $0 | 54.3% | 118.5% | 43 | 26 |
| 1x, plus 0.30% slippage per fill | $12,566 | 25.7% | $5,439 | -$1,381 | $1,492 | 57.1% | 118.8% | 43 | 25 |
| 1x, only coins trading over $1M/day | $6,016 | -39.8% | $3,111 | -$6,948 | $146 | 57.9% | 93.0% | 48 | 20 |
| 1x, wait in cash after an early exit | $0 | -100.0% | $397 | -$10,338 | $59 | 100.0% | 34.2% | 9 | 5 |
| 1x, milder liquidation | $14,403 | 44.0% | $5,815 | -$1,204 | $208 | 54.7% | 118.6% | 43 | 25 |
| 1x, app exactly as coded | $13,690 | 36.9% | $6,657 | -$2,651 | $317 | 64.3% | 136.5% | 56 | 35 |
| 2x, no fees | $0 | -100.0% | $823 | -$10,823 | $0 | 100.0% | 62.1% | 11 | 7 |
| 2x, plus 0.30% slippage per fill | $0 | -100.0% | $781 | -$9,899 | $882 | 100.0% | 62.4% | 11 | 7 |
| 2x, only coins trading over $1M/day | $0 | -100.0% | $1,861 | -$11,788 | $73 | 100.0% | 120.8% | 14 | 6 |
| 2x, wait in cash after an early exit | $0 | -100.0% | $702 | -$10,575 | $127 | 100.0% | 56.7% | 9 | 5 |
| 2x, milder liquidation | $1,825 | -81.8% | $2,477 | -$10,498 | $155 | 96.9% | 248.8% | 45 | 25 |
| 2x, app exactly as coded | $0 | -100.0% | $1,345 | -$11,134 | $211 | 100.0% | 92.6% | 14 | 9 |
| 0.5x, drawdown limits only | $13,030 | 30.3% | $2,007 | $1,180 | $157 | 14.8% | 35.5% | 54 | 29 |
| 0.5x, drawdown limits and volatility sizing | $10,803 | 8.0% | $1,004 | -$151 | $50 | 11.9% | 20.2% | 43 | 26 |
| 1x, drawdown limits only | $9,603 | -4.0% | $503 | -$762 | $138 | 20.7% | 9.6% | 22 | 11 |
| 1x, drawdown limits and volatility sizing | $10,915 | 9.1% | $1,016 | -$47 | $55 | 11.9% | 20.2% | 43 | 26 |
| 2x, drawdown limits only | $25,328 | 153.3% | $653 | $15,130 | $455 | 9.5% | 9.2% | 20 | 15 |
| 3x, drawdown limits only | $21,896 | 119.0% | $517 | $12,114 | $735 | 15.8% | 7.7% | 25 | 16 |
| 1x, both limits, plus 0.30% slippage | $10,405 | 4.0% | $988 | -$174 | $409 | 12.0% | 20.2% | 43 | 25 |
| 1x, both limits, only coins over $1M/day | $8,726 | -12.7% | $516 | -$1,742 | $48 | 14.3% | 11.5% | 48 | 20 |

### Original rule, 90 days

| Leverage and variant | Final value | Return | Funding | Price | Fees | Max drawdown | Avg daily APY | Trades | Won |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.2x | $10,874 | 8.7% | $427 | $470 | $23 | 5.9% | 17.5% | 22 | 12 |
| 0.5x | $12,228 | 22.3% | $1,043 | $1,241 | $57 | 13.4% | 43.6% | 22 | 12 |
| 1x | $14,557 | 45.6% | $2,002 | $2,667 | $112 | 23.3% | 86.5% | 22 | 12 |
| 2x | $19,173 | 91.7% | $3,640 | $5,752 | $219 | 42.3% | 171.0% | 22 | 12 |
| 3x | $23,073 | 130.7% | $4,856 | $8,537 | $320 | 58.4% | 254.0% | 22 | 12 |
| 1x, no fees | $14,722 | 47.2% | $2,017 | $2,705 | $0 | 23.3% | 86.5% | 22 | 13 |
| 1x, plus 0.30% slippage per fill | $13,496 | 35.0% | $1,902 | $2,421 | $827 | 26.2% | 86.7% | 22 | 12 |
| 1x, only coins trading over $1M/day | $9,812 | -1.9% | $1,733 | -$1,767 | $155 | 24.2% | 75.4% | 29 | 12 |
| 1x, wait in cash after an early exit | $12,029 | 20.3% | $2,066 | $77 | $113 | 22.9% | 84.7% | 18 | 10 |
| 1x, milder liquidation | $14,557 | 45.6% | $2,002 | $2,667 | $112 | 23.3% | 86.5% | 22 | 12 |
| 1x, app exactly as coded | $15,102 | 51.0% | $3,316 | $1,944 | $158 | 30.7% | 128.3% | 27 | 17 |
| 2x, no fees | $19,616 | 96.2% | $3,699 | $5,917 | $0 | 41.6% | 170.9% | 22 | 13 |
| 2x, plus 0.30% slippage per fill | $16,446 | 64.5% | $3,267 | $4,731 | $1,552 | 47.4% | 171.7% | 22 | 12 |
| 2x, only coins trading over $1M/day | $8,162 | -18.4% | $3,071 | -$4,620 | $289 | 45.8% | 151.9% | 29 | 12 |
| 2x, wait in cash after an early exit | $13,756 | 37.6% | $4,041 | -$59 | $226 | 38.8% | 170.6% | 18 | 10 |
| 2x, milder liquidation | $19,173 | 91.7% | $3,640 | $5,752 | $219 | 42.3% | 171.0% | 22 | 12 |
| 2x, app exactly as coded | $0 | -100.0% | $314 | -$10,230 | $83 | 100.0% | 73.4% | 8 | 4 |
| 0.5x, drawdown limits only | $10,049 | 0.5% | $773 | -$657 | $67 | 12.6% | 33.8% | 26 | 15 |
| 0.5x, drawdown limits and volatility sizing | $10,819 | 8.2% | $710 | $150 | $41 | 8.0% | 29.2% | 23 | 13 |
| 1x, drawdown limits only | $11,882 | 18.8% | $1,494 | $541 | $153 | 16.2% | 61.7% | 28 | 16 |
| 1x, drawdown limits and volatility sizing | $10,819 | 8.2% | $710 | $150 | $41 | 8.0% | 29.2% | 23 | 13 |
| 2x, drawdown limits only | $8,585 | -14.1% | $195 | -$1,452 | $158 | 19.3% | 8.5% | 14 | 5 |
| 3x, drawdown limits only | $8,187 | -18.1% | $129 | -$1,707 | $236 | 18.1% | 5.8% | 12 | 3 |
| 1x, both limits, plus 0.30% slippage | $10,520 | 5.2% | $697 | $134 | $312 | 9.3% | 29.3% | 23 | 12 |
| 1x, both limits, only coins over $1M/day | $9,947 | -0.5% | $497 | -$501 | $49 | 6.7% | 20.6% | 29 | 12 |

### Hedged rule, 180 days

| Leverage and variant | Final value | Return | Funding | Price | Fees | Max drawdown | Avg daily APY | Trades | Won |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.2x | $12,363 | 23.6% | $1,544 | $858 | $38 | 13.1% | 28.3% | 46 | 28 |
| 0.5x | $16,321 | 63.2% | $4,355 | $2,074 | $108 | 30.4% | 70.1% | 46 | 28 |
| 1x | $23,430 | 134.3% | $9,965 | $3,714 | $250 | 54.0% | 139.3% | 46 | 28 |
| 2x | $0 | -100.0% | $761 | -$10,671 | $90 | 100.0% | 49.3% | 11 | 7 |
| 3x | $0 | -100.0% | $1,062 | -$10,921 | $141 | 100.0% | 75.6% | 10 | 6 |
| 1x, no fees | $23,824 | 138.2% | $10,052 | $3,772 | $0 | 54.0% | 139.3% | 46 | 28 |
| 1x, plus 0.30% slippage per fill | $20,958 | 109.6% | $9,410 | $3,357 | $1,809 | 54.4% | 139.7% | 46 | 27 |
| 1x, only coins trading over $1M/day | $5,715 | -42.8% | $3,621 | -$7,766 | $140 | 58.5% | 107.6% | 50 | 22 |
| 1x, wait in cash after an early exit | $0 | -100.0% | $262 | -$10,215 | $47 | 100.0% | 25.5% | 9 | 4 |
| 1x, milder liquidation | $23,430 | 134.3% | $9,965 | $3,714 | $250 | 54.0% | 139.3% | 46 | 28 |
| 2x, no fees | $0 | -100.0% | $765 | -$10,765 | $0 | 100.0% | 49.3% | 11 | 7 |
| 2x, plus 0.30% slippage per fill | $0 | -100.0% | $737 | -$10,060 | $676 | 100.0% | 49.5% | 11 | 7 |
| 2x, only coins trading over $1M/day | $0 | -100.0% | $3,475 | -$13,393 | $83 | 100.0% | 268.0% | 14 | 5 |
| 2x, wait in cash after an early exit | $0 | -100.0% | $419 | -$10,327 | $93 | 100.0% | 42.7% | 9 | 4 |
| 2x, milder liquidation | $5,124 | -48.8% | $4,268 | -$8,971 | $173 | 94.2% | 264.9% | 47 | 25 |
| 0.5x, drawdown limits only | $9,711 | -2.9% | $175 | -$431 | $33 | 19.4% | 3.3% | 14 | 8 |
| 0.5x, drawdown limits and volatility sizing | $11,120 | 11.2% | $1,296 | -$111 | $66 | 11.9% | 25.1% | 47 | 28 |
| 1x, drawdown limits only | $11,338 | 13.4% | $536 | $987 | $186 | 16.5% | 9.1% | 26 | 15 |
| 1x, drawdown limits and volatility sizing | $11,250 | 12.5% | $1,575 | -$240 | $85 | 11.9% | 30.6% | 48 | 28 |
| 2x, drawdown limits only | $9,726 | -2.7% | $164 | -$363 | $75 | 19.0% | 2.9% | 8 | 4 |
| 3x, drawdown limits only | $10,355 | 3.5% | $225 | $510 | $381 | 18.7% | 3.9% | 15 | 8 |
| 1x, both limits, plus 0.30% slippage | $10,584 | 5.8% | $1,376 | -$290 | $503 | 12.3% | 27.4% | 47 | 26 |
| 1x, both limits, only coins over $1M/day | $8,726 | -12.7% | $802 | -$2,009 | $67 | 15.7% | 17.5% | 50 | 22 |

### Hedged rule, 90 days

| Leverage and variant | Final value | Return | Funding | Price | Fees | Max drawdown | Avg daily APY | Trades | Won |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.2x | $10,733 | 7.3% | $575 | $179 | $21 | 5.9% | 23.4% | 25 | 13 |
| 0.5x | $11,868 | 18.7% | $1,416 | $502 | $50 | 13.4% | 58.1% | 25 | 13 |
| 1x | $13,832 | 38.3% | $2,765 | $1,166 | $99 | 23.3% | 114.7% | 25 | 13 |
| 2x | $17,886 | 78.9% | $5,280 | $2,798 | $192 | 40.0% | 224.5% | 25 | 13 |
| 3x | $0 | -100.0% | $41 | -$10,028 | $14 | 100.0% | 151.2% | 1 | 0 |
| 1x, no fees | $13,971 | 39.7% | $2,783 | $1,189 | $0 | 23.3% | 114.7% | 25 | 13 |
| 1x, plus 0.30% slippage per fill | $12,937 | 29.4% | $2,647 | $1,021 | $731 | 24.2% | 115.0% | 25 | 12 |
| 1x, only coins trading over $1M/day | $9,809 | -1.9% | $1,437 | -$1,489 | $139 | 29.4% | 67.2% | 29 | 14 |
| 1x, wait in cash after an early exit | $13,201 | 32.0% | $1,932 | $1,386 | $118 | 22.9% | 75.6% | 18 | 9 |
| 1x, milder liquidation | $13,832 | 38.3% | $2,765 | $1,166 | $99 | 23.3% | 114.7% | 25 | 13 |
| 2x, no fees | $18,244 | 82.4% | $5,352 | $2,892 | $0 | 39.5% | 224.3% | 25 | 13 |
| 2x, plus 0.30% slippage per fill | $15,663 | 56.6% | $4,825 | $2,209 | $1,370 | 43.4% | 225.6% | 25 | 12 |
| 2x, only coins trading over $1M/day | $7,447 | -25.5% | $2,241 | -$4,558 | $236 | 55.6% | 135.8% | 29 | 14 |
| 2x, wait in cash after an early exit | $16,502 | 65.0% | $3,957 | $2,780 | $236 | 37.1% | 151.4% | 18 | 9 |
| 2x, milder liquidation | $17,886 | 78.9% | $5,280 | $2,798 | $192 | 40.0% | 224.5% | 25 | 13 |
| 0.5x, drawdown limits only | $10,960 | 9.6% | $1,433 | -$399 | $74 | 10.8% | 59.0% | 29 | 14 |
| 0.5x, drawdown limits and volatility sizing | $9,809 | -1.9% | $700 | -$841 | $51 | 11.0% | 30.2% | 27 | 14 |
| 1x, drawdown limits only | $9,260 | -7.4% | $124 | -$810 | $54 | 12.5% | 5.0% | 9 | 3 |
| 1x, drawdown limits and volatility sizing | $10,275 | 2.8% | $782 | -$441 | $65 | 11.7% | 33.4% | 28 | 15 |
| 2x, drawdown limits only | $8,674 | -13.3% | $121 | -$1,348 | $100 | 14.0% | 5.3% | 10 | 3 |
| 3x, drawdown limits only | $10,580 | 5.8% | $213 | $737 | $370 | 12.8% | 7.7% | 16 | 6 |
| 1x, both limits, plus 0.30% slippage | $9,772 | -2.3% | $561 | -$440 | $349 | 13.3% | 24.8% | 27 | 13 |
| 1x, both limits, only coins over $1M/day | $10,022 | 0.2% | $410 | -$336 | $53 | 11.5% | 16.9% | 29 | 14 |

## Appendix B: keeper settings, one changed at a time

The daily limit also sets position size, so changing it changes both. Differences of a few points are within the noise of the start date.

### 180 days

| Keeper setting | Return | Max drawdown | Funding | Price | Costs | Pairs | In cash | Intraday stops | Daily stops | Total stops |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Default limits | -17.8% | 21% | $141 | -$1,700 | $224 | 20 | 74% | 1 | 0 | 1 |
| Restarted 7 days after a halt | -7.2% | 21% | $695 | -$533 | $883 | 69 | 16% | 7 | 0 | 1 |
| Intraday limit 3% | -20.1% | 20% | $146 | -$1,817 | $336 | 25 | 75% | 9 | 0 | 1 |
| Intraday limit 4% | -12.8% | 19% | $426 | -$1,170 | $537 | 62 | 13% | 7 | 0 | 0 |
| Intraday limit 6% | -20.0% | 20% | $487 | -$1,981 | $501 | 57 | 24% | 2 | 0 | 1 |
| Daily limit 6% | -17.8% | 19% | $394 | -$1,765 | $405 | 61 | 12% | 2 | 0 | 0 |
| Daily limit 10% | -19.7% | 21% | $153 | -$1,856 | $264 | 21 | 74% | 2 | 0 | 1 |
| Total limit 15% | -14.7% | 15% | $112 | -$1,407 | $173 | 14 | 85% | 1 | 0 | 1 |
| Total limit 25% | -14.7% | 21% | $549 | -$1,434 | $587 | 59 | 13% | 4 | 0 | 0 |
| Leverage 0.5x | -17.9% | 19% | $344 | -$1,778 | $357 | 64 | 12% | 3 | 0 | 0 |
| Leverage 2x | -18.2% | 21% | $146 | -$1,723 | $239 | 20 | 74% | 1 | 0 | 1 |
| Volume from $1M a day | -19.0% | 20% | $160 | -$1,928 | $127 | 14 | 78% | 1 | 0 | 1 |
| Volume from $20M a day | 3.3% | 16% | $228 | $611 | $509 | 40 | 50% | 4 | 0 | 0 |
| No intraday or total limit | -22.9% | 25% | $846 | -$2,324 | $815 | 64 | 12% | 0 | 2 | 0 |

### 90 days

| Keeper setting | Return | Max drawdown | Funding | Price | Costs | Pairs | In cash | Intraday stops | Daily stops | Total stops |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Default limits | 8.9% | 16% | $575 | $992 | $680 | 42 | 8% | 6 | 0 | 0 |
| Restarted 7 days after a halt | 8.9% | 16% | $575 | $992 | $680 | 42 | 8% | 6 | 0 | 0 |
| Intraday limit 3% | 4.4% | 12% | $542 | $721 | $821 | 47 | 11% | 15 | 0 | 0 |
| Intraday limit 4% | 5.2% | 18% | $569 | $582 | $627 | 41 | 8% | 5 | 0 | 0 |
| Intraday limit 6% | 24.5% | 13% | $613 | $2,403 | $565 | 34 | 8% | 3 | 0 | 0 |
| Daily limit 6% | 5.3% | 13% | $442 | $485 | $401 | 34 | 8% | 4 | 0 | 0 |
| Daily limit 10% | 5.3% | 18% | $596 | $501 | $563 | 34 | 8% | 3 | 0 | 0 |
| Total limit 15% | 9.1% | 15% | $573 | $1,022 | $684 | 42 | 9% | 6 | 0 | 1 |
| Total limit 25% | 8.9% | 16% | $575 | $992 | $680 | 42 | 8% | 6 | 0 | 0 |
| Leverage 0.5x | 8.3% | 12% | $351 | $840 | $358 | 34 | 8% | 3 | 0 | 0 |
| Leverage 2x | 6.1% | 20% | $590 | $635 | $617 | 38 | 8% | 4 | 0 | 0 |
| Volume from $1M a day | -6.2% | 20% | $851 | -$1,175 | $301 | 28 | 27% | 3 | 0 | 1 |
| Volume from $20M a day | 0.7% | 16% | $206 | $219 | $355 | 28 | 31% | 2 | 0 | 0 |
| No intraday or total limit | -6.2% | 21% | $730 | -$787 | $561 | 37 | 8% | 0 | 2 | 0 |

## Appendix C: hedged rule charts

Account value, in dollars.

![Account value by day under the hedged rule at four leverages, 180 and 90 days](report_images/hedged_equity.png)

Funding collected each day as a share of equity, times 365, at 1x leverage.

![Daily annualized funding yield under the hedged rule at 1x, 180 and 90 days](report_images/hedged_apy.png)

## Appendix D: trade logs

Times are UTC; a date alone means midnight. Costs are fees for the original rule, and fees plus slippage for the keeper. Entry and exit prices, daily figures and the variants not shown here are in the CSV files in results/.

### Keeper, 180 days

20 trades, 6 profitable. Final value $8,217.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | ADA | XMR | no longer qualifies | 2026-06-24 | 2026-06-28 | 4 | 45.4% | 0.33 | $2,978 | $12.38 | -$68.88 | $11.15 | -$67.64 |
| 2 | XRP | HYPE | better pair | 2026-06-28 | 2026-06-30 | 2 | 13.6% | 0.61 | $4,055 | $4.21 | -$302.31 | $15.78 | -$313.89 |
| 3 | TRUMP | FARTCOIN | no longer qualifies | 2026-06-30 | 2026-07-03 | 3 | 65.3% | 0.47 | $3,027 | $9.04 | -$357.93 | $11.97 | -$360.86 |
| 4 | XRP | FARTCOIN | no longer qualifies | 2026-07-03 | 2026-07-06 | 3 | 13.4% | 0.75 | $3,873 | $7.42 | $221.03 | $14.98 | $213.48 |
| 5 | BCH | LIT | no longer qualifies | 2026-07-06 | 2026-07-08 | 2 | 14.2% | 0.39 | $3,104 | $2.51 | -$63.43 | $11.74 | -$72.66 |
| 6 | BLUR | MON | no longer qualifies | 2026-07-08 | 2026-07-09 | 1 | 100.0% | 0.80 | $3,450 | $33.72 | -$91.79 | $12.67 | -$70.74 |
| 7 | ADA | XMR | no longer qualifies | 2026-07-09 | 2026-07-12 | 3 | 23.9% | 0.38 | $3,892 | $6.51 | -$65.36 | $14.79 | -$73.64 |
| 8 | ADA | SUI | no longer qualifies | 2026-07-14 | 2026-07-15 | 1 | 9.8% | 0.70 | $4,627 | $1.02 | -$24.13 | $18.06 | -$41.17 |
| 9 | kBONK | LIT | no longer qualifies | 2026-07-15 | 2026-07-16 | 1 | 12.4% | 0.44 | $2,866 | $10.09 | $129.37 | $10.63 | $128.83 |
| 10 | kBONK | FARTCOIN | intraday limit | 2026-07-17 | 2026-07-19 | 2 | 31.7% | 0.63 | $4,169 | $18.30 | -$796.39 | $22.43 | -$800.52 |
| 11 | kBONK | FARTCOIN | no longer qualifies | 2026-07-19 | 2026-07-21 | 2 | 37.7% | 0.58 | $1,738 | $0.10 | $224.97 | $6.91 | $218.17 |
| 12 | ACE | kBONK | no longer qualifies | 2026-07-21 | 2026-07-22 | 1 | 31.5% | 0.58 | $1,154 | $3.14 | -$153.90 | $4.11 | -$154.87 |
| 13 | MORPHO | LIT | no longer qualifies | 2026-07-23 | 2026-07-24 | 1 | 9.3% | 0.46 | $1,354 | $1.64 | $104.98 | $5.08 | $101.53 |
| 14 | ADA | XMR | no longer qualifies | 2026-07-24 | 2026-07-27 | 3 | 20.6% | 0.42 | $2,177 | $4.71 | -$25.50 | $8.24 | -$29.03 |
| 15 | XRP | FARTCOIN | no longer qualifies | 2026-07-28 | 2026-07-30 | 2 | 9.2% | 0.75 | $2,045 | $1.27 | $29.73 | $7.77 | $23.23 |
| 16 | ADA | FARTCOIN | no longer qualifies | 2026-08-04 | 2026-08-09 | 5 | 11.0% | 0.68 | $2,175 | $7.11 | $94.06 | $8.30 | $92.87 |
| 17 | ADA | FARTCOIN | no longer qualifies | 2026-08-11 | 2026-08-16 | 5 | 14.3% | 0.50 | $2,198 | $5.94 | -$306.85 | $8.33 | -$309.23 |
| 18 | AVAX | FARTCOIN | no longer qualifies | 2026-08-16 | 2026-08-18 | 2 | 10.7% | 0.43 | $2,122 | $3.35 | -$9.46 | $8.09 | -$14.19 |
| 19 | ADA | FARTCOIN | no longer qualifies | 2026-08-18 | 2026-08-21 | 3 | 17.8% | 0.36 | $2,118 | $3.48 | -$45.60 | $8.67 | -$50.80 |
| 20 | TRUMP | ZEC | total limit | 2026-08-21 | 2026-08-22 03:00 | 1.1 | 16.3% | 0.63 | $1,903 | $4.94 | -$192.45 | $13.89 | -$201.40 |

### Keeper, 90 days

42 trades, 25 profitable. Final value $10,886.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | ADA | XMR | no longer qualifies | 2026-09-22 | 2026-09-27 | 5 | 43.7% | 0.46 | $4,800 | $14.40 | $440.58 | $18.14 | $436.84 |
| 2 | TRUMP | AERO | no longer qualifies | 2026-09-27 | 2026-09-28 | 1 | 26.8% | 0.61 | $4,004 | $5.32 | $133.95 | $15.12 | $124.14 |
| 3 | ADA | AERO | better pair | 2026-09-28 | 2026-10-03 | 5 | 21.0% | 0.62 | $4,204 | $15.02 | $67.95 | $15.57 | $67.39 |
| 4 | 2Z | GRAM | no longer qualifies | 2026-10-03 | 2026-10-04 | 1 | 65.8% | 0.67 | $4,105 | $66.11 | -$84.15 | $15.60 | -$33.64 |
| 5 | UNI | USELESS | no longer qualifies | 2026-10-04 | 2026-10-06 | 2 | 17.1% | 0.77 | $2,943 | $1.57 | $36.15 | $11.17 | $26.55 |
| 6 | ADA | FARTCOIN | no longer qualifies | 2026-10-06 | 2026-10-07 | 1 | 19.7% | 0.79 | $5,042 | $0.08 | $298.85 | $18.76 | $280.18 |
| 7 | ADA | XMR | no longer qualifies | 2026-10-07 | 2026-10-08 | 1 | 21.9% | 0.54 | $5,455 | $1.03 | -$183.12 | $20.45 | -$202.54 |
| 8 | ARB | XMR | no longer qualifies | 2026-10-08 | 2026-10-11 | 3 | 15.6% | 0.51 | $3,365 | $3.33 | $274.81 | $12.65 | $265.48 |
| 9 | ADA | CHIP | no longer qualifies | 2026-10-11 | 2026-10-12 | 1 | 10.2% | 0.72 | $3,223 | $0.38 | $6.60 | $12.31 | -$5.33 |
| 10 | BTC | VVV | no longer qualifies | 2026-10-12 | 2026-10-13 | 1 | 11.6% | 0.57 | $3,638 | $0.65 | $264.39 | $13.41 | $251.63 |
| 11 | RSR | RENDER | no longer qualifies | 2026-10-13 | 2026-10-15 | 2 | 58.4% | 0.50 | $3,720 | $86.04 | -$21.29 | $13.58 | $51.18 |
| 12 | ARB | VVV | better pair | 2026-10-15 | 2026-10-16 | 1 | 10.5% | 0.68 | $4,097 | $1.75 | $33.85 | $16.12 | $19.47 |
| 13 | BLUR | WLD | no longer qualifies | 2026-10-16 | 2026-10-17 | 1 | 100.0% | 0.65 | $3,730 | $59.44 | -$103.03 | $14.22 | -$57.82 |
| 14 | ARB | PONS | no longer qualifies | 2026-10-18 | 2026-10-19 | 1 | 11.9% | 0.55 | $3,312 | $0.19 | $424.29 | $12.39 | $412.09 |
| 15 | MON | AERO | no longer qualifies | 2026-10-19 | 2026-10-20 | 1 | 9.6% | 0.35 | $3,031 | $1.14 | -$16.76 | $11.49 | -$27.10 |
| 16 | ADA | WLD | no longer qualifies | 2026-10-21 | 2026-10-22 | 1 | 12.5% | 0.64 | $4,117 | $0.18 | $50.99 | $15.64 | $35.52 |
| 17 | ALT | VVV | intraday limit | 2026-10-22 | 2026-10-22 07:00 | 0.3 | 16.0% | 0.39 | $3,459 | $0.89 | -$1,023.98 | $18.43 | -$1,041.52 |
| 18 | ADA | PONS | no longer qualifies | 2026-10-23 | 2026-10-26 | 3 | 18.8% | 0.47 | $1,618 | $4.69 | -$55.67 | $12.37 | -$63.35 |
| 19 | LIT | XMR | better pair | 2026-10-28 | 2026-11-01 | 4 | 11.6% | 0.43 | $1,961 | $12.01 | $95.81 | $7.49 | $100.33 |
| 20 | TRX | HYPE | no longer qualifies | 2026-11-01 | 2026-11-04 | 3 | 30.9% | 0.43 | $5,322 | $4.97 | $496.78 | $20.37 | $481.38 |
| 21 | LIT | XMR | no longer qualifies | 2026-11-05 | 2026-11-11 | 6 | 20.1% | 0.41 | $3,950 | $37.56 | $676.71 | $14.72 | $699.54 |
| 22 | JUP | CASHCAT | better pair | 2026-11-11 | 2026-11-12 | 1 | 14.1% | 0.41 | $3,097 | $4.86 | $297.97 | $11.50 | $291.33 |
| 23 | SOL | XMR | no longer qualifies | 2026-11-12 | 2026-11-15 | 3 | 30.5% | 0.31 | $6,059 | $86.73 | $221.15 | $21.02 | $286.86 |
| 24 | GRAM | ZRO | better pair | 2026-11-15 | 2026-11-16 | 1 | 23.1% | 0.57 | $4,970 | $2.40 | $168.52 | $19.02 | $151.91 |
| 25 | WLD | XMR | no longer qualifies | 2026-11-16 | 2026-11-17 | 1 | 60.3% | 0.37 | $4,467 | -$0.85 | -$116.99 | $16.80 | -$134.63 |
| 26 | SKR | XMR | no longer qualifies | 2026-11-17 | 2026-11-18 | 1 | 100.0% | 0.41 | $5,185 | $23.16 | -$98.76 | $19.90 | -$95.50 |
| 27 | SOL | XMR | no longer qualifies | 2026-11-19 | 2026-11-21 | 2 | 14.8% | 0.65 | $6,160 | $4.03 | $200.33 | $22.46 | $181.90 |
| 28 | WLD | USELESS | no longer qualifies | 2026-11-21 | 2026-11-22 | 1 | 27.8% | 0.66 | $3,373 | $3.96 | -$291.11 | $13.05 | -$300.20 |
| 29 | WLD | XMR | better pair | 2026-11-22 | 2026-11-23 | 1 | 32.5% | 0.47 | $5,319 | $5.31 | $189.69 | $20.44 | $174.56 |
| 30 | ACE | XMR | intraday limit | 2026-11-23 | 2026-11-23 04:00 | 0.2 | 74.1% | 0.34 | $4,685 | $31.28 | -$874.26 | $25.62 | -$868.61 |
| 31 | WLD | XMR | no longer qualifies | 2026-11-24 | 2026-11-29 | 5 | 33.6% | 0.48 | $5,021 | $5.07 | $584.85 | $18.58 | $571.34 |
| 32 | TRUMP | HYPE | intraday limit | 2026-11-29 | 2026-11-30 | 1 | 28.8% | 0.56 | $4,864 | $10.41 | -$540.97 | $28.13 | -$558.70 |
| 33 | TRUMP | VVV | intraday limit | 2026-11-30 | 2026-12-01 22:00 | 1.9 | 31.4% | 0.40 | $2,956 | $10.83 | $613.83 | $18.01 | $606.65 |
| 34 | SKY | ZEC | no longer qualifies | 2026-12-01 22:00 | 2026-12-03 | 1.1 | 20.4% | 0.47 | $3,929 | $6.11 | $308.58 | $14.56 | $300.12 |
| 35 | TRUMP | HYPE | intraday limit | 2026-12-03 | 2026-12-05 | 2 | 39.5% | 0.51 | $4,538 | $10.57 | -$317.21 | $24.99 | -$331.63 |
| 36 | TRUMP | XMR | intraday limit | 2026-12-05 | 2026-12-07 | 2 | 46.0% | 0.33 | $3,425 | $10.61 | -$0.93 | $20.69 | -$11.01 |
| 37 | kPEPE | XMR | better pair | 2026-12-07 | 2026-12-10 | 3 | 42.6% | 0.40 | $3,074 | $9.87 | -$437.76 | $12.35 | -$440.23 |
| 38 | FET | FARTCOIN | no longer qualifies | 2026-12-10 | 2026-12-11 | 1 | 48.3% | 0.77 | $5,267 | $14.30 | $68.29 | $19.89 | $62.69 |
| 39 | XRP | XMR | no longer qualifies | 2026-12-11 | 2026-12-12 | 1 | 16.0% | 0.68 | $3,769 | -$0.63 | $82.76 | $14.19 | $67.94 |
| 40 | AAVE | XMR | no longer qualifies | 2026-12-12 | 2026-12-14 | 2 | 21.0% | 0.70 | $4,037 | $4.35 | -$245.09 | $15.71 | -$256.45 |
| 41 | XRP | VVV | better pair | 2026-12-14 | 2026-12-15 | 1 | 15.3% | 0.47 | $1,678 | $1.09 | $52.12 | $6.16 | $47.05 |
| 42 | TRUMP | VVV | end of test | 2026-12-15 | 2026-12-21 | 6 | 46.2% | 0.41 | $1,604 | $14.46 | -$687.01 | $6.82 | -$679.38 |

### Original rule, 1x with limits, 180 days

43 trades, 26 profitable. Final value $10,915.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | BABY | HEMI | under 9% APY | 2026-06-24 | 2026-06-26 | 2 | 165.6% | -0.08 | $1,714 | $1.72 | $162.27 | $2.32 | $161.67 |
| 2 | LAYER | HEMI | 5-day limit | 2026-06-26 | 2026-07-01 | 5 | 151.8% | 0.26 | $2,663 | $27.93 | $166.69 | $3.09 | $191.52 |
| 3 | BABY | HEMI | under 9% APY | 2026-07-01 | 2026-07-02 | 1 | 169.3% | -0.03 | $1,839 | $0.10 | -$390.68 | $1.68 | -$392.26 |
| 4 | STABLE | HEMI | 5-day limit | 2026-07-02 | 2026-07-07 | 5 | 162.9% | -0.10 | $2,203 | $33.84 | $83.90 | $2.91 | $114.83 |
| 5 | TNSR | GRAM | under 9% APY | 2026-07-07 | 2026-07-09 | 2 | 155.9% | -0.37 | $5,039 | $1.52 | $199.97 | $8.66 | $192.82 |
| 6 | BLUR | HEMI | under 9% APY | 2026-07-09 | 2026-07-11 | 2 | 176.0% | 0.33 | $2,320 | $2.55 | -$48.55 | $3.19 | -$49.19 |
| 7 | BLUR | XMR | 5-day limit | 2026-07-11 | 2026-07-16 | 5 | 146.4% | 0.19 | $2,487 | $12.48 | -$383.40 | $2.91 | -$373.83 |
| 8 | BLUR | CASHCAT | 5-day limit | 2026-07-16 | 2026-07-21 | 5 | 455.0% | -0.62 | $834 | $13.19 | $188.70 | $0.73 | $201.15 |
| 9 | TNSR | CASHCAT | 5-day limit | 2026-07-21 | 2026-07-26 | 5 | 370.3% | -0.37 | $822 | $15.80 | $246.30 | $0.84 | $261.26 |
| 10 | BLUR | CASHCAT | 5-day limit | 2026-07-26 | 2026-07-31 | 5 | 327.4% | -0.11 | $1,036 | $7.20 | $33.65 | $0.68 | $40.17 |
| 11 | BLUR | CASHCAT | 5-day limit | 2026-07-31 | 2026-08-05 | 5 | 291.0% | 0.24 | $967 | $3.96 | -$634.43 | $0.77 | -$631.24 |
| 12 | ACE | CASHCAT | 5-day limit | 2026-08-05 | 2026-08-10 | 5 | 286.6% | 0.15 | $786 | $199.75 | $25.48 | $0.91 | $224.31 |
| 13 | ACE | CASHCAT | intraday limit | 2026-08-10 | 2026-08-15 | 5 | 448.7% | 0.11 | $724 | $22.64 | $785.73 | $0.67 | $807.70 |
| 14 | KAITO | CASHCAT | 5-day limit | 2026-08-15 | 2026-08-20 | 5 | 433.2% | -0.24 | $875 | $13.31 | -$18.37 | $0.90 | -$5.95 |
| 15 | ACE | CASHCAT | 5-day limit | 2026-08-20 | 2026-08-25 | 5 | 547.3% | -0.18 | $576 | $50.84 | -$342.48 | $0.49 | -$292.13 |
| 16 | ACE | CASHCAT | 5-day limit | 2026-08-25 | 2026-08-30 | 5 | 566.0% | -0.26 | $549 | $33.68 | -$84.92 | $0.01 | -$51.25 |
| 17 | ACE | CASHCAT | 5-day limit | 2026-08-30 | 2026-09-04 | 5 | 606.3% | -0.26 | $573 | $55.09 | -$258.59 | $0.37 | -$203.87 |
| 18 | ACE | CASHCAT | 5-day limit | 2026-09-04 | 2026-09-09 | 5 | 683.2% | -0.27 | $290 | $22.29 | $85.87 | $0.00 | $108.15 |
| 19 | ACE | CASHCAT | 5-day limit | 2026-09-09 | 2026-09-14 | 5 | 596.0% | -0.27 | $625 | $13.59 | $15.16 | $0.36 | $28.39 |
| 20 | ACE | CASHCAT | 5-day limit | 2026-09-14 | 2026-09-19 | 5 | 597.1% | -0.21 | $938 | $31.60 | -$330.11 | $1.23 | -$299.74 |
| 21 | SKR | CASHCAT | under 9% APY | 2026-09-19 | 2026-09-20 | 1 | 449.1% | -0.07 | $364 | $0.02 | $62.37 | $0.30 | $62.10 |
| 22 | SKR | PONS | 5-day limit | 2026-09-20 | 2026-09-25 | 5 | 428.9% | -0.21 | $506 | $2.58 | $9.02 | $0.29 | $11.30 |
| 23 | SKR | PONS | under 9% APY | 2026-09-25 | 2026-09-30 | 5 | 429.7% | -0.19 | $546 | $1.38 | $36.35 | $0.21 | $37.52 |
| 24 | SKR | PURR | under 9% APY | 2026-09-30 | 2026-10-01 | 1 | 343.4% | -0.12 | $880 | $0.01 | -$130.29 | $1.41 | -$131.69 |
| 25 | ACE | AZTEC | under 9% APY | 2026-10-01 | 2026-10-06 | 5 | 286.0% | -0.05 | $1,176 | $4.40 | $54.75 | $2.13 | $57.01 |
| 26 | SOPH | GOAT | under 9% APY | 2026-10-06 | 2026-10-08 | 2 | 171.5% | 0.15 | $948 | $0.69 | $43.08 | $1.66 | $42.11 |
| 27 | SAND | APEX | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 126.8% | -0.01 | $765 | $9.08 | -$143.82 | $1.02 | -$135.75 |
| 28 | SAND | GRIFFAIN | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 134.3% | -0.17 | $594 | $0.64 | -$0.24 | $0.77 | -$0.37 |
| 29 | BLUR | APEX | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 143.5% | 0.35 | $1,186 | $37.41 | -$181.98 | $2.08 | -$146.65 |
| 30 | SAND | GRIFFAIN | under 9% APY | 2026-10-21 | 2026-10-25 | 4 | 187.6% | -0.18 | $582 | $2.39 | -$49.03 | $0.77 | -$47.40 |
| 31 | SAND | APEX | 5-day limit | 2026-10-25 | 2026-10-30 | 5 | 182.0% | 0.07 | $784 | $2.13 | -$12.71 | $1.12 | -$11.69 |
| 32 | BLUR | GRIFFAIN | 5-day limit | 2026-10-30 | 2026-11-04 | 5 | 282.2% | 0.14 | $848 | $37.25 | $64.13 | $1.12 | $100.27 |
| 33 | BLUR | XMR | 5-day limit | 2026-11-04 | 2026-11-09 | 5 | 318.4% | -0.12 | $1,152 | $13.53 | -$88.65 | $0.65 | -$75.78 |
| 34 | BLUR | XMR | 5-day limit | 2026-11-09 | 2026-11-14 | 5 | 331.4% | -0.08 | $1,168 | $25.19 | $107.78 | $0.82 | $132.15 |
| 35 | INIT | XMR | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 334.0% | -0.13 | $587 | $38.00 | -$15.02 | $0.26 | $22.72 |
| 36 | INIT | XMR | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 415.8% | -0.01 | $596 | $62.83 | -$84.99 | $0.30 | -$22.45 |
| 37 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $623 | $39.16 | $51.43 | $0.47 | $90.13 |
| 38 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $517 | $0.11 | $15.52 | $0.25 | $15.38 |
| 39 | INIT | RESOLV | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 565.2% | 0.15 | $499 | $1.36 | $210.32 | $0.42 | $211.26 |
| 40 | INIT | XMR | 5-day limit | 2026-12-04 | 2026-12-09 | 5 | 568.0% | -0.14 | $971 | $5.98 | $249.72 | $1.01 | $254.69 |
| 41 | INIT | SAGA | intraday limit | 2026-12-09 | 2026-12-13 23:00 | 5.0 | 671.2% | 0.31 | $1,263 | $31.85 | $272.72 | $1.80 | $302.77 |
| 42 | MEME | XTEN | 5-day limit | 2026-12-13 23:00 | 2026-12-18 | 4.0 | 431.1% | -0.23 | $970 | $120.32 | -$5.67 | $1.34 | $113.31 |
| 43 | MEME | SAGA | end of test | 2026-12-18 | 2026-12-21 | 3 | 656.4% | 0.22 | $1,170 | $16.30 | -$13.57 | $1.64 | $1.09 |

### Original rule, 0.5x, 180 days

43 trades, 25 profitable. Final value $13,131.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | BABY | HEMI | under 9% APY | 2026-06-24 | 2026-06-26 | 2 | 165.6% | -0.08 | $2,500 | $2.50 | $236.72 | $3.39 | $235.84 |
| 2 | LAYER | HEMI | 5-day limit | 2026-06-26 | 2026-07-01 | 5 | 151.8% | 0.26 | $2,559 | $26.84 | $160.21 | $2.38 | $184.68 |
| 3 | BABY | HEMI | under 9% APY | 2026-07-01 | 2026-07-02 | 1 | 169.3% | -0.03 | $2,605 | $0.14 | -$553.55 | $2.82 | -$556.23 |
| 4 | STABLE | HEMI | 5-day limit | 2026-07-02 | 2026-07-07 | 5 | 162.9% | -0.10 | $2,466 | $37.88 | $93.92 | $3.26 | $128.54 |
| 5 | TNSR | GRAM | under 9% APY | 2026-07-07 | 2026-07-09 | 2 | 155.9% | -0.37 | $2,499 | $0.75 | $99.16 | $4.30 | $95.62 |
| 6 | BLUR | HEMI | under 9% APY | 2026-07-09 | 2026-07-11 | 2 | 176.0% | 0.33 | $2,523 | $2.77 | -$52.79 | $3.51 | -$53.52 |
| 7 | BLUR | XMR | 5-day limit | 2026-07-11 | 2026-07-16 | 5 | 146.4% | 0.19 | $2,509 | $12.58 | -$386.73 | $2.29 | -$376.43 |
| 8 | BLUR | CASHCAT | 5-day limit | 2026-07-16 | 2026-07-21 | 5 | 455.0% | -0.62 | $2,415 | $38.20 | $546.70 | $2.23 | $582.67 |
| 9 | TNSR | CASHCAT | 5-day limit | 2026-07-21 | 2026-07-26 | 5 | 370.3% | -0.37 | $2,561 | $49.19 | $766.88 | $2.67 | $813.41 |
| 10 | BLUR | CASHCAT | 5-day limit | 2026-07-26 | 2026-07-31 | 5 | 327.4% | -0.11 | $2,764 | $19.21 | $89.78 | $1.67 | $107.32 |
| 11 | BLUR | CASHCAT | 5-day limit | 2026-07-31 | 2026-08-05 | 5 | 291.0% | 0.24 | $2,790 | $11.44 | -$1,830.54 | $2.34 | -$1,821.43 |
| 12 | ACE | CASHCAT | 5-day limit | 2026-08-05 | 2026-08-10 | 5 | 286.6% | 0.15 | $2,336 | $593.56 | $75.71 | $2.38 | $666.89 |
| 13 | ACE | CASHCAT | 5-day limit | 2026-08-10 | 2026-08-15 | 5 | 448.7% | 0.11 | $2,502 | $78.28 | $2,717.18 | $2.32 | $2,793.14 |
| 14 | KAITO | CASHCAT | 5-day limit | 2026-08-15 | 2026-08-20 | 5 | 433.2% | -0.24 | $3,201 | $48.69 | -$67.18 | $3.02 | -$21.51 |
| 15 | ACE | CASHCAT | 5-day limit | 2026-08-20 | 2026-08-25 | 5 | 547.3% | -0.18 | $3,195 | $282.23 | -$1,901.06 | $3.12 | -$1,621.95 |
| 16 | ACE | CASHCAT | 5-day limit | 2026-08-25 | 2026-08-30 | 5 | 566.0% | -0.26 | $2,790 | $171.09 | -$431.41 | $0.15 | -$260.47 |
| 17 | ACE | CASHCAT | 5-day limit | 2026-08-30 | 2026-09-04 | 5 | 606.3% | -0.26 | $2,724 | $262.05 | -$1,230.09 | $0.67 | -$968.72 |
| 18 | ACE | CASHCAT | 5-day limit | 2026-09-04 | 2026-09-09 | 5 | 683.2% | -0.27 | $2,482 | $190.63 | $734.36 | $0.00 | $924.99 |
| 19 | ACE | CASHCAT | 5-day limit | 2026-09-09 | 2026-09-14 | 5 | 596.0% | -0.27 | $2,713 | $58.96 | $65.75 | $0.71 | $124.00 |
| 20 | ACE | CASHCAT | 5-day limit | 2026-09-14 | 2026-09-19 | 5 | 597.1% | -0.21 | $2,744 | $92.40 | -$965.29 | $2.26 | -$875.16 |
| 21 | SKR | CASHCAT | under 9% APY | 2026-09-19 | 2026-09-20 | 1 | 449.1% | -0.07 | $2,526 | $0.16 | $432.44 | $2.06 | $430.54 |
| 22 | SKR | PONS | 5-day limit | 2026-09-20 | 2026-09-25 | 5 | 428.9% | -0.21 | $2,633 | $13.43 | $46.97 | $1.38 | $59.01 |
| 23 | SKR | PONS | under 9% APY | 2026-09-25 | 2026-09-30 | 5 | 429.7% | -0.19 | $2,648 | $6.70 | $176.26 | $0.98 | $181.99 |
| 24 | SKR | PURR | under 9% APY | 2026-09-30 | 2026-10-01 | 1 | 343.4% | -0.12 | $2,694 | $0.03 | -$398.93 | $3.93 | -$402.83 |
| 25 | ACE | AZTEC | under 9% APY | 2026-10-01 | 2026-10-06 | 5 | 286.0% | -0.05 | $2,593 | $9.70 | $120.71 | $4.70 | $125.71 |
| 26 | SOPH | GOAT | under 9% APY | 2026-10-06 | 2026-10-08 | 2 | 171.5% | 0.15 | $2,625 | $1.91 | $119.27 | $4.60 | $116.58 |
| 27 | SAND | APEX | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 126.8% | -0.01 | $2,654 | $31.50 | -$498.87 | $3.53 | -$470.90 |
| 28 | SAND | GRIFFAIN | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 134.3% | -0.17 | $2,536 | $2.74 | -$1.02 | $3.51 | -$1.78 |
| 29 | BLUR | APEX | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 143.5% | 0.35 | $2,536 | $79.97 | -$389.03 | $4.45 | -$313.51 |
| 30 | SAND | GRIFFAIN | under 9% APY | 2026-10-21 | 2026-10-25 | 4 | 187.6% | -0.18 | $2,457 | $10.10 | -$206.95 | $3.25 | -$200.10 |
| 31 | SAND | APEX | 5-day limit | 2026-10-25 | 2026-10-30 | 5 | 182.0% | 0.07 | $2,407 | $6.55 | -$38.99 | $3.16 | -$35.60 |
| 32 | BLUR | GRIFFAIN | 5-day limit | 2026-10-30 | 2026-11-04 | 5 | 282.2% | 0.14 | $2,398 | $105.33 | $181.31 | $3.16 | $283.48 |
| 33 | BLUR | XMR | 5-day limit | 2026-11-04 | 2026-11-09 | 5 | 318.4% | -0.12 | $2,469 | $28.99 | -$189.93 | $1.14 | -$162.08 |
| 34 | BLUR | XMR | 5-day limit | 2026-11-09 | 2026-11-14 | 5 | 331.4% | -0.08 | $2,428 | $52.37 | $224.09 | $1.23 | $275.24 |
| 35 | INIT | XMR | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 334.0% | -0.13 | $2,497 | $161.70 | -$63.90 | $1.28 | $96.51 |
| 36 | INIT | XMR | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 415.8% | -0.01 | $2,521 | $265.89 | -$359.65 | $1.24 | -$94.99 |
| 37 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $2,498 | $157.06 | $206.28 | $1.38 | $361.96 |
| 38 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $2,588 | $0.54 | $77.74 | $1.22 | $77.06 |
| 39 | INIT | RESOLV | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 565.2% | 0.15 | $2,607 | $7.08 | $1,098.70 | $2.37 | $1,103.41 |
| 40 | INIT | XMR | 5-day limit | 2026-12-04 | 2026-12-09 | 5 | 568.0% | -0.14 | $2,883 | $17.76 | $741.18 | $2.76 | $756.18 |
| 41 | INIT | SAGA | 5-day limit | 2026-12-09 | 2026-12-14 | 5 | 671.2% | 0.31 | $3,072 | $77.48 | $608.64 | $2.96 | $683.16 |
| 42 | BIGTIME | SAGA | 5-day limit | 2026-12-14 | 2026-12-19 | 5 | 563.6% | 0.03 | $3,243 | $64.49 | $138.78 | $3.11 | $200.17 |
| 43 | MEME | SAGA | end of test | 2026-12-19 | 2026-12-21 | 2 | 648.7% | 0.22 | $3,293 | $25.79 | -$61.27 | $4.40 | -$39.89 |

### Original rule, 1x, 180 days

43 trades, 25 profitable. Final value $14,403.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | BABY | HEMI | under 9% APY | 2026-06-24 | 2026-06-26 | 2 | 165.6% | -0.08 | $5,000 | $5.01 | $473.45 | $6.77 | $471.68 |
| 2 | LAYER | HEMI | 5-day limit | 2026-06-26 | 2026-07-01 | 5 | 151.8% | 0.26 | $5,237 | $54.93 | $327.85 | $4.92 | $377.86 |
| 3 | BABY | HEMI | under 9% APY | 2026-07-01 | 2026-07-02 | 1 | 169.3% | -0.03 | $5,426 | $0.30 | -$1,152.80 | $6.03 | -$1,158.54 |
| 4 | STABLE | HEMI | 5-day limit | 2026-07-02 | 2026-07-07 | 5 | 162.9% | -0.10 | $4,847 | $74.44 | $184.57 | $6.41 | $252.61 |
| 5 | TNSR | GRAM | under 9% APY | 2026-07-07 | 2026-07-09 | 2 | 155.9% | -0.37 | $4,974 | $1.50 | $197.39 | $8.55 | $190.34 |
| 6 | BLUR | HEMI | under 9% APY | 2026-07-09 | 2026-07-11 | 2 | 176.0% | 0.33 | $5,069 | $5.57 | -$106.07 | $7.06 | -$107.56 |
| 7 | BLUR | XMR | 5-day limit | 2026-07-11 | 2026-07-16 | 5 | 146.4% | 0.19 | $5,014 | $25.15 | -$772.90 | $4.57 | -$752.32 |
| 8 | BLUR | CASHCAT | 5-day limit | 2026-07-16 | 2026-07-21 | 5 | 455.0% | -0.62 | $4,638 | $73.38 | $1,050.01 | $4.21 | $1,119.18 |
| 9 | TNSR | CASHCAT | 5-day limit | 2026-07-21 | 2026-07-26 | 5 | 370.3% | -0.37 | $5,198 | $99.85 | $1,556.69 | $5.50 | $1,651.04 |
| 10 | BLUR | CASHCAT | 5-day limit | 2026-07-26 | 2026-07-31 | 5 | 327.4% | -0.11 | $6,023 | $41.87 | $195.65 | $3.77 | $233.75 |
| 11 | BLUR | CASHCAT | 5-day limit | 2026-07-31 | 2026-08-05 | 5 | 291.0% | 0.24 | $6,139 | $25.17 | -$4,027.17 | $5.64 | -$4,007.64 |
| 12 | ACE | CASHCAT | 5-day limit | 2026-08-05 | 2026-08-10 | 5 | 286.6% | 0.15 | $4,138 | $1,051.54 | $134.12 | $3.95 | $1,181.71 |
| 13 | ACE | CASHCAT | 5-day limit | 2026-08-10 | 2026-08-15 | 5 | 448.7% | 0.11 | $4,727 | $147.89 | $5,133.30 | $4.38 | $5,276.81 |
| 14 | KAITO | CASHCAT | 5-day limit | 2026-08-15 | 2026-08-20 | 5 | 433.2% | -0.24 | $7,367 | $112.06 | -$154.61 | $7.41 | -$49.97 |
| 15 | ACE | CASHCAT | 5-day limit | 2026-08-20 | 2026-08-25 | 5 | 547.3% | -0.18 | $7,341 | $648.44 | -$4,367.84 | $8.01 | -$3,727.41 |
| 16 | ACE | CASHCAT | 5-day limit | 2026-08-25 | 2026-08-30 | 5 | 566.0% | -0.26 | $5,478 | $335.97 | -$847.15 | $0.35 | -$511.53 |
| 17 | ACE | CASHCAT | 5-day limit | 2026-08-30 | 2026-09-04 | 5 | 606.3% | -0.26 | $5,220 | $502.15 | -$2,357.15 | $1.65 | -$1,856.66 |
| 18 | ACE | CASHCAT | 5-day limit | 2026-09-04 | 2026-09-09 | 5 | 683.2% | -0.27 | $4,292 | $329.66 | $1,269.98 | $0.00 | $1,599.64 |
| 19 | ACE | CASHCAT | 5-day limit | 2026-09-09 | 2026-09-14 | 5 | 596.0% | -0.27 | $5,092 | $110.65 | $123.39 | $1.59 | $232.45 |
| 20 | ACE | CASHCAT | 5-day limit | 2026-09-14 | 2026-09-19 | 5 | 597.1% | -0.21 | $5,208 | $175.35 | -$1,831.85 | $4.52 | -$1,661.03 |
| 21 | SKR | CASHCAT | under 9% APY | 2026-09-19 | 2026-09-20 | 1 | 449.1% | -0.07 | $4,379 | $0.28 | $749.72 | $3.58 | $746.43 |
| 22 | SKR | PONS | 5-day limit | 2026-09-20 | 2026-09-25 | 5 | 428.9% | -0.21 | $4,751 | $24.23 | $84.74 | $2.54 | $106.42 |
| 23 | SKR | PONS | under 9% APY | 2026-09-25 | 2026-09-30 | 5 | 429.7% | -0.19 | $4,804 | $12.16 | $319.78 | $1.77 | $330.17 |
| 24 | SKR | PURR | under 9% APY | 2026-09-30 | 2026-10-01 | 1 | 343.4% | -0.12 | $4,970 | $0.06 | -$736.02 | $7.29 | -$743.25 |
| 25 | ACE | AZTEC | under 9% APY | 2026-10-01 | 2026-10-06 | 5 | 286.0% | -0.05 | $4,599 | $17.20 | $214.10 | $8.34 | $222.96 |
| 26 | SOPH | GOAT | under 9% APY | 2026-10-06 | 2026-10-08 | 2 | 171.5% | 0.15 | $4,711 | $3.43 | $214.06 | $8.26 | $209.24 |
| 27 | SAND | APEX | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 126.8% | -0.01 | $4,815 | $57.16 | -$905.20 | $6.41 | -$854.45 |
| 28 | SAND | GRIFFAIN | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 134.3% | -0.17 | $4,387 | $4.75 | -$1.77 | $5.99 | -$3.00 |
| 29 | BLUR | APEX | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 143.5% | 0.35 | $4,386 | $138.34 | -$673.00 | $7.69 | -$542.35 |
| 30 | SAND | GRIFFAIN | under 9% APY | 2026-10-21 | 2026-10-25 | 4 | 187.6% | -0.18 | $4,115 | $16.91 | -$346.60 | $5.44 | -$335.12 |
| 31 | SAND | APEX | 5-day limit | 2026-10-25 | 2026-10-30 | 5 | 182.0% | 0.07 | $3,947 | $10.74 | -$63.93 | $5.16 | -$58.35 |
| 32 | BLUR | GRIFFAIN | 5-day limit | 2026-10-30 | 2026-11-04 | 5 | 282.2% | 0.14 | $3,918 | $172.08 | $296.23 | $5.16 | $463.15 |
| 33 | BLUR | XMR | 5-day limit | 2026-11-04 | 2026-11-09 | 5 | 318.4% | -0.12 | $4,149 | $48.71 | -$319.19 | $1.97 | -$272.44 |
| 34 | BLUR | XMR | 5-day limit | 2026-11-09 | 2026-11-14 | 5 | 331.4% | -0.08 | $4,012 | $86.53 | $370.27 | $1.97 | $454.83 |
| 35 | INIT | XMR | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 334.0% | -0.13 | $4,240 | $274.57 | -$108.51 | $2.22 | $163.84 |
| 36 | INIT | XMR | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 415.8% | -0.01 | $4,321 | $455.77 | -$616.48 | $2.16 | -$162.86 |
| 37 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $4,241 | $266.69 | $350.27 | $2.27 | $614.69 |
| 38 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $4,547 | $0.95 | $136.61 | $2.20 | $135.36 |
| 39 | INIT | RESOLV | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 565.2% | 0.15 | $4,616 | $12.54 | $1,945.11 | $3.98 | $1,953.67 |
| 40 | INIT | XMR | 5-day limit | 2026-12-04 | 2026-12-09 | 5 | 568.0% | -0.14 | $5,593 | $34.45 | $1,437.71 | $5.19 | $1,466.98 |
| 41 | INIT | SAGA | 5-day limit | 2026-12-09 | 2026-12-14 | 5 | 671.2% | 0.31 | $6,326 | $159.54 | $1,253.33 | $6.09 | $1,406.78 |
| 42 | BIGTIME | SAGA | 5-day limit | 2026-12-14 | 2026-12-19 | 5 | 563.6% | 0.03 | $7,030 | $139.80 | $300.84 | $6.88 | $433.77 |
| 43 | MEME | SAGA | end of test | 2026-12-19 | 2026-12-21 | 2 | 648.7% | 0.22 | $7,247 | $56.75 | -$134.83 | $9.74 | -$87.82 |

### Original rule, 2x, 180 days

11 trades, 7 profitable. Final value $0.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | BABY | HEMI | under 9% APY | 2026-06-24 | 2026-06-26 | 2 | 165.6% | -0.08 | $10,000 | $10.02 | $946.90 | $13.54 | $943.37 |
| 2 | LAYER | HEMI | 5-day limit | 2026-06-26 | 2026-07-01 | 5 | 151.8% | 0.26 | $10,948 | $114.83 | $685.36 | $10.46 | $789.73 |
| 3 | BABY | HEMI | under 9% APY | 2026-07-01 | 2026-07-02 | 1 | 169.3% | -0.03 | $11,738 | $0.64 | -$2,493.85 | $13.77 | -$2,506.98 |
| 4 | STABLE | HEMI | 5-day limit | 2026-07-02 | 2026-07-07 | 5 | 162.9% | -0.10 | $9,234 | $141.81 | $351.61 | $12.21 | $481.21 |
| 5 | TNSR | GRAM | under 9% APY | 2026-07-07 | 2026-07-09 | 2 | 155.9% | -0.37 | $9,715 | $2.93 | $385.56 | $16.70 | $371.78 |
| 6 | BLUR | HEMI | under 9% APY | 2026-07-09 | 2026-07-11 | 2 | 176.0% | 0.33 | $10,087 | $11.09 | -$211.08 | $14.10 | -$214.09 |
| 7 | BLUR | XMR | 5-day limit | 2026-07-11 | 2026-07-16 | 5 | 146.4% | 0.19 | $9,870 | $49.50 | -$1,521.32 | $9.08 | -$1,480.89 |
| 8 | BLUR | CASHCAT | 5-day limit | 2026-07-16 | 2026-07-21 | 5 | 455.0% | -0.62 | $8,389 | $132.71 | $1,899.08 | $7.39 | $2,024.41 |
| 9 | TNSR | CASHCAT | 5-day limit | 2026-07-21 | 2026-07-26 | 5 | 370.3% | -0.37 | $10,412 | $200.03 | $3,118.43 | $11.32 | $3,307.14 |
| 10 | BLUR | CASHCAT | 5-day limit | 2026-07-26 | 2026-07-31 | 5 | 327.4% | -0.11 | $13,720 | $95.38 | $445.68 | $9.04 | $532.01 |
| 11 | BLUR | CASHCAT | liquidated | 2026-07-31 | 2026-08-05 | 5 | 291.0% | 0.24 | $14,248 | $58.41 | -$14,304.93 | $1.17 | -$14,247.69 |

### Original rule, 3x, 180 days

10 trades, 6 profitable. Final value $0.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | BABY | HEMI | under 9% APY | 2026-06-24 | 2026-06-26 | 2 | 165.6% | -0.08 | $15,000 | $15.02 | $1,420.34 | $20.31 | $1,415.05 |
| 2 | LAYER | HEMI | 5-day limit | 2026-06-26 | 2026-07-01 | 5 | 151.8% | 0.26 | $17,133 | $179.70 | $1,072.55 | $16.64 | $1,235.61 |
| 3 | BABY | HEMI | under 9% APY | 2026-07-01 | 2026-07-02 | 1 | 169.3% | -0.03 | $18,987 | $1.04 | -$4,034.05 | $23.42 | -$4,056.42 |
| 4 | STABLE | HEMI | 5-day limit | 2026-07-02 | 2026-07-07 | 5 | 162.9% | -0.10 | $12,911 | $198.29 | $491.64 | $17.07 | $672.86 |
| 5 | TNSR | GRAM | under 9% APY | 2026-07-07 | 2026-07-09 | 2 | 155.9% | -0.37 | $13,918 | $4.20 | $552.32 | $23.93 | $532.59 |
| 6 | BLUR | HEMI | under 9% APY | 2026-07-09 | 2026-07-11 | 2 | 176.0% | 0.33 | $14,717 | $16.19 | -$307.95 | $20.65 | -$312.42 |
| 7 | BLUR | XMR | 5-day limit | 2026-07-11 | 2026-07-16 | 5 | 146.4% | 0.19 | $14,242 | $71.43 | -$2,195.18 | $13.58 | -$2,137.33 |
| 8 | BLUR | CASHCAT | 5-day limit | 2026-07-16 | 2026-07-21 | 5 | 455.0% | -0.62 | $11,036 | $174.59 | $2,498.29 | $9.72 | $2,663.16 |
| 9 | TNSR | CASHCAT | 5-day limit | 2026-07-21 | 2026-07-26 | 5 | 370.3% | -0.37 | $15,027 | $288.68 | $4,500.51 | $16.69 | $4,772.50 |
| 10 | BLUR | CASHCAT | liquidated | 2026-07-26 | 2026-07-30 | 4 | 327.4% | -0.11 | $22,189 | $127.25 | -$14,897.65 | $15.20 | -$14,785.59 |

### Original rule, 1x with limits, 90 days

23 trades, 13 profitable. Final value $10,819.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | SKR | PONS | 5-day limit | 2026-09-22 | 2026-09-27 | 5 | 430.3% | -0.21 | $1,034 | $4.32 | -$128.28 | $0.93 | -$124.89 |
| 2 | SKR | PONS | under 9% APY | 2026-09-27 | 2026-09-30 | 3 | 429.5% | -0.18 | $1,110 | $0.75 | $152.65 | $0.47 | $152.93 |
| 3 | SKR | PURR | under 9% APY | 2026-09-30 | 2026-10-01 | 1 | 343.4% | -0.12 | $1,739 | $0.02 | -$257.62 | $2.76 | -$260.36 |
| 4 | ACE | AZTEC | under 9% APY | 2026-10-01 | 2026-10-06 | 5 | 286.0% | -0.05 | $2,295 | $8.58 | $106.83 | $4.16 | $111.26 |
| 5 | SOPH | GOAT | under 9% APY | 2026-10-06 | 2026-10-08 | 2 | 171.5% | 0.15 | $1,861 | $1.36 | $84.55 | $3.26 | $82.65 |
| 6 | SAND | APEX | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 126.8% | -0.01 | $1,508 | $17.90 | -$283.41 | $2.01 | -$267.52 |
| 7 | SAND | GRIFFAIN | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 134.3% | -0.17 | $1,154 | $1.25 | -$0.46 | $1.49 | -$0.71 |
| 8 | BLUR | APEX | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 143.5% | 0.35 | $2,305 | $72.71 | -$353.72 | $4.04 | -$285.05 |
| 9 | SAND | GRIFFAIN | under 9% APY | 2026-10-21 | 2026-10-25 | 4 | 187.6% | -0.18 | $1,115 | $4.58 | -$93.87 | $1.47 | -$90.76 |
| 10 | SAND | APEX | 5-day limit | 2026-10-25 | 2026-10-30 | 5 | 182.0% | 0.07 | $1,495 | $4.07 | -$24.21 | $2.12 | -$22.27 |
| 11 | BLUR | GRIFFAIN | 5-day limit | 2026-10-30 | 2026-11-04 | 5 | 282.2% | 0.14 | $1,614 | $70.90 | $122.05 | $2.13 | $190.82 |
| 12 | BLUR | XMR | 5-day limit | 2026-11-04 | 2026-11-09 | 5 | 318.4% | -0.12 | $2,215 | $26.01 | -$170.42 | $1.27 | -$145.68 |
| 13 | BLUR | XMR | 5-day limit | 2026-11-09 | 2026-11-14 | 5 | 331.4% | -0.08 | $2,227 | $48.04 | $205.58 | $1.54 | $252.08 |
| 14 | INIT | XMR | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 334.0% | -0.13 | $1,134 | $73.46 | -$29.03 | $0.51 | $43.92 |
| 15 | INIT | XMR | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 415.8% | -0.01 | $1,154 | $121.72 | -$164.64 | $0.58 | -$43.49 |
| 16 | INIT | SAGA | intraday limit | 2026-11-24 | 2026-11-27 14:00 | 3.6 | 592.7% | 0.15 | $1,204 | $72.78 | $273.94 | $1.97 | $344.74 |
| 17 | BIGTIME | XTEN | daily limit | 2026-11-27 14:00 | 2026-11-27 19:00 | 0.2 | 169.9% | -0.21 | $1,425 | $3.42 | -$275.88 | $2.62 | -$275.08 |
| 18 | INIT | SAGA | under 9% APY | 2026-11-28 | 2026-11-30 | 2 | 653.0% | 0.30 | $985 | $2.47 | $78.69 | $1.33 | $79.83 |
| 19 | INIT | RESOLV | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 565.2% | 0.15 | $969 | $2.63 | $408.53 | $0.93 | $410.23 |
| 20 | INIT | XMR | 5-day limit | 2026-12-04 | 2026-12-09 | 5 | 568.0% | -0.14 | $963 | $5.93 | $247.53 | $0.85 | $252.61 |
| 21 | INIT | SAGA | intraday limit | 2026-12-09 | 2026-12-13 23:00 | 5.0 | 671.2% | 0.31 | $1,252 | $31.57 | $270.33 | $1.78 | $300.11 |
| 22 | MEME | XTEN | 5-day limit | 2026-12-13 23:00 | 2026-12-18 | 4.0 | 431.1% | -0.23 | $961 | $119.26 | -$5.62 | $1.33 | $112.32 |
| 23 | MEME | SAGA | end of test | 2026-12-18 | 2026-12-21 | 3 | 656.4% | 0.22 | $1,160 | $16.16 | -$13.45 | $1.62 | $1.08 |

### Original rule, 0.5x, 90 days

22 trades, 12 profitable. Final value $12,228.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | SKR | PONS | 5-day limit | 2026-09-22 | 2026-09-27 | 5 | 430.3% | -0.21 | $2,500 | $10.46 | -$310.26 | $2.35 | -$302.15 |
| 2 | SKR | PONS | under 9% APY | 2026-09-27 | 2026-09-30 | 3 | 429.5% | -0.18 | $2,424 | $1.64 | $333.48 | $0.90 | $334.21 |
| 3 | SKR | PURR | under 9% APY | 2026-09-30 | 2026-10-01 | 1 | 343.4% | -0.12 | $2,508 | $0.03 | -$371.48 | $3.63 | -$375.09 |
| 4 | ACE | AZTEC | under 9% APY | 2026-10-01 | 2026-10-06 | 5 | 286.0% | -0.05 | $2,415 | $9.03 | $112.41 | $4.38 | $117.06 |
| 5 | SOPH | GOAT | under 9% APY | 2026-10-06 | 2026-10-08 | 2 | 171.5% | 0.15 | $2,444 | $1.78 | $111.06 | $4.28 | $108.56 |
| 6 | SAND | APEX | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 126.8% | -0.01 | $2,471 | $29.34 | -$464.55 | $3.29 | -$438.50 |
| 7 | SAND | GRIFFAIN | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 134.3% | -0.17 | $2,361 | $2.56 | -$0.95 | $3.26 | -$1.66 |
| 8 | BLUR | APEX | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 143.5% | 0.35 | $2,361 | $74.47 | -$362.27 | $4.14 | -$291.94 |
| 9 | SAND | GRIFFAIN | under 9% APY | 2026-10-21 | 2026-10-25 | 4 | 187.6% | -0.18 | $2,288 | $9.40 | -$192.72 | $3.02 | -$186.33 |
| 10 | SAND | APEX | 5-day limit | 2026-10-25 | 2026-10-30 | 5 | 182.0% | 0.07 | $2,241 | $6.10 | -$36.30 | $2.95 | -$33.15 |
| 11 | BLUR | GRIFFAIN | 5-day limit | 2026-10-30 | 2026-11-04 | 5 | 282.2% | 0.14 | $2,233 | $98.08 | $168.84 | $2.94 | $263.98 |
| 12 | BLUR | XMR | 5-day limit | 2026-11-04 | 2026-11-09 | 5 | 318.4% | -0.12 | $2,299 | $26.99 | -$176.86 | $1.06 | -$150.93 |
| 13 | BLUR | XMR | 5-day limit | 2026-11-09 | 2026-11-14 | 5 | 331.4% | -0.08 | $2,261 | $48.77 | $208.68 | $1.14 | $256.30 |
| 14 | INIT | XMR | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 334.0% | -0.13 | $2,325 | $150.57 | -$59.51 | $1.19 | $89.87 |
| 15 | INIT | XMR | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 415.8% | -0.01 | $2,348 | $247.60 | -$334.91 | $1.15 | -$88.46 |
| 16 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $2,326 | $146.26 | $192.09 | $1.29 | $337.06 |
| 17 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $2,410 | $0.50 | $72.39 | $1.14 | $71.76 |
| 18 | INIT | RESOLV | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 565.2% | 0.15 | $2,428 | $6.59 | $1,023.12 | $2.21 | $1,027.50 |
| 19 | INIT | XMR | 5-day limit | 2026-12-04 | 2026-12-09 | 5 | 568.0% | -0.14 | $2,685 | $16.54 | $690.19 | $2.57 | $704.16 |
| 20 | INIT | SAGA | 5-day limit | 2026-12-09 | 2026-12-14 | 5 | 671.2% | 0.31 | $2,861 | $72.15 | $566.77 | $2.75 | $636.16 |
| 21 | BIGTIME | SAGA | 5-day limit | 2026-12-14 | 2026-12-19 | 5 | 563.6% | 0.03 | $3,020 | $60.06 | $129.23 | $2.89 | $186.40 |
| 22 | MEME | SAGA | end of test | 2026-12-19 | 2026-12-21 | 2 | 648.7% | 0.22 | $3,067 | $24.01 | -$57.05 | $4.10 | -$37.14 |

### Original rule, 1x, 90 days

22 trades, 12 profitable. Final value $14,557.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | SKR | PONS | 5-day limit | 2026-09-22 | 2026-09-27 | 5 | 430.3% | -0.21 | $5,000 | $20.92 | -$620.52 | $4.76 | -$604.37 |
| 2 | SKR | PONS | under 9% APY | 2026-09-27 | 2026-09-30 | 3 | 429.5% | -0.18 | $4,698 | $3.17 | $646.19 | $1.69 | $647.67 |
| 3 | SKR | PURR | under 9% APY | 2026-09-30 | 2026-10-01 | 1 | 343.4% | -0.12 | $5,022 | $0.06 | -$743.86 | $7.34 | -$751.14 |
| 4 | ACE | AZTEC | under 9% APY | 2026-10-01 | 2026-10-06 | 5 | 286.0% | -0.05 | $4,648 | $17.39 | $216.38 | $8.43 | $225.34 |
| 5 | SOPH | GOAT | under 9% APY | 2026-10-06 | 2026-10-08 | 2 | 171.5% | 0.15 | $4,761 | $3.47 | $216.34 | $8.35 | $211.47 |
| 6 | SAND | APEX | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 126.8% | -0.01 | $4,867 | $57.77 | -$914.85 | $6.47 | -$863.55 |
| 7 | SAND | GRIFFAIN | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 134.3% | -0.17 | $4,434 | $4.80 | -$1.78 | $6.05 | -$3.04 |
| 8 | BLUR | APEX | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 143.5% | 0.35 | $4,433 | $139.82 | -$680.17 | $7.77 | -$548.13 |
| 9 | SAND | GRIFFAIN | under 9% APY | 2026-10-21 | 2026-10-25 | 4 | 187.6% | -0.18 | $4,159 | $17.09 | -$350.29 | $5.49 | -$338.69 |
| 10 | SAND | APEX | 5-day limit | 2026-10-25 | 2026-10-30 | 5 | 182.0% | 0.07 | $3,989 | $10.85 | -$64.61 | $5.21 | -$58.97 |
| 11 | BLUR | GRIFFAIN | 5-day limit | 2026-10-30 | 2026-11-04 | 5 | 282.2% | 0.14 | $3,960 | $173.92 | $299.38 | $5.22 | $468.08 |
| 12 | BLUR | XMR | 5-day limit | 2026-11-04 | 2026-11-09 | 5 | 318.4% | -0.12 | $4,193 | $49.23 | -$322.59 | $1.99 | -$275.34 |
| 13 | BLUR | XMR | 5-day limit | 2026-11-09 | 2026-11-14 | 5 | 331.4% | -0.08 | $4,055 | $87.45 | $374.22 | $1.99 | $459.68 |
| 14 | INIT | XMR | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 334.0% | -0.13 | $4,285 | $277.49 | -$109.66 | $2.25 | $165.58 |
| 15 | INIT | XMR | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 415.8% | -0.01 | $4,367 | $460.63 | -$623.05 | $2.18 | -$164.60 |
| 16 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $4,286 | $269.53 | $354.00 | $2.29 | $621.24 |
| 17 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $4,596 | $0.96 | $138.06 | $2.22 | $136.80 |
| 18 | INIT | RESOLV | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 565.2% | 0.15 | $4,665 | $12.67 | $1,965.84 | $4.02 | $1,974.49 |
| 19 | INIT | XMR | 5-day limit | 2026-12-04 | 2026-12-09 | 5 | 568.0% | -0.14 | $5,652 | $34.82 | $1,453.03 | $5.24 | $1,482.61 |
| 20 | INIT | SAGA | 5-day limit | 2026-12-09 | 2026-12-14 | 5 | 671.2% | 0.31 | $6,394 | $161.24 | $1,266.68 | $6.15 | $1,421.77 |
| 21 | BIGTIME | SAGA | 5-day limit | 2026-12-14 | 2026-12-19 | 5 | 563.6% | 0.03 | $7,105 | $141.29 | $304.05 | $6.95 | $438.39 |
| 22 | MEME | SAGA | end of test | 2026-12-19 | 2026-12-21 | 2 | 648.7% | 0.22 | $7,324 | $57.36 | -$136.27 | $9.84 | -$88.76 |

### Original rule, 2x, 90 days

22 trades, 12 profitable. Final value $19,173.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | SKR | PONS | 5-day limit | 2026-09-22 | 2026-09-27 | 5 | 430.3% | -0.21 | $10,000 | $41.83 | -$1,241.05 | $10.02 | -$1,209.24 |
| 2 | SKR | PONS | under 9% APY | 2026-09-27 | 2026-09-30 | 3 | 429.5% | -0.18 | $8,792 | $5.93 | $1,209.28 | $3.12 | $1,212.10 |
| 3 | SKR | PURR | under 9% APY | 2026-09-30 | 2026-10-01 | 1 | 343.4% | -0.12 | $10,006 | $0.11 | -$1,481.94 | $14.86 | -$1,496.69 |
| 4 | ACE | AZTEC | under 9% APY | 2026-10-01 | 2026-10-06 | 5 | 286.0% | -0.05 | $8,516 | $31.85 | $396.40 | $15.44 | $412.81 |
| 5 | SOPH | GOAT | under 9% APY | 2026-10-06 | 2026-10-08 | 2 | 171.5% | 0.15 | $8,927 | $6.51 | $405.65 | $15.65 | $396.51 |
| 6 | SAND | APEX | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 126.8% | -0.01 | $9,323 | $110.68 | -$1,752.64 | $12.40 | -$1,654.36 |
| 7 | SAND | GRIFFAIN | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 134.3% | -0.17 | $7,665 | $8.29 | -$3.08 | $10.15 | -$4.94 |
| 8 | BLUR | APEX | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 143.5% | 0.35 | $7,663 | $241.68 | -$1,175.69 | $13.44 | -$947.45 |
| 9 | SAND | GRIFFAIN | under 9% APY | 2026-10-21 | 2026-10-25 | 4 | 187.6% | -0.18 | $6,715 | $27.60 | -$565.59 | $8.87 | -$546.86 |
| 10 | SAND | APEX | 5-day limit | 2026-10-25 | 2026-10-30 | 5 | 182.0% | 0.07 | $6,165 | $16.77 | -$99.86 | $7.94 | -$91.03 |
| 11 | BLUR | GRIFFAIN | 5-day limit | 2026-10-30 | 2026-11-04 | 5 | 282.2% | 0.14 | $6,076 | $266.85 | $459.35 | $8.00 | $718.20 |
| 12 | BLUR | XMR | 5-day limit | 2026-11-04 | 2026-11-09 | 5 | 318.4% | -0.12 | $6,792 | $79.74 | -$522.49 | $3.42 | -$446.17 |
| 13 | BLUR | XMR | 5-day limit | 2026-11-09 | 2026-11-14 | 5 | 331.4% | -0.08 | $6,343 | $136.80 | $585.41 | $2.97 | $719.25 |
| 14 | INIT | XMR | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 334.0% | -0.13 | $7,065 | $457.48 | -$180.79 | $3.84 | $272.84 |
| 15 | INIT | XMR | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 415.8% | -0.01 | $7,335 | $773.64 | -$1,046.42 | $3.78 | -$276.56 |
| 16 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $7,062 | $444.09 | $583.25 | $3.65 | $1,023.69 |
| 17 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $8,082 | $1.69 | $242.81 | $4.22 | $240.27 |
| 18 | INIT | RESOLV | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 565.2% | 0.15 | $8,326 | $22.61 | $3,508.55 | $6.94 | $3,524.21 |
| 19 | INIT | XMR | 5-day limit | 2026-12-04 | 2026-12-09 | 5 | 568.0% | -0.14 | $11,850 | $72.99 | $3,046.26 | $11.05 | $3,108.20 |
| 20 | INIT | SAGA | 5-day limit | 2026-12-09 | 2026-12-14 | 5 | 671.2% | 0.31 | $14,960 | $377.26 | $2,963.67 | $14.60 | $3,326.34 |
| 21 | BIGTIME | SAGA | 5-day limit | 2026-12-14 | 2026-12-19 | 5 | 563.6% | 0.03 | $18,289 | $363.70 | $782.63 | $18.52 | $1,127.80 |
| 22 | MEME | SAGA | end of test | 2026-12-19 | 2026-12-21 | 2 | 648.7% | 0.22 | $19,417 | $152.06 | -$361.27 | $26.34 | -$235.54 |

### Original rule, 3x, 90 days

22 trades, 12 profitable. Final value $23,073.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | SKR | PONS | 5-day limit | 2026-09-22 | 2026-09-27 | 5 | 430.3% | -0.21 | $15,000 | $62.75 | -$1,861.57 | $15.85 | -$1,814.67 |
| 2 | SKR | PONS | under 9% APY | 2026-09-27 | 2026-09-30 | 3 | 429.5% | -0.18 | $12,282 | $8.29 | $1,689.28 | $4.36 | $1,693.22 |
| 3 | SKR | PURR | under 9% APY | 2026-09-30 | 2026-10-01 | 1 | 343.4% | -0.12 | $14,824 | $0.17 | -$2,195.56 | $22.33 | -$2,217.73 |
| 4 | ACE | AZTEC | under 9% APY | 2026-10-01 | 2026-10-06 | 5 | 286.0% | -0.05 | $11,512 | $43.06 | $535.89 | $20.87 | $558.08 |
| 5 | SOPH | GOAT | under 9% APY | 2026-10-06 | 2026-10-08 | 2 | 171.5% | 0.15 | $12,344 | $9.00 | $560.94 | $21.64 | $548.30 |
| 6 | SAND | APEX | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 126.8% | -0.01 | $13,167 | $156.30 | -$2,475.17 | $17.72 | -$2,336.59 |
| 7 | SAND | GRIFFAIN | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 134.3% | -0.17 | $9,655 | $10.45 | -$3.88 | $12.49 | -$5.93 |
| 8 | BLUR | APEX | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 143.5% | 0.35 | $9,649 | $304.33 | -$1,480.50 | $16.92 | -$1,193.09 |
| 9 | SAND | GRIFFAIN | under 9% APY | 2026-10-21 | 2026-10-25 | 4 | 187.6% | -0.18 | $7,860 | $32.30 | -$661.98 | $10.38 | -$640.06 |
| 10 | SAND | APEX | 5-day limit | 2026-10-25 | 2026-10-30 | 5 | 182.0% | 0.07 | $6,892 | $18.75 | -$111.64 | $8.74 | -$101.64 |
| 11 | BLUR | GRIFFAIN | 5-day limit | 2026-10-30 | 2026-11-04 | 5 | 282.2% | 0.14 | $6,743 | $296.16 | $509.81 | $8.88 | $797.08 |
| 12 | BLUR | XMR | 5-day limit | 2026-11-04 | 2026-11-09 | 5 | 318.4% | -0.12 | $7,935 | $93.16 | -$610.43 | $4.27 | -$521.54 |
| 13 | BLUR | XMR | 5-day limit | 2026-11-09 | 2026-11-14 | 5 | 331.4% | -0.08 | $7,148 | $154.18 | $659.75 | $3.24 | $810.69 |
| 14 | INIT | XMR | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 334.0% | -0.13 | $8,369 | $541.91 | -$214.16 | $4.69 | $323.06 |
| 15 | INIT | XMR | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 415.8% | -0.01 | $8,849 | $933.30 | -$1,262.38 | $4.69 | -$333.77 |
| 16 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $8,354 | $525.35 | $689.99 | $4.25 | $1,211.09 |
| 17 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $10,165 | $2.12 | $305.37 | $5.80 | $301.69 |
| 18 | INIT | RESOLV | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 565.2% | 0.15 | $10,624 | $28.85 | $4,476.98 | $8.92 | $4,496.92 |
| 19 | INIT | XMR | 5-day limit | 2026-12-04 | 2026-12-09 | 5 | 568.0% | -0.14 | $17,369 | $106.99 | $4,465.05 | $17.10 | $4,554.94 |
| 20 | INIT | SAGA | 5-day limit | 2026-12-09 | 2026-12-14 | 5 | 671.2% | 0.31 | $24,206 | $610.44 | $4,795.47 | $24.62 | $5,381.30 |
| 21 | BIGTIME | SAGA | 5-day limit | 2026-12-14 | 2026-12-19 | 5 | 563.6% | 0.03 | $32,286 | $642.04 | $1,381.60 | $33.63 | $1,990.01 |
| 22 | MEME | SAGA | end of test | 2026-12-19 | 2026-12-21 | 2 | 648.7% | 0.22 | $35,274 | $276.24 | -$656.29 | $48.26 | -$428.31 |

### Hedged rule, 1x with limits, 180 days

48 trades, 28 profitable. Final value $11,250.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | BABY | HEMI | under 9% APY | 2026-06-24 | 2026-06-26 | 2 | 165.6% | -0.08 | $1,714 | $1.72 | $162.27 | $2.32 | $161.67 |
| 2 | LAYER | HEMI | 5-day limit | 2026-06-26 | 2026-07-01 | 5 | 151.8% | 0.26 | $2,663 | $27.93 | $166.69 | $1.69 | $192.92 |
| 3 | LAYER | HEMI | intraday limit | 2026-07-01 | 2026-07-02 | 1 | 167.2% | 0.30 | $2,936 | $0.63 | -$580.51 | $2.58 | -$582.46 |
| 4 | TNSR | HEMI | 5-day limit | 2026-07-02 | 2026-07-07 | 5 | 166.8% | 0.23 | $1,776 | $6.99 | $170.14 | $0.82 | $176.30 |
| 5 | TNSR | HEMI | under 9% APY | 2026-07-07 | 2026-07-09 | 2 | 171.0% | 0.17 | $1,804 | $0.64 | $72.12 | $0.81 | $71.95 |
| 6 | BLUR | HEMI | under 9% APY | 2026-07-09 | 2026-07-11 | 2 | 176.0% | 0.33 | $2,263 | $2.49 | -$47.36 | $2.39 | -$47.26 |
| 7 | BLUR | ZRO | 5-day limit | 2026-07-11 | 2026-07-16 | 5 | 139.4% | 0.40 | $2,544 | $13.54 | -$43.50 | $3.25 | -$33.20 |
| 8 | TNSR | CASHCAT | 5-day limit | 2026-07-16 | 2026-07-21 | 5 | 446.5% | 0.30 | $933 | $14.55 | $228.14 | $1.25 | $241.44 |
| 9 | BLUR | CASHCAT | 5-day limit | 2026-07-21 | 2026-07-26 | 5 | 371.9% | -0.06 | $874 | $12.00 | $203.18 | $0.48 | $214.70 |
| 10 | BLUR | CASHCAT | 5-day limit | 2026-07-26 | 2026-07-31 | 5 | 327.4% | -0.11 | $1,045 | $7.26 | $33.94 | $0.31 | $40.89 |
| 11 | BLUR | CASHCAT | 5-day limit | 2026-07-31 | 2026-08-05 | 5 | 291.0% | 0.24 | $975 | $4.00 | -$639.88 | $0.77 | -$636.65 |
| 12 | ACE | CASHCAT | 5-day limit | 2026-08-05 | 2026-08-10 | 5 | 286.6% | 0.15 | $793 | $201.46 | $25.70 | $0.92 | $226.24 |
| 13 | ACE | CASHCAT | intraday limit | 2026-08-10 | 2026-08-15 | 5 | 448.7% | 0.11 | $730 | $22.83 | $792.48 | $0.59 | $814.72 |
| 14 | ACE | SAGA | 5-day limit | 2026-08-15 | 2026-08-20 | 5 | 412.8% | 0.41 | $905 | $99.88 | -$260.63 | $0.45 | -$161.20 |
| 15 | ACE | SAGA | 5-day limit | 2026-08-20 | 2026-08-25 | 5 | 560.2% | 0.41 | $838 | $79.84 | $7.61 | $0.16 | $87.28 |
| 16 | ACE | SAGA | 5-day limit | 2026-08-25 | 2026-08-30 | 5 | 590.0% | 0.27 | $820 | $39.86 | -$60.63 | $0.00 | -$20.77 |
| 17 | ACE | SAGA | 5-day limit | 2026-08-30 | 2026-09-04 | 5 | 582.1% | 0.26 | $823 | $71.74 | -$37.14 | $0.03 | $34.58 |
| 18 | ACE | SAGA | 5-day limit | 2026-09-04 | 2026-09-09 | 5 | 632.3% | 0.27 | $805 | $59.73 | -$54.87 | $0.37 | $4.48 |
| 19 | ACE | PONS | 5-day limit | 2026-09-09 | 2026-09-14 | 5 | 587.5% | -0.02 | $842 | $18.86 | $156.89 | $0.69 | $175.07 |
| 20 | ACE | PUMP | 5-day limit | 2026-09-14 | 2026-09-19 | 5 | 552.7% | 0.57 | $1,857 | $53.30 | -$304.93 | $3.25 | -$254.87 |
| 21 | SKR | USELESS | intraday limit | 2026-09-19 | 2026-09-22 22:00 | 3.9 | 412.3% | 0.47 | $2,128 | $16.86 | -$248.21 | $4.10 | -$235.45 |
| 22 | ACE | SKY | under 9% APY | 2026-09-22 22:00 | 2026-09-25 | 2.1 | 372.0% | 0.44 | $2,858 | $6.39 | $121.88 | $5.33 | $122.93 |
| 23 | SKR | XMR | under 9% APY | 2026-09-25 | 2026-09-27 | 2 | 434.0% | 0.20 | $925 | $0.50 | -$29.05 | $1.24 | -$29.80 |
| 24 | SKR | MNT | under 9% APY | 2026-09-27 | 2026-09-29 | 2 | 406.9% | 0.35 | $957 | $0.73 | -$4.51 | $0.88 | -$4.65 |
| 25 | SKR | GOAT | 5-day limit | 2026-09-29 | 2026-10-04 | 5 | 419.8% | 0.20 | $2,711 | $15.11 | -$209.37 | $3.17 | -$197.43 |
| 26 | ACE | GOAT | under 9% APY | 2026-10-04 | 2026-10-08 | 4 | 196.7% | 0.15 | $3,236 | $9.49 | $208.58 | $3.57 | $214.49 |
| 27 | SAND | GOAT | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 131.5% | 0.12 | $1,850 | $21.97 | -$257.91 | $0.83 | -$236.77 |
| 28 | SAND | GOAT | intraday limit | 2026-10-13 | 2026-10-15 13:00 | 2.5 | 143.8% | 0.19 | $1,811 | $2.00 | -$146.80 | $1.77 | -$146.57 |
| 29 | MINA | APEX | 5-day limit | 2026-10-15 13:00 | 2026-10-20 | 4.5 | 118.8% | 0.31 | $1,008 | $5.37 | -$88.53 | $1.83 | -$84.99 |
| 30 | BLUR | GOAT | 5-day limit | 2026-10-20 | 2026-10-25 | 5 | 175.6% | 0.51 | $1,608 | $12.16 | -$218.90 | $1.45 | -$208.19 |
| 31 | BLUR | GOAT | under 9% APY | 2026-10-25 | 2026-10-27 | 2 | 174.1% | 0.51 | $1,720 | $1.26 | -$67.83 | $1.71 | -$68.28 |
| 32 | SAND | APE | under 9% APY | 2026-10-27 | 2026-10-28 | 1 | 165.2% | 0.58 | $1,028 | $0.13 | -$17.89 | $1.85 | -$19.61 |
| 33 | BLUR | GOAT | 5-day limit | 2026-10-28 | 2026-11-02 | 5 | 170.0% | 0.51 | $1,714 | $234.97 | $148.37 | $2.34 | $380.99 |
| 34 | BLUR | PNUT | under 9% APY | 2026-11-02 | 2026-11-07 | 5 | 300.6% | 0.70 | $1,767 | $13.39 | $43.02 | $1.54 | $54.87 |
| 35 | BLUR | GOAT | 5-day limit | 2026-11-07 | 2026-11-12 | 5 | 319.6% | 0.58 | $1,587 | $8.81 | -$36.24 | $0.71 | -$28.14 |
| 36 | BLUR | GOAT | under 9% APY | 2026-11-12 | 2026-11-13 | 1 | 316.1% | 0.55 | $2,217 | $0.10 | $65.84 | $1.68 | $64.26 |
| 37 | BLUR | SAGA | under 9% APY | 2026-11-13 | 2026-11-14 | 1 | 276.5% | 0.54 | $2,307 | $0.09 | $65.11 | $3.08 | $62.12 |
| 38 | INIT | XTEN | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 287.2% | 0.59 | $1,141 | $77.47 | -$23.45 | $1.52 | $52.51 |
| 39 | INIT | SAGA | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 423.4% | 0.13 | $1,279 | $166.87 | -$164.60 | $0.67 | $1.60 |
| 40 | INIT | SAGA | intraday limit | 2026-11-24 | 2026-11-27 14:00 | 3.6 | 592.7% | 0.15 | $1,305 | $78.90 | $296.96 | $1.58 | $374.27 |
| 41 | MOVE | GOAT | intraday limit | 2026-11-27 14:00 | 2026-11-28 16:00 | 1.1 | 153.3% | 0.89 | $5,388 | $41.08 | -$294.42 | $9.47 | -$262.81 |
| 42 | INIT | SAGA | under 9% APY | 2026-11-28 16:00 | 2026-11-30 | 1.3 | 653.0% | 0.30 | $1,072 | $1.03 | $19.10 | $1.45 | $18.68 |
| 43 | INIT | GOAT | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 557.4% | 0.34 | $1,089 | $3.20 | $354.78 | $1.14 | $356.83 |
| 44 | INIT | CASHCAT | under 9% APY | 2026-12-04 | 2026-12-06 | 2 | 548.3% | 0.05 | $975 | $1.32 | $27.30 | $0.83 | $27.79 |
| 45 | INIT | SAGA | 5-day limit | 2026-12-06 | 2026-12-11 | 5 | 652.2% | 0.24 | $1,137 | $40.54 | $235.03 | $0.65 | $274.92 |
| 46 | INIT | SAGA | intraday limit | 2026-12-11 | 2026-12-13 23:00 | 3.0 | 559.2% | 0.30 | $1,427 | $18.33 | $130.35 | $1.52 | $147.16 |
| 47 | BIGTIME | VVV | 5-day limit | 2026-12-13 23:00 | 2026-12-18 | 4.0 | 417.3% | 0.47 | $2,037 | $40.40 | -$124.07 | $3.82 | -$87.49 |
| 48 | MEME | SAGA | end of test | 2026-12-18 | 2026-12-21 | 3 | 656.4% | 0.22 | $1,207 | $16.81 | -$13.99 | $2.17 | $0.65 |

### Hedged rule, 0.5x, 180 days

46 trades, 28 profitable. Final value $16,321.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | BABY | HEMI | under 9% APY | 2026-06-24 | 2026-06-26 | 2 | 165.6% | -0.08 | $2,500 | $2.50 | $236.72 | $3.39 | $235.84 |
| 2 | LAYER | HEMI | 5-day limit | 2026-06-26 | 2026-07-01 | 5 | 151.8% | 0.26 | $2,559 | $26.84 | $160.21 | $1.27 | $185.78 |
| 3 | LAYER | HEMI | under 9% APY | 2026-07-01 | 2026-07-02 | 1 | 167.2% | 0.30 | $2,605 | $0.56 | -$515.11 | $1.72 | -$516.28 |
| 4 | TNSR | HEMI | 5-day limit | 2026-07-02 | 2026-07-07 | 5 | 166.8% | 0.23 | $2,477 | $9.74 | $237.27 | $1.14 | $245.87 |
| 5 | TNSR | HEMI | under 9% APY | 2026-07-07 | 2026-07-09 | 2 | 171.0% | 0.17 | $2,538 | $0.90 | $101.46 | $1.15 | $101.21 |
| 6 | BLUR | HEMI | under 9% APY | 2026-07-09 | 2026-07-11 | 2 | 176.0% | 0.33 | $2,563 | $2.82 | -$53.64 | $2.55 | -$53.37 |
| 7 | BLUR | ZRO | 5-day limit | 2026-07-11 | 2026-07-16 | 5 | 139.4% | 0.40 | $2,550 | $13.58 | -$43.60 | $3.16 | -$33.19 |
| 8 | TNSR | CASHCAT | 5-day limit | 2026-07-16 | 2026-07-21 | 5 | 446.5% | 0.30 | $2,542 | $39.64 | $621.56 | $3.40 | $657.80 |
| 9 | BLUR | CASHCAT | 5-day limit | 2026-07-21 | 2026-07-26 | 5 | 371.9% | -0.06 | $2,706 | $37.18 | $629.21 | $1.60 | $664.78 |
| 10 | BLUR | CASHCAT | 5-day limit | 2026-07-26 | 2026-07-31 | 5 | 327.4% | -0.11 | $2,872 | $19.97 | $93.29 | $0.58 | $112.68 |
| 11 | BLUR | CASHCAT | 5-day limit | 2026-07-31 | 2026-08-05 | 5 | 291.0% | 0.24 | $2,900 | $11.89 | -$1,902.57 | $2.43 | -$1,893.11 |
| 12 | ACE | CASHCAT | 5-day limit | 2026-08-05 | 2026-08-10 | 5 | 286.6% | 0.15 | $2,428 | $616.92 | $78.69 | $2.47 | $693.13 |
| 13 | ACE | CASHCAT | 5-day limit | 2026-08-10 | 2026-08-15 | 5 | 448.7% | 0.11 | $2,601 | $81.36 | $2,824.11 | $2.05 | $2,903.41 |
| 14 | ACE | SAGA | 5-day limit | 2026-08-15 | 2026-08-20 | 5 | 412.8% | 0.41 | $3,327 | $367.07 | -$957.83 | $1.62 | -$592.37 |
| 15 | ACE | SAGA | 5-day limit | 2026-08-20 | 2026-08-25 | 5 | 560.2% | 0.41 | $3,178 | $302.63 | $28.83 | $0.52 | $330.95 |
| 16 | ACE | SAGA | 5-day limit | 2026-08-25 | 2026-08-30 | 5 | 590.0% | 0.27 | $3,261 | $158.60 | -$241.24 | $0.03 | -$82.66 |
| 17 | ACE | SAGA | 5-day limit | 2026-08-30 | 2026-09-04 | 5 | 582.1% | 0.26 | $3,240 | $282.61 | -$146.28 | $0.08 | $136.25 |
| 18 | ACE | SAGA | 5-day limit | 2026-09-04 | 2026-09-09 | 5 | 632.3% | 0.27 | $3,274 | $242.83 | -$223.09 | $1.60 | $18.15 |
| 19 | ACE | PONS | 5-day limit | 2026-09-09 | 2026-09-14 | 5 | 587.5% | -0.02 | $3,279 | $73.44 | $610.81 | $2.62 | $681.64 |
| 20 | ACE | PUMP | 5-day limit | 2026-09-14 | 2026-09-19 | 5 | 552.7% | 0.57 | $3,449 | $98.99 | -$566.31 | $5.35 | -$472.66 |
| 21 | SKR | USELESS | 5-day limit | 2026-09-19 | 2026-09-24 | 5 | 412.3% | 0.47 | $3,332 | $30.81 | $126.76 | $3.05 | $154.52 |
| 22 | SKR | USELESS | under 9% APY | 2026-09-24 | 2026-09-25 | 1 | 430.3% | 0.53 | $3,370 | -$0.01 | $165.34 | $1.45 | $163.87 |
| 23 | SKR | XMR | under 9% APY | 2026-09-25 | 2026-09-27 | 2 | 434.0% | 0.20 | $3,411 | $1.85 | -$107.17 | $3.06 | -$108.38 |
| 24 | SKR | MNT | under 9% APY | 2026-09-27 | 2026-09-29 | 2 | 406.9% | 0.35 | $3,384 | $2.59 | -$15.95 | $3.03 | -$16.39 |
| 25 | SKR | GOAT | 5-day limit | 2026-09-29 | 2026-10-04 | 5 | 419.8% | 0.20 | $3,380 | $18.84 | -$261.04 | $3.06 | -$245.26 |
| 26 | ACE | GOAT | under 9% APY | 2026-10-04 | 2026-10-08 | 4 | 196.7% | 0.15 | $3,318 | $9.73 | $213.92 | $2.94 | $220.71 |
| 27 | SAND | GOAT | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 131.5% | 0.12 | $3,374 | $40.07 | -$470.39 | $1.68 | -$432.01 |
| 28 | SAND | GOAT | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 143.8% | 0.19 | $3,265 | $3.66 | -$237.57 | $1.81 | -$235.72 |
| 29 | BLUR | GOAT | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 147.4% | 0.56 | $3,207 | $98.90 | -$250.81 | $1.44 | -$153.35 |
| 30 | BLUR | GOAT | 5-day limit | 2026-10-21 | 2026-10-26 | 5 | 175.3% | 0.47 | $3,168 | $18.10 | -$421.86 | $0.22 | -$403.99 |
| 31 | BLUR | GOAT | under 9% APY | 2026-10-26 | 2026-10-27 | 1 | 173.3% | 0.51 | $3,067 | $0.39 | -$40.88 | $3.01 | -$43.50 |
| 32 | SAND | APE | under 9% APY | 2026-10-27 | 2026-10-28 | 1 | 165.2% | 0.58 | $3,057 | $0.38 | -$53.22 | $5.49 | -$58.33 |
| 33 | BLUR | GOAT | 5-day limit | 2026-10-28 | 2026-11-02 | 5 | 170.0% | 0.51 | $3,042 | $417.03 | $263.33 | $4.13 | $676.23 |
| 34 | BLUR | PNUT | under 9% APY | 2026-11-02 | 2026-11-07 | 5 | 300.6% | 0.70 | $3,211 | $24.34 | $78.19 | $2.76 | $99.78 |
| 35 | BLUR | GOAT | 5-day limit | 2026-11-07 | 2026-11-12 | 5 | 319.6% | 0.58 | $3,236 | $17.95 | -$73.87 | $1.56 | -$57.48 |
| 36 | BLUR | GOAT | under 9% APY | 2026-11-12 | 2026-11-13 | 1 | 316.1% | 0.55 | $3,221 | $0.14 | $95.68 | $1.69 | $94.14 |
| 37 | BLUR | SAGA | under 9% APY | 2026-11-13 | 2026-11-14 | 1 | 276.5% | 0.54 | $3,245 | $0.13 | $91.56 | $4.29 | $87.40 |
| 38 | INIT | XTEN | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 287.2% | 0.59 | $3,267 | $221.91 | -$67.16 | $4.34 | $150.41 |
| 39 | INIT | SAGA | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 423.4% | 0.13 | $3,304 | $431.30 | -$425.42 | $1.61 | $4.27 |
| 40 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $3,305 | $207.86 | $272.99 | $0.43 | $480.42 |
| 41 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $3,425 | $0.71 | $102.90 | $1.62 | $102.00 |
| 42 | INIT | GOAT | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 557.4% | 0.34 | $3,451 | $10.13 | $1,124.05 | $3.33 | $1,130.85 |
| 43 | INIT | CASHCAT | under 9% APY | 2026-12-04 | 2026-12-06 | 2 | 548.3% | 0.05 | $3,734 | $5.05 | $104.60 | $3.18 | $106.47 |
| 44 | INIT | SAGA | 5-day limit | 2026-12-06 | 2026-12-11 | 5 | 652.2% | 0.24 | $3,760 | $134.10 | $777.49 | $2.36 | $909.23 |
| 45 | INIT | SAGA | 5-day limit | 2026-12-11 | 2026-12-16 | 5 | 559.2% | 0.30 | $3,988 | $56.68 | $507.96 | $1.98 | $562.66 |
| 46 | MEME | SAGA | 5-day limit | 2026-12-16 | 2026-12-21 | 5 | 638.3% | 0.22 | $4,129 | $212.17 | -$397.74 | $5.70 | -$191.27 |

### Hedged rule, 1x, 180 days

46 trades, 28 profitable. Final value $23,430.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | BABY | HEMI | under 9% APY | 2026-06-24 | 2026-06-26 | 2 | 165.6% | -0.08 | $5,000 | $5.01 | $473.45 | $6.77 | $471.68 |
| 2 | LAYER | HEMI | 5-day limit | 2026-06-26 | 2026-07-01 | 5 | 151.8% | 0.26 | $5,237 | $54.93 | $327.85 | $2.65 | $380.12 |
| 3 | LAYER | HEMI | under 9% APY | 2026-07-01 | 2026-07-02 | 1 | 167.2% | 0.30 | $5,426 | $1.16 | -$1,072.75 | $3.79 | -$1,075.37 |
| 4 | TNSR | HEMI | 5-day limit | 2026-07-02 | 2026-07-07 | 5 | 166.8% | 0.23 | $4,890 | $19.24 | $468.44 | $2.20 | $485.48 |
| 5 | TNSR | HEMI | under 9% APY | 2026-07-07 | 2026-07-09 | 2 | 171.0% | 0.17 | $5,131 | $1.81 | $205.14 | $2.37 | $204.58 |
| 6 | BLUR | HEMI | under 9% APY | 2026-07-09 | 2026-07-11 | 2 | 176.0% | 0.33 | $5,234 | $5.76 | -$109.53 | $5.24 | -$109.01 |
| 7 | BLUR | ZRO | 5-day limit | 2026-07-11 | 2026-07-16 | 5 | 139.4% | 0.40 | $5,180 | $27.58 | -$88.56 | $6.43 | -$67.41 |
| 8 | TNSR | CASHCAT | 5-day limit | 2026-07-16 | 2026-07-21 | 5 | 446.5% | 0.30 | $5,147 | $80.27 | $1,258.55 | $6.89 | $1,331.93 |
| 9 | BLUR | CASHCAT | 5-day limit | 2026-07-21 | 2026-07-26 | 5 | 371.9% | -0.06 | $5,812 | $79.84 | $1,351.35 | $3.54 | $1,427.65 |
| 10 | BLUR | CASHCAT | 5-day limit | 2026-07-26 | 2026-07-31 | 5 | 327.4% | -0.11 | $6,525 | $45.36 | $211.94 | $1.57 | $255.73 |
| 11 | BLUR | CASHCAT | 5-day limit | 2026-07-31 | 2026-08-05 | 5 | 291.0% | 0.24 | $6,653 | $27.27 | -$4,364.13 | $6.11 | -$4,342.97 |
| 12 | ACE | CASHCAT | 5-day limit | 2026-08-05 | 2026-08-10 | 5 | 286.6% | 0.15 | $4,484 | $1,139.53 | $145.34 | $4.28 | $1,280.59 |
| 13 | ACE | CASHCAT | 5-day limit | 2026-08-10 | 2026-08-15 | 5 | 448.7% | 0.11 | $5,123 | $160.26 | $5,562.82 | $3.40 | $5,719.68 |
| 14 | ACE | SAGA | 5-day limit | 2026-08-15 | 2026-08-20 | 5 | 412.8% | 0.41 | $7,983 | $880.87 | -$2,298.52 | $4.04 | -$1,421.69 |
| 15 | ACE | SAGA | 5-day limit | 2026-08-20 | 2026-08-25 | 5 | 560.2% | 0.41 | $7,271 | $692.36 | $65.96 | $0.89 | $757.43 |
| 16 | ACE | SAGA | 5-day limit | 2026-08-25 | 2026-08-30 | 5 | 590.0% | 0.27 | $7,649 | $372.05 | -$565.90 | $0.09 | -$193.94 |
| 17 | ACE | SAGA | 5-day limit | 2026-08-30 | 2026-09-04 | 5 | 582.1% | 0.26 | $7,552 | $658.72 | -$340.96 | $0.17 | $317.59 |
| 18 | ACE | SAGA | 5-day limit | 2026-09-04 | 2026-09-09 | 5 | 632.3% | 0.27 | $7,711 | $571.90 | -$525.40 | $3.83 | $42.67 |
| 19 | ACE | PONS | 5-day limit | 2026-09-09 | 2026-09-14 | 5 | 587.5% | -0.02 | $7,734 | $173.22 | $1,440.67 | $6.17 | $1,607.72 |
| 20 | ACE | PUMP | 5-day limit | 2026-09-14 | 2026-09-19 | 5 | 552.7% | 0.57 | $8,537 | $245.02 | -$1,401.65 | $13.39 | -$1,170.02 |
| 21 | SKR | USELESS | 5-day limit | 2026-09-19 | 2026-09-24 | 5 | 412.3% | 0.47 | $7,956 | $73.57 | $302.68 | $7.25 | $369.00 |
| 22 | SKR | USELESS | under 9% APY | 2026-09-24 | 2026-09-25 | 1 | 430.3% | 0.53 | $8,136 | -$0.02 | $399.20 | $3.55 | $395.63 |
| 23 | SKR | XMR | under 9% APY | 2026-09-25 | 2026-09-27 | 2 | 434.0% | 0.20 | $8,335 | $4.52 | -$261.88 | $7.52 | -$264.89 |
| 24 | SKR | MNT | under 9% APY | 2026-09-27 | 2026-09-29 | 2 | 406.9% | 0.35 | $8,203 | $6.29 | -$38.67 | $7.33 | -$39.71 |
| 25 | SKR | GOAT | 5-day limit | 2026-09-29 | 2026-10-04 | 5 | 419.8% | 0.20 | $8,183 | $45.61 | -$632.03 | $7.47 | -$593.90 |
| 26 | ACE | GOAT | under 9% APY | 2026-10-04 | 2026-10-08 | 4 | 196.7% | 0.15 | $7,886 | $23.12 | $508.38 | $6.99 | $524.51 |
| 27 | SAND | GOAT | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 131.5% | 0.12 | $8,148 | $96.78 | -$1,136.14 | $4.12 | -$1,043.48 |
| 28 | SAND | GOAT | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 143.8% | 0.19 | $7,625 | $8.56 | -$554.76 | $4.09 | -$550.29 |
| 29 | BLUR | GOAT | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 147.4% | 0.56 | $7,351 | $226.74 | -$574.99 | $3.31 | -$351.56 |
| 30 | BLUR | GOAT | 5-day limit | 2026-10-21 | 2026-10-26 | 5 | 175.3% | 0.47 | $7,174 | $40.98 | -$955.31 | $0.43 | -$914.76 |
| 31 | BLUR | GOAT | under 9% APY | 2026-10-26 | 2026-10-27 | 1 | 173.3% | 0.51 | $6,716 | $0.85 | -$89.53 | $6.40 | -$95.08 |
| 32 | SAND | APE | under 9% APY | 2026-10-27 | 2026-10-28 | 1 | 165.2% | 0.58 | $6,672 | $0.82 | -$116.16 | $11.99 | -$127.32 |
| 33 | BLUR | GOAT | 5-day limit | 2026-10-28 | 2026-11-02 | 5 | 170.0% | 0.51 | $6,608 | $905.87 | $572.00 | $8.89 | $1,468.97 |
| 34 | BLUR | PNUT | under 9% APY | 2026-11-02 | 2026-11-07 | 5 | 300.6% | 0.70 | $7,341 | $55.66 | $178.77 | $6.40 | $228.02 |
| 35 | BLUR | GOAT | 5-day limit | 2026-11-07 | 2026-11-12 | 5 | 319.6% | 0.58 | $7,455 | $41.36 | -$170.19 | $3.63 | -$132.46 |
| 36 | BLUR | GOAT | under 9% APY | 2026-11-12 | 2026-11-13 | 1 | 316.1% | 0.55 | $7,388 | $0.32 | $219.45 | $3.83 | $215.94 |
| 37 | BLUR | SAGA | under 9% APY | 2026-11-13 | 2026-11-14 | 1 | 276.5% | 0.54 | $7,497 | $0.30 | $211.54 | $9.94 | $201.91 |
| 38 | INIT | XTEN | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 287.2% | 0.59 | $7,600 | $516.18 | -$156.21 | $10.09 | $349.87 |
| 39 | INIT | SAGA | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 423.4% | 0.13 | $7,773 | $1,014.53 | -$1,000.72 | $3.81 | $10.00 |
| 40 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $7,776 | $489.04 | $642.29 | $0.89 | $1,130.44 |
| 41 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $8,342 | $1.74 | $250.60 | $4.04 | $248.31 |
| 42 | INIT | GOAT | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 557.4% | 0.34 | $8,468 | $24.85 | $2,757.93 | $7.85 | $2,774.93 |
| 43 | INIT | CASHCAT | under 9% APY | 2026-12-04 | 2026-12-06 | 2 | 548.3% | 0.05 | $9,855 | $13.34 | $276.07 | $8.39 | $281.02 |
| 44 | INIT | SAGA | 5-day limit | 2026-12-06 | 2026-12-11 | 5 | 652.2% | 0.24 | $9,996 | $356.46 | $2,066.64 | $5.81 | $2,417.29 |
| 45 | INIT | SAGA | 5-day limit | 2026-12-11 | 2026-12-16 | 5 | 559.2% | 0.30 | $11,203 | $159.25 | $1,427.08 | $5.59 | $1,580.74 |
| 46 | MEME | SAGA | 5-day limit | 2026-12-16 | 2026-12-21 | 5 | 638.3% | 0.22 | $11,996 | $616.46 | -$1,155.63 | $16.72 | -$555.89 |

### Hedged rule, 2x, 180 days

11 trades, 7 profitable. Final value $0.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | BABY | HEMI | under 9% APY | 2026-06-24 | 2026-06-26 | 2 | 165.6% | -0.08 | $10,000 | $10.02 | $946.90 | $13.54 | $943.37 |
| 2 | LAYER | HEMI | 5-day limit | 2026-06-26 | 2026-07-01 | 5 | 151.8% | 0.26 | $10,948 | $114.83 | $685.36 | $5.74 | $794.46 |
| 3 | LAYER | HEMI | under 9% APY | 2026-07-01 | 2026-07-02 | 1 | 167.2% | 0.30 | $11,738 | $2.52 | -$2,320.67 | $9.04 | -$2,327.19 |
| 4 | TNSR | HEMI | 5-day limit | 2026-07-02 | 2026-07-07 | 5 | 166.8% | 0.23 | $9,418 | $37.05 | $902.26 | $4.24 | $935.08 |
| 5 | TNSR | HEMI | under 9% APY | 2026-07-07 | 2026-07-09 | 2 | 171.0% | 0.17 | $10,346 | $3.65 | $413.63 | $5.18 | $412.10 |
| 6 | BLUR | HEMI | under 9% APY | 2026-07-09 | 2026-07-11 | 2 | 176.0% | 0.33 | $10,762 | $11.84 | -$225.20 | $10.90 | -$224.27 |
| 7 | BLUR | ZRO | 5-day limit | 2026-07-11 | 2026-07-16 | 5 | 139.4% | 0.40 | $10,539 | $56.10 | -$180.19 | $13.07 | -$137.16 |
| 8 | TNSR | CASHCAT | 5-day limit | 2026-07-16 | 2026-07-21 | 5 | 446.5% | 0.30 | $10,405 | $162.27 | $2,544.14 | $13.93 | $2,692.48 |
| 9 | BLUR | CASHCAT | 5-day limit | 2026-07-21 | 2026-07-26 | 5 | 371.9% | -0.06 | $13,093 | $179.87 | $3,044.29 | $8.36 | $3,215.79 |
| 10 | BLUR | CASHCAT | 5-day limit | 2026-07-26 | 2026-07-31 | 5 | 327.4% | -0.11 | $16,305 | $113.34 | $529.62 | $4.99 | $637.97 |
| 11 | BLUR | CASHCAT | liquidated | 2026-07-31 | 2026-08-05 | 5 | 291.0% | 0.24 | $16,943 | $69.46 | -$17,010.68 | $1.40 | -$16,942.63 |

### Hedged rule, 3x, 180 days

10 trades, 6 profitable. Final value $0.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | BABY | HEMI | under 9% APY | 2026-06-24 | 2026-06-26 | 2 | 165.6% | -0.08 | $15,000 | $15.02 | $1,420.34 | $20.31 | $1,415.05 |
| 2 | LAYER | HEMI | 5-day limit | 2026-06-26 | 2026-07-01 | 5 | 151.8% | 0.26 | $17,133 | $179.70 | $1,072.55 | $9.24 | $1,243.01 |
| 3 | LAYER | HEMI | under 9% APY | 2026-07-01 | 2026-07-02 | 1 | 167.2% | 0.30 | $18,987 | $4.07 | -$3,753.92 | $15.94 | -$3,765.79 |
| 4 | TNSR | HEMI | 5-day limit | 2026-07-02 | 2026-07-07 | 5 | 166.8% | 0.23 | $13,358 | $52.56 | $1,279.70 | $6.01 | $1,326.24 |
| 5 | TNSR | HEMI | under 9% APY | 2026-07-07 | 2026-07-09 | 2 | 171.0% | 0.17 | $15,328 | $5.41 | $612.81 | $8.21 | $610.01 |
| 6 | BLUR | HEMI | under 9% APY | 2026-07-09 | 2026-07-11 | 2 | 176.0% | 0.33 | $16,252 | $17.87 | -$340.09 | $16.65 | -$338.87 |
| 7 | BLUR | ZRO | 5-day limit | 2026-07-11 | 2026-07-16 | 5 | 139.4% | 0.40 | $15,747 | $83.83 | -$269.23 | $19.53 | -$204.93 |
| 8 | TNSR | CASHCAT | 5-day limit | 2026-07-16 | 2026-07-21 | 5 | 446.5% | 0.30 | $15,446 | $240.88 | $3,776.77 | $20.68 | $3,996.97 |
| 9 | BLUR | CASHCAT | 5-day limit | 2026-07-21 | 2026-07-26 | 5 | 371.9% | -0.06 | $21,433 | $294.43 | $4,983.22 | $14.21 | $5,263.43 |
| 10 | BLUR | CASHCAT | liquidated | 2026-07-26 | 2026-07-30 | 4 | 327.4% | -0.11 | $29,318 | $168.13 | -$19,702.73 | $10.54 | -$19,545.13 |

### Hedged rule, 1x with limits, 90 days

28 trades, 15 profitable. Final value $10,275.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | SKR | USELESS | intraday limit | 2026-09-22 | 2026-09-22 21:00 | 0.9 | 425.9% | 0.59 | $2,085 | $4.82 | -$452.55 | $3.96 | -$451.70 |
| 2 | SKR | USELESS | under 9% APY | 2026-09-23 | 2026-09-25 | 2 | 430.3% | 0.51 | $1,721 | $1.41 | $275.05 | $2.55 | $273.91 |
| 3 | SKR | XMR | under 9% APY | 2026-09-25 | 2026-09-27 | 2 | 434.0% | 0.20 | $857 | $0.46 | -$26.93 | $0.77 | -$27.24 |
| 4 | SKR | MNT | under 9% APY | 2026-09-27 | 2026-09-29 | 2 | 406.9% | 0.35 | $887 | $0.68 | -$4.18 | $0.81 | -$4.31 |
| 5 | SKR | GOAT | 5-day limit | 2026-09-29 | 2026-10-04 | 5 | 419.8% | 0.20 | $2,513 | $14.01 | -$194.13 | $2.94 | -$183.06 |
| 6 | ACE | GOAT | under 9% APY | 2026-10-04 | 2026-10-08 | 4 | 196.7% | 0.15 | $3,000 | $8.80 | $193.40 | $3.31 | $198.89 |
| 7 | SAND | GOAT | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 131.5% | 0.12 | $1,715 | $20.37 | -$239.14 | $0.77 | -$219.54 |
| 8 | SAND | GOAT | intraday limit | 2026-10-13 | 2026-10-15 13:00 | 2.5 | 143.8% | 0.19 | $1,679 | $1.85 | -$136.12 | $1.64 | -$135.90 |
| 9 | MINA | APEX | 5-day limit | 2026-10-15 13:00 | 2026-10-20 | 4.5 | 118.8% | 0.31 | $1,869 | $9.97 | -$164.19 | $3.40 | -$157.61 |
| 10 | BLUR | GOAT | 5-day limit | 2026-10-20 | 2026-10-25 | 5 | 175.6% | 0.51 | $2,957 | $22.36 | -$402.57 | $3.68 | -$383.90 |
| 11 | BLUR | GOAT | under 9% APY | 2026-10-25 | 2026-10-27 | 2 | 174.1% | 0.51 | $1,548 | $1.13 | -$61.05 | $1.33 | -$61.25 |
| 12 | SAND | APE | under 9% APY | 2026-10-27 | 2026-10-28 | 1 | 165.2% | 0.58 | $925 | $0.11 | -$16.10 | $1.66 | -$17.65 |
| 13 | BLUR | GOAT | 5-day limit | 2026-10-28 | 2026-11-02 | 5 | 170.0% | 0.51 | $1,543 | $211.48 | $133.53 | $2.08 | $342.93 |
| 14 | BLUR | PNUT | under 9% APY | 2026-11-02 | 2026-11-07 | 5 | 300.6% | 0.70 | $3,180 | $24.11 | $77.43 | $3.46 | $98.09 |
| 15 | BLUR | GOAT | 5-day limit | 2026-11-07 | 2026-11-12 | 5 | 319.6% | 0.58 | $2,873 | $15.94 | -$65.58 | $1.29 | -$50.93 |
| 16 | BLUR | GOAT | under 9% APY | 2026-11-12 | 2026-11-13 | 1 | 316.1% | 0.55 | $4,000 | $0.17 | $118.82 | $3.02 | $115.97 |
| 17 | BLUR | SAGA | under 9% APY | 2026-11-13 | 2026-11-14 | 1 | 276.5% | 0.54 | $4,190 | $0.17 | $118.24 | $5.61 | $112.79 |
| 18 | INIT | XTEN | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 287.2% | 0.59 | $1,042 | $70.78 | -$21.42 | $1.38 | $47.97 |
| 19 | INIT | SAGA | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 423.4% | 0.13 | $1,168 | $152.42 | -$150.34 | $0.61 | $1.46 |
| 20 | INIT | SAGA | intraday limit | 2026-11-24 | 2026-11-27 14:00 | 3.6 | 592.7% | 0.15 | $1,192 | $72.06 | $271.24 | $1.45 | $341.85 |
| 21 | MOVE | GOAT | intraday limit | 2026-11-27 14:00 | 2026-11-28 16:00 | 1.1 | 153.3% | 0.89 | $4,921 | $37.52 | -$268.92 | $8.65 | -$240.05 |
| 22 | INIT | SAGA | under 9% APY | 2026-11-28 16:00 | 2026-11-30 | 1.3 | 653.0% | 0.30 | $979 | $0.94 | $17.45 | $1.32 | $17.06 |
| 23 | INIT | GOAT | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 557.4% | 0.34 | $995 | $2.92 | $324.05 | $1.04 | $325.92 |
| 24 | INIT | CASHCAT | under 9% APY | 2026-12-04 | 2026-12-06 | 2 | 548.3% | 0.05 | $890 | $1.21 | $24.94 | $0.76 | $25.38 |
| 25 | INIT | SAGA | 5-day limit | 2026-12-06 | 2026-12-11 | 5 | 652.2% | 0.24 | $1,038 | $37.03 | $214.67 | $0.60 | $251.10 |
| 26 | INIT | SAGA | intraday limit | 2026-12-11 | 2026-12-13 23:00 | 3.0 | 559.2% | 0.30 | $1,304 | $16.74 | $119.06 | $1.39 | $134.41 |
| 27 | BIGTIME | VVV | 5-day limit | 2026-12-13 23:00 | 2026-12-18 | 4.0 | 417.3% | 0.47 | $1,860 | $36.90 | -$113.32 | $3.49 | -$79.91 |
| 28 | MEME | SAGA | end of test | 2026-12-18 | 2026-12-21 | 3 | 656.4% | 0.22 | $1,102 | $15.35 | -$12.78 | $1.98 | $0.59 |

### Hedged rule, 0.5x, 90 days

25 trades, 13 profitable. Final value $11,868.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | SKR | USELESS | under 9% APY | 2026-09-22 | 2026-09-25 | 3 | 425.9% | 0.59 | $2,500 | $9.78 | -$86.57 | $3.38 | -$80.18 |
| 2 | SKR | XMR | under 9% APY | 2026-09-25 | 2026-09-27 | 2 | 434.0% | 0.20 | $2,480 | $1.34 | -$77.93 | $2.24 | -$78.82 |
| 3 | SKR | MNT | under 9% APY | 2026-09-27 | 2026-09-29 | 2 | 406.9% | 0.35 | $2,461 | $1.89 | -$11.60 | $2.21 | -$11.92 |
| 4 | SKR | GOAT | 5-day limit | 2026-09-29 | 2026-10-04 | 5 | 419.8% | 0.20 | $2,458 | $13.70 | -$189.81 | $2.23 | -$178.34 |
| 5 | ACE | GOAT | under 9% APY | 2026-10-04 | 2026-10-08 | 4 | 196.7% | 0.15 | $2,413 | $7.07 | $155.55 | $2.14 | $160.49 |
| 6 | SAND | GOAT | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 131.5% | 0.12 | $2,453 | $29.14 | -$342.04 | $1.23 | -$314.13 |
| 7 | SAND | GOAT | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 143.8% | 0.19 | $2,374 | $2.66 | -$172.75 | $1.32 | -$171.40 |
| 8 | BLUR | GOAT | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 147.4% | 0.56 | $2,332 | $71.92 | -$182.37 | $1.05 | -$111.51 |
| 9 | BLUR | GOAT | 5-day limit | 2026-10-21 | 2026-10-26 | 5 | 175.3% | 0.47 | $2,304 | $13.16 | -$306.75 | $0.16 | -$293.75 |
| 10 | BLUR | GOAT | under 9% APY | 2026-10-26 | 2026-10-27 | 1 | 173.3% | 0.51 | $2,230 | $0.28 | -$29.73 | $2.19 | -$31.63 |
| 11 | SAND | APE | under 9% APY | 2026-10-27 | 2026-10-28 | 1 | 165.2% | 0.58 | $2,223 | $0.27 | -$38.70 | $3.99 | -$42.42 |
| 12 | BLUR | GOAT | 5-day limit | 2026-10-28 | 2026-11-02 | 5 | 170.0% | 0.51 | $2,212 | $303.24 | $191.47 | $3.00 | $491.71 |
| 13 | BLUR | PNUT | under 9% APY | 2026-11-02 | 2026-11-07 | 5 | 300.6% | 0.70 | $2,335 | $17.70 | $56.85 | $2.01 | $72.55 |
| 14 | BLUR | GOAT | 5-day limit | 2026-11-07 | 2026-11-12 | 5 | 319.6% | 0.58 | $2,353 | $13.05 | -$53.71 | $1.14 | -$41.80 |
| 15 | BLUR | GOAT | under 9% APY | 2026-11-12 | 2026-11-13 | 1 | 316.1% | 0.55 | $2,342 | $0.10 | $69.58 | $1.23 | $68.45 |
| 16 | BLUR | SAGA | under 9% APY | 2026-11-13 | 2026-11-14 | 1 | 276.5% | 0.54 | $2,360 | $0.10 | $66.58 | $3.12 | $63.55 |
| 17 | INIT | XTEN | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 287.2% | 0.59 | $2,376 | $161.36 | -$48.83 | $3.16 | $109.37 |
| 18 | INIT | SAGA | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 423.4% | 0.13 | $2,403 | $313.61 | -$309.34 | $1.17 | $3.10 |
| 19 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $2,403 | $151.14 | $198.50 | $0.31 | $349.33 |
| 20 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $2,491 | $0.52 | $74.83 | $1.18 | $74.17 |
| 21 | INIT | GOAT | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 557.4% | 0.34 | $2,510 | $7.37 | $817.34 | $2.42 | $822.29 |
| 22 | INIT | CASHCAT | under 9% APY | 2026-12-04 | 2026-12-06 | 2 | 548.3% | 0.05 | $2,715 | $3.68 | $76.06 | $2.31 | $77.42 |
| 23 | INIT | SAGA | 5-day limit | 2026-12-06 | 2026-12-11 | 5 | 652.2% | 0.24 | $2,734 | $97.51 | $565.34 | $1.72 | $661.14 |
| 24 | INIT | SAGA | 5-day limit | 2026-12-11 | 2026-12-16 | 5 | 559.2% | 0.30 | $2,900 | $41.22 | $369.36 | $1.44 | $409.14 |
| 25 | MEME | SAGA | 5-day limit | 2026-12-16 | 2026-12-21 | 5 | 638.3% | 0.22 | $3,002 | $154.28 | -$289.21 | $4.14 | -$139.08 |

### Hedged rule, 1x, 90 days

25 trades, 13 profitable. Final value $13,832.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | SKR | USELESS | under 9% APY | 2026-09-22 | 2026-09-25 | 3 | 425.9% | 0.59 | $5,000 | $19.56 | -$173.14 | $6.77 | -$160.35 |
| 2 | SKR | XMR | under 9% APY | 2026-09-25 | 2026-09-27 | 2 | 434.0% | 0.20 | $4,921 | $2.67 | -$154.61 | $4.43 | -$156.37 |
| 3 | SKR | MNT | under 9% APY | 2026-09-27 | 2026-09-29 | 2 | 406.9% | 0.35 | $4,843 | $3.71 | -$22.83 | $4.33 | -$23.44 |
| 4 | SKR | GOAT | 5-day limit | 2026-09-29 | 2026-10-04 | 5 | 419.8% | 0.20 | $4,831 | $26.93 | -$373.13 | $4.41 | -$350.62 |
| 5 | ACE | GOAT | under 9% APY | 2026-10-04 | 2026-10-08 | 4 | 196.7% | 0.15 | $4,656 | $13.65 | $300.13 | $4.13 | $309.65 |
| 6 | SAND | GOAT | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 131.5% | 0.12 | $4,810 | $57.14 | -$670.74 | $2.43 | -$616.03 |
| 7 | SAND | GOAT | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 143.8% | 0.19 | $4,501 | $5.05 | -$327.51 | $2.42 | -$324.88 |
| 8 | BLUR | GOAT | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 147.4% | 0.56 | $4,340 | $133.86 | -$339.45 | $1.95 | -$207.55 |
| 9 | BLUR | GOAT | 5-day limit | 2026-10-21 | 2026-10-26 | 5 | 175.3% | 0.47 | $4,235 | $24.19 | -$563.98 | $0.26 | -$540.04 |
| 10 | BLUR | GOAT | under 9% APY | 2026-10-26 | 2026-10-27 | 1 | 173.3% | 0.51 | $3,965 | $0.50 | -$52.86 | $3.78 | -$56.13 |
| 11 | SAND | APE | under 9% APY | 2026-10-27 | 2026-10-28 | 1 | 165.2% | 0.58 | $3,939 | $0.48 | -$68.58 | $7.08 | -$75.17 |
| 12 | BLUR | GOAT | 5-day limit | 2026-10-28 | 2026-11-02 | 5 | 170.0% | 0.51 | $3,901 | $534.79 | $337.69 | $5.25 | $867.23 |
| 13 | BLUR | PNUT | under 9% APY | 2026-11-02 | 2026-11-07 | 5 | 300.6% | 0.70 | $4,334 | $32.86 | $105.54 | $3.78 | $134.62 |
| 14 | BLUR | GOAT | 5-day limit | 2026-11-07 | 2026-11-12 | 5 | 319.6% | 0.58 | $4,401 | $24.42 | -$100.48 | $2.14 | -$78.20 |
| 15 | BLUR | GOAT | under 9% APY | 2026-11-12 | 2026-11-13 | 1 | 316.1% | 0.55 | $4,361 | $0.19 | $129.55 | $2.26 | $127.48 |
| 16 | BLUR | SAGA | under 9% APY | 2026-11-13 | 2026-11-14 | 1 | 276.5% | 0.54 | $4,426 | $0.18 | $124.89 | $5.87 | $119.20 |
| 17 | INIT | XTEN | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 287.2% | 0.59 | $4,487 | $304.73 | -$92.22 | $5.96 | $206.55 |
| 18 | INIT | SAGA | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 423.4% | 0.13 | $4,589 | $598.94 | -$590.79 | $2.25 | $5.90 |
| 19 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $4,591 | $288.71 | $379.19 | $0.53 | $667.37 |
| 20 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $4,925 | $1.03 | $147.95 | $2.38 | $146.59 |
| 21 | INIT | GOAT | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 557.4% | 0.34 | $4,999 | $14.67 | $1,628.19 | $4.63 | $1,638.22 |
| 22 | INIT | CASHCAT | under 9% APY | 2026-12-04 | 2026-12-06 | 2 | 548.3% | 0.05 | $5,818 | $7.88 | $162.98 | $4.96 | $165.90 |
| 23 | INIT | SAGA | 5-day limit | 2026-12-06 | 2026-12-11 | 5 | 652.2% | 0.24 | $5,901 | $210.44 | $1,220.07 | $3.43 | $1,427.09 |
| 24 | INIT | SAGA | 5-day limit | 2026-12-11 | 2026-12-16 | 5 | 559.2% | 0.30 | $6,614 | $94.01 | $842.50 | $3.30 | $933.21 |
| 25 | MEME | SAGA | 5-day limit | 2026-12-16 | 2026-12-21 | 5 | 638.3% | 0.22 | $7,082 | $363.94 | -$682.24 | $9.87 | -$328.18 |

### Hedged rule, 2x, 90 days

25 trades, 13 profitable. Final value $17,886.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | SKR | USELESS | under 9% APY | 2026-09-22 | 2026-09-25 | 3 | 425.9% | 0.59 | $10,000 | $39.12 | -$346.29 | $13.55 | -$320.72 |
| 2 | SKR | XMR | under 9% APY | 2026-09-25 | 2026-09-27 | 2 | 434.0% | 0.20 | $9,684 | $5.25 | -$304.25 | $8.66 | -$307.67 |
| 3 | SKR | MNT | under 9% APY | 2026-09-27 | 2026-09-29 | 2 | 406.9% | 0.35 | $9,376 | $7.19 | -$44.20 | $8.31 | -$45.32 |
| 4 | SKR | GOAT | 5-day limit | 2026-09-29 | 2026-10-04 | 5 | 419.8% | 0.20 | $9,330 | $52.01 | -$720.65 | $8.67 | -$677.31 |
| 5 | ACE | GOAT | under 9% APY | 2026-10-04 | 2026-10-08 | 4 | 196.7% | 0.15 | $8,653 | $25.37 | $557.83 | $7.67 | $575.53 |
| 6 | SAND | GOAT | 5-day limit | 2026-10-08 | 2026-10-13 | 5 | 131.5% | 0.12 | $9,228 | $109.61 | -$1,286.73 | $4.93 | -$1,182.05 |
| 7 | SAND | GOAT | under 9% APY | 2026-10-13 | 2026-10-16 | 3 | 143.8% | 0.19 | $8,043 | $9.03 | -$585.16 | $4.12 | -$580.25 |
| 8 | BLUR | GOAT | 5-day limit | 2026-10-16 | 2026-10-21 | 5 | 147.4% | 0.56 | $7,466 | $230.27 | -$583.95 | $3.36 | -$357.04 |
| 9 | BLUR | GOAT | 5-day limit | 2026-10-21 | 2026-10-26 | 5 | 175.3% | 0.47 | $7,105 | $40.59 | -$946.16 | $0.48 | -$906.05 |
| 10 | BLUR | GOAT | under 9% APY | 2026-10-26 | 2026-10-27 | 1 | 173.3% | 0.51 | $6,199 | $0.78 | -$82.64 | $5.73 | -$87.59 |
| 11 | SAND | APE | under 9% APY | 2026-10-27 | 2026-10-28 | 1 | 165.2% | 0.58 | $6,117 | $0.75 | -$106.50 | $10.99 | -$116.74 |
| 12 | BLUR | GOAT | 5-day limit | 2026-10-28 | 2026-11-02 | 5 | 170.0% | 0.51 | $6,000 | $822.53 | $519.37 | $8.08 | $1,333.82 |
| 13 | BLUR | PNUT | under 9% APY | 2026-11-02 | 2026-11-07 | 5 | 300.6% | 0.70 | $7,331 | $55.58 | $178.53 | $6.69 | $227.42 |
| 14 | BLUR | GOAT | 5-day limit | 2026-11-07 | 2026-11-12 | 5 | 319.6% | 0.58 | $7,559 | $41.94 | -$172.56 | $3.73 | -$134.35 |
| 15 | BLUR | GOAT | under 9% APY | 2026-11-12 | 2026-11-13 | 1 | 316.1% | 0.55 | $7,422 | $0.32 | $220.46 | $3.79 | $216.99 |
| 16 | BLUR | SAGA | under 9% APY | 2026-11-13 | 2026-11-14 | 1 | 276.5% | 0.54 | $7,642 | $0.31 | $215.63 | $10.18 | $205.76 |
| 17 | INIT | XTEN | 5-day limit | 2026-11-14 | 2026-11-19 | 5 | 287.2% | 0.59 | $7,851 | $533.25 | -$161.38 | $10.43 | $361.44 |
| 18 | INIT | SAGA | 5-day limit | 2026-11-19 | 2026-11-24 | 5 | 423.4% | 0.13 | $8,209 | $1,071.46 | -$1,056.88 | $4.10 | $10.49 |
| 19 | INIT | SAGA | 5-day limit | 2026-11-24 | 2026-11-29 | 5 | 592.7% | 0.15 | $8,216 | $516.71 | $678.63 | $0.86 | $1,194.48 |
| 20 | INIT | SAGA | under 9% APY | 2026-11-29 | 2026-11-30 | 1 | 653.3% | 0.32 | $9,411 | $1.96 | $282.72 | $4.92 | $279.76 |
| 21 | INIT | GOAT | under 9% APY | 2026-11-30 | 2026-12-04 | 4 | 557.4% | 0.34 | $9,695 | $28.45 | $3,157.62 | $8.50 | $3,177.57 |
| 22 | INIT | CASHCAT | under 9% APY | 2026-12-04 | 2026-12-06 | 2 | 548.3% | 0.05 | $12,872 | $17.43 | $360.58 | $11.20 | $366.81 |
| 23 | INIT | SAGA | 5-day limit | 2026-12-06 | 2026-12-11 | 5 | 652.2% | 0.24 | $13,240 | $472.16 | $2,737.43 | $7.05 | $3,202.55 |
| 24 | INIT | SAGA | 5-day limit | 2026-12-11 | 2026-12-16 | 5 | 559.2% | 0.30 | $16,438 | $233.66 | $2,093.96 | $8.91 | $2,318.71 |
| 25 | MEME | SAGA | 5-day limit | 2026-12-16 | 2026-12-21 | 5 | 638.3% | 0.22 | $18,764 | $964.32 | -$1,807.73 | $26.63 | -$870.04 |

### Hedged rule, 3x, 90 days

1 trades, 0 profitable. Final value $0.

| # | Long | Short | Exit reason | Entry | Exit | Days | Signal APY | Corr. | Each leg | Funding | Price | Costs | Net |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | SKR | USELESS | liquidated | 2026-09-22 | 2026-09-23 | 1 | 425.9% | 0.59 | $15,000 | $41.43 | -$10,027.93 | $13.50 | -$10,000.00 |
