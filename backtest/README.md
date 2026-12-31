# Pair trade backtest

Replays the dashboard's "best pair trade" on Hyperliquid history with $10,000, for 180 and 90 days: as designed, with the keeper's risk limits added, and as the keeper itself would have traded. The period ends the day before the `end` date in `data/window.json`.

## Run it

    python3 fetch_data.py                                  # about 80 min, limited by Hyperliquid's rate limit; resumable
    python3 fetch_data.py hourly $(python3 run.py --need-hourly)   # repeat until --need-hourly prints nothing
    python3 test_engine.py
    python3 run.py && python3 document.py

To bring it up to date later: set `end` in `data/window.json` to today's date (UTC), then

    python3 fetch_data.py update                           # about 10 min: only the missing days
    python3 fetch_data.py hourly $(python3 run.py --need-hourly; cd ../keeper && npx tsx src/risk/replay.ts --need-hourly)

and run the simulations and `document.py` again:

    python3 run.py
    (cd ../keeper && npx tsx src/risk/replay.ts --json ../backtest/results/keeper.json)
    python3 fetch_data.py spot && python3 spot.py
    python3 document.py                                    # report.md, report.docx, report.pdf

Numbers in the report's text are filled in from the results. Dates and coin names in `findings.html` are written by hand: check them.

Needs Python 3.11+, numpy and matplotlib, Node 22, and `npm install` here, in `../keeper` and in the repo root. The PDFs are printed with headless Chromium (`npx playwright install chromium-headless-shell`, or set `CHROME`). If it lacks system libraries or fonts, see the top of `printpdf.py`.

## Spot and short perp

    python3 fetch_data.py spot && python3 test_spot.py && python3 spot.py

A separate test, in `spot.py`: buy a coin's spot on Hyperliquid and short the same coin's perp, for BTC, ETH, SOL, HYPE and ZEC. 70% of equity is invested and the rest is margin for the shorts. Taker fees (0.07% spot, 0.045% perp) plus 0.02% slippage a fill. Results go to `results/spot.json`. Except for HYPE, the spot coins are bridged versions (UBTC and so on), whose bridge risk is not modeled.

## Output

- `report.md`, `report.pdf`, `report.docx`: the report, with data to the day before `end` (`report.md` uses the charts in `report_images/`)
- `report1.html`, `report1.pdf`: X threads summarizing the report, with the charts embedded (`python3 threads.py`)
- `report.html`: the first edition, with data to 2026-12-17 and no risk limits. Not updated
- `results/keeper.json`: the keeper's replay, with daily values, trades and 30 start dates
- `results/summary.csv`: one row per scenario
- `results/daily/*.csv`: daily equity and annualized funding yield
- `results/trades/*.csv`: trade log per scenario
- `results/start_date_sensitivity.csv`: same rules started 0 to 4 days later
- `data/raw/`: candles and funding as downloaded

Scenario names are `rule_leverage_window[_variant]`. `app` is the dashboard's rule, `hedged` rewards positive correlation instead. `ladder` adds the three drawdown limits, `limits` adds volatility sizing too.

## Rules

- Decisions at 00:00 UTC using only earlier data: trailing 30 days of daily candles and hourly funding.
- Score is the app's: 0.7 x funding APY / highest APY + 0.3 x (1 - correlation) / 2.
- Entry needs pair funding above 9% APY on both the 30-day average and the last 24 hours.
- Exit after 5 days, or at the end of any day whose realised funding annualizes below 9%. Then rescan at once; if nothing qualifies, hold cash for 5 days. `waitcycle` instead stays in cash until the 5-day cycle ends.
- The 9% test uses pair APY on one leg's notional, as the app displays it, so every leverage sees the same signals.
- Leverage is both legs' notional over equity. 2x is the app's own assumption.

## Corrections to the app's inputs

Funding is annualized hourly (the app uses 3 payments a day), covers the full 30 days (the app receives only the oldest 500 rows), and returns are matched by date (the app matches by position). `ascoded` keeps the app's behaviour.

## Costs and liquidation

- 0.045% taker fee per fill. A rolled pair pays only on its change in size. `slip30bp` adds 0.30% per fill, roughly the impact of a $10,000 order in `data/orderbook_impact_2026-12-18.txt`.
- Liquidation is tested hourly, with the long at its low and the short at its high, against Hyperliquid maintenance margin (half the initial margin at maximum leverage). It takes all equity; in `liqkeep` the maintenance margin survives.

## Limits

- Cash earns nothing. Positions are not rebalanced while open.
- The app filters on current open interest. History for that is not available, so any coin trading that day is eligible.
- Only Hyperliquid's main perp exchange, as in the app. Builder-deployed markets (most equities and commodities) are not in its universe.
