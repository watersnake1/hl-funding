"""Run every scenario, write CSV/JSON to results/. Usage: python3 run.py [--need-hourly]
--need-hourly prints the coins any scenario trades that still lack hourly candles (for fetch_data.py hourly ...)."""
import csv, json, subprocess, sys
from engine import Market, Config, Limits, run, stats, variant, day, HERE, NDAYS

OUT = HERE / "results"
B = Config()
SEL = {"app": {}, "hedged": {"corr_sign": 1}}


def scenarios():
    for days in (180, 90):
        for sel, kw in SEL.items():
            for lev in (0.5, 1.0, 2.0, 3.0):
                yield f"{sel}_{lev:g}x_{days}d", variant(B, days=days, gross_leverage=lev, **kw)
        for lev in (1.0, 2.0):
            for sel, kw in SEL.items():
                b, n = variant(B, days=days, gross_leverage=lev, **kw), f"{sel}_{lev:g}x_{days}d"
                yield n + "_nocost", variant(b, fee=0.0)
                yield n + "_slip30bp", variant(b, slippage=0.003)
                yield n + "_liquid", variant(b, min_volume=1e6, min_history=30)
                yield n + "_waitcycle", variant(b, rescan_after_early_exit=False)
                yield n + "_liqkeep", variant(b, liq_keeps_margin=True)
            yield f"app_{lev:g}x_{days}d_ascoded", variant(B, days=days, gross_leverage=lev, as_coded=True)
            # About the size volatility sizing ends up with, to separate the effect of smaller positions from the stops.
        for sel, kw in SEL.items():
            yield f"{sel}_0.2x_{days}d", variant(B, days=days, gross_leverage=0.2, **kw)
        # The keeper's risk framework on the same picks. It caps leverage at 1x, so volatility sizing stops there.
        for sel, kw in SEL.items():
            for lev in (0.5, 1.0, 2.0, 3.0):
                b, n = variant(B, days=days, gross_leverage=lev, **kw), f"{sel}_{lev:g}x_{days}d"
                yield n + "_ladder", variant(b, limits=Limits(stress_sigmas=0))
                if lev <= 1:
                    yield n + "_limits", variant(b, limits=Limits())
            b, n = variant(B, days=days, gross_leverage=1.0, limits=Limits(), **kw), f"{sel}_1x_{days}d"
            yield n + "_limitsslip", variant(b, slippage=0.003)
            yield n + "_limitsliquid", variant(b, min_volume=1e6, min_history=30)


def start_shifts():
    """Same rules, starting 0-4 days later: shows how much of the result is luck of the cycle dates."""
    for days in (180, 90):
        for sel, kw in SEL.items():
            for lev in (0.5, 1.0, 2.0, 3.0):
                for k in range(5):
                    yield (sel, lev, days, k), variant(B, days=days - k, gross_leverage=lev, **kw)
            for k in range(5):
                yield (sel + "_limits", 1.0, days, k), variant(B, days=days - k, gross_leverage=1.0, limits=Limits(), **kw)


def start_sweep():
    """30 consecutive start dates with the same end: how often each version is wiped out, and the spread of results."""
    for sel, kw in SEL.items():
        for name, c in ((f"{sel}_1x", {}), (f"{sel}_1x_limits", dict(limits=Limits())), (f"{sel}_0.2x", dict(gross_leverage=0.2))):
            yield name, [variant(B, days=180 - k, **{"gross_leverage": 1.0, **kw, **c}) for k in range(30)]


def trade_rows(m, r):
    for i, t in enumerate(r["trades"], 1):
        held = t["exit_day"] - t["entry_day"]
        at = lambda k: day(t[k + "_day"]) + (f" {t[k + '_hour']:02}:00" if t[k + "_hour"] else "")
        if t["exit_hour"] or t["entry_hour"]:
            held = round(held + (t["exit_hour"] - t["entry_hour"]) / 24, 1)
        net = t["funding"] + t["price"] - t["fees"]
        yield dict(trade=i, entry=at("entry"), exit=at("exit"), days=held,
                   long=m.coins[t["long"]], short=m.coins[t["short"]],
                   signal_apy_30d=round(t["apy"], 1), signal_apy_24h=round(t["apy24"], 1),
                   correlation=round(t["corr"], 3), score=round(t["score"], 3),
                   equity_in=round(t["equity_in"], 2), leg_notional=round(t["leg_notional"], 2),
                   long_entry=t["long_entry"], long_exit=t["long_exit"],
                   short_entry=t["short_entry"], short_exit=t["short_exit"],
                   long_move_pct=round((t["long_exit"] / t["long_entry"] - 1) * 100, 2),
                   short_move_pct=round((t["short_exit"] / t["short_entry"] - 1) * 100, 2),
                   funding_usd=round(t["funding"], 2), price_usd=round(t["price"], 2),
                   fees_usd=round(t["fees"], 2), net_usd=round(net, 2),
                   worst_intraday_pct=round(t["worst"] * 100, 2), exit_reason=t["reason"])


def write(path, rows):
    rows = list(rows)
    with open(path, "w", newline="") as f:
        if rows:
            w = csv.DictWriter(f, rows[0].keys()); w.writeheader(); w.writerows(rows)
    return rows


def main():
    m = Market()
    res = {n: run(m, c) for n, c in scenarios()}
    shifts = {n: run(m, c) for n, c in start_shifts()}
    sweep = {n: [run(m, c) for c in cs] for n, cs in start_sweep()}
    need = sorted({m.coins[t[k]] for r in [*res.values(), *shifts.values(), *(x for v in sweep.values() for x in v)] for t in r["trades"] for k in ("long", "short")
                   if m.hourly(t[k]) is None})
    if "--need-hourly" in sys.argv:
        return print(*need)
    for s in ("daily", "trades"):
        (OUT / s).mkdir(parents=True, exist_ok=True)
    summary, bundle = [], {}
    for n, r in res.items():
        s, c = stats(r), r["cfg"]
        assert abs(s["pnl"] - (s["funding"] + s["price"] - s["fees"])) < 0.01, n   # books must balance
        summary.append(dict(scenario=n, **s))
        d = write(OUT / "daily" / f"{n}.csv", (dict(
            date=day(x["day"]), long=x["long"] or "", short=x["short"] or "", equity_start=round(x["equity_start"], 2),
            funding_usd=round(x["funding"], 2), price_usd=round(x["price"], 2), equity_end=round(x["equity"], 2),
            return_pct=round(x["ret"] * 100, 3), funding_apy_on_equity=round(x["funding_apy"], 2),
            pair_funding_apy=round(x["pair_apy"], 2)) for x in r["daily"]))
        t = write(OUT / "trades" / f"{n}.csv", trade_rows(m, r))
        bundle[n] = dict(stats=s, daily=d, trades=t)
    write(OUT / "summary.csv", summary)
    sh = write(OUT / "start_date_sensitivity.csv", (dict(
        rule=s, leverage=l, window=w, days_later=k, final=round(stats(r)["final"], 2),
        return_pct=round(stats(r)["ret"] * 100, 1), liquidations=stats(r)["liquidations"]) for (s, l, w, k), r in shifts.items()))
    bundle["_shifts"] = sh
    bundle["_sweep"] = {n: [{k: s[k] for k in ("final", "mdd", "liquidations")} for s in map(stats, v)] for n, v in sweep.items()}
    (OUT / "results.json").write_text(json.dumps(bundle, default=float))
    # The live keeper's own decision code, over the same data and dates.
    subprocess.run(["npx", "tsx", "src/risk/replay.ts", "--json", str(OUT / "keeper.json")], cwd=HERE.parent / "keeper", check=True)
    print(f"{len(m.coins)} coins; missing hourly: {need or 'none'}")
    for w in (180, 90):
        for s in (*SEL, "app_limits", "hedged_limits"):
            for l in (1,) if "limits" in s else (0.5, 1, 2, 3):
                print(w, s, f"{l}x final by start shift:", *(round(x["final"]) for x in sh if (x["rule"], x["leverage"], x["window"]) == (s, l, w)))
    print(f"{'scenario':26}{'final':>9}{'ret%':>8}{'fund$':>8}{'price$':>9}{'fees$':>7}{'mdd%':>7}{'fAPY':>7}{'n':>4}{'win':>4}{'liq':>4}{'in':>5}")
    for s in summary:
        print(f"{s['scenario']:26}{s['final']:9.0f}{s['ret']*100:8.1f}{s['funding']:8.0f}{s['price']:9.0f}{s['fees']:7.0f}"
              f"{s['mdd']*100:7.1f}{s['avg_funding_apy']:7.1f}{s['trades']:4}{s['wins']:4}{s['liquidations']:4}{s['days_in']:5}")


main()
