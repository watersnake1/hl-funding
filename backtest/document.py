"""Write the report as Word (report.docx), Markdown (report.md) and PDF (report.pdf), with its charts.
Prose is in findings.html; its {{expressions}} are filled in from results/, so the numbers follow the data."""
import csv, datetime as dt, html, json, re, subprocess
import matplotlib
matplotlib.use("Agg")
import matplotlib.dates as md
import matplotlib.pyplot as plt
from facts import *
from printpdf import blocks_html, print_pdf

FIG = HERE / "report_images"
FIG.mkdir(exist_ok=True)
COL = dict(zip(LEVS, ("#257de0", "#f47230", "#00b894", "#f2a600")))
SETS = (("app_1x", "Original rule", "#f47230"), ("app_1x_limits", "Original rule with limits", "#257de0"), ("keeper", "Keeper", "#1f2933"))
plt.rcParams.update({"font.size": 10, "axes.spines.top": False, "axes.spines.right": False, "axes.grid": True,
                     "axes.grid.axis": "y", "grid.color": "#dddddd", "axes.axisbelow": True})


def figure(name, draw, series_key=True, height=5.4):
    fig, axes = plt.subplots(2, 1, figsize=(7, height))
    for ax, w in zip(axes, (180, 90)):
        draw(ax, w)
        ax.set_title(f"{w} days", loc="left", fontsize=11)
        ax.xaxis.set_major_locator(md.MonthLocator())
        ax.xaxis.set_major_formatter(md.DateFormatter("%b %Y"))
    if series_key:
        h, l = axes[0].get_legend_handles_labels()
        axes[0].legend(h, l, ncols=len(l), loc="lower right", bbox_to_anchor=(1, 1), frameon=False, borderaxespad=0.1)
    fig.tight_layout()
    fig.savefig(FIG / f"{name}.png", dpi=180)
    plt.close(fig)


def equity(ax, w, runs):
    for run, label, color in runs:
        d = daily(f"{run}_{w}d" if run == "keeper" else at(run, w))
        ax.plot([dt.datetime.fromisoformat(r["date"]) for r in d], [r["equity_end"] for r in d], color=color, lw=1.6, label=label)
    ax.axhline(10000, color="#999999", lw=0.8, ls=(0, (4, 3)))
    ax.yaxis.set_major_formatter(lambda v, _: f"${v:,.0f}")


def funding(ax, w, rule):
    d = daily(at(f"{rule}_1x", w))
    ax.bar([dt.datetime.fromisoformat(r["date"]) for r in d], [r["funding_apy_on_equity"] for r in d], color=COL["0.5"], width=0.8)
    ax.yaxis.set_major_formatter(lambda v, _: f"{v:,.0f}%")


def spot_equity(ax, w):
    equity(ax, w, (("keeper", "Keeper", "#1f2933"),))
    d = spot_daily(w)
    ax.plot([x[0] for x in d], [x[1] for x in d], color="#00b894", lw=1.6, label="Spot plus short perp")


def charts():
    figure("compare", lambda ax, w: equity(ax, w, SETS))
    figure("spot", spot_equity)
    for r in RULES:
        figure(f"{r}_equity", lambda ax, w: equity(ax, w, [(f"{r}_{l}x", f"{l}x", COL[l]) for l in LEVS]))
        figure(f"{r}_apy", lambda ax, w: funding(ax, w, r), series_key=False)


# ── tables ──

VAR = {"nocost": "no fees", "slip30bp": "plus 0.30% slippage per fill", "liquid": "only coins trading over $1M/day",
       "waitcycle": "wait in cash after an early exit", "liqkeep": "milder liquidation", "ascoded": "app exactly as coded",
       "ladder": "drawdown limits only", "limits": "drawdown limits and volatility sizing",
       "limitsslip": "both limits, plus 0.30% slippage", "limitsliquid": "both limits, only coins over $1M/day"}
block = lambda t, text="", **kw: dict(t=t, text=text, **kw)
table = lambda head, rows, left=1, **kw: dict(t="table", head=head, rows=[[str(c) for c in r] for r in rows], left=left, **kw)


def headline():
    rows = [[name, *(f(w) for w in (180, 90) for f in fs)] for name, fs in (
        ("Original rule, 1x", (lambda w: final("app_1x", w), lambda w: ret("app_1x", w), lambda w: mdd("app_1x", w))),
        ("Original rule, 2x", (lambda w: final("app_2x", w), lambda w: ret("app_2x", w), lambda w: mdd("app_2x", w))),
        ("Original rule at 1x, with limits", (lambda w: final("app_1x_limits", w), lambda w: ret("app_1x_limits", w), lambda w: mdd("app_1x_limits", w))),
        ("Keeper", (kfinal, kret, kdd)))]
    return table(["", "180 days", "Return", "Max drawdown", "90 days", "Return", "Max drawdown"], rows, keep=True, size=10)


def layers():
    def orig(label, run):
        out = [label]
        for w in (180, 90):
            s = S(run, w)
            out += [pct(s["ret"] * 100), pct(-s["mdd"] * 100, 0)]
        e = exits(T(run, 180))
        return out + [e["intraday"], e["daily"], e["total"]]
    def keep(label, v=""):
        e = exits(KT(180, v), "reason")
        return [label, kret(180, v), kdd(180, v), kret(90, v), kdd(90, v), e["intraday"], e["daily"], e["total"]]
    return table(["", "180 days", "Max drawdown", "90 days", "Max drawdown", "5% stops", "8% stops", "20% stops"], [
        orig("Original rule, 1x, no limits", "app_1x"),
        orig("Drawdown limits added", "app_1x_ladder"),
        orig("Volatility sizing added", "app_1x_limits"),
        orig("Coins under $1M/day removed", "app_1x_limitsliquid"),
        keep("Keeper: its own ranking and rules"),
    ], keep=True, size=9.5)


def sweeps():
    rows = []
    for name, run in (("Original rule, 1x", "app_1x"), ("Original rule, fixed 0.2x", "app_0.2x"), ("Original rule at 1x, with limits", "app_1x_limits"), ("Keeper", "keeper")):
        s = sweep(run)
        rows.append([name, usd(s["low"]), usd(s["mid"]), usd(s["high"]), f"{s['lost']} of 30", f"{s['gone']} of 30", pct(s["mdd"], 0)])
    return table(["", "Lowest", "Median", "Highest", "Lost money", "Wiped out", "Worst drawdown"], rows, keep=True, size=10)


def framework():
    r = KCFG["risk"]
    m = lambda x: f"${x / 1e6:g}M"
    return table(["Rule", "Setting", "What happens"], [
        ["Fall from the day's high", pct(r["intradayDrawdown"] * 100, 0), "Close the pair that lost most since that high"],
        ["Fall from the day's open", pct(r["dailyDrawdown"] * 100, 0), "Close everything, and stay in cash until the next UTC day"],
        ["Fall from the all-time high", pct(r["totalDrawdown"] * 100, 0), "Close, and stay out until a person resumes"],
        ["Total drawdown so far", pct(r["deriskDrawdown"] * 100, 0), "New positions are half size"],
        ["Position size", f"{r['maxGrossLeverage']:g}x equity", f"Both legs together. Smaller for volatile pairs, so a {r['volStressSigmas']:g}-sigma day costs at most {pct(r['dailyDrawdown'] * 100, 0)}"],
        ["Open interest; 24h volume", f"{m(r['minOiUsd'])}; {m(r['minDayVolumeUsd'])}", "Coins below either are not traded"],
        ["Share of the market per leg", f"{pct(r['maxShareOfOi'] * 100, 0)} / {pct(r['maxShareOfVolume'] * 100)}", "Limits size by open interest and by volume"],
        ["Fall in open interest since entry", pct(r["oiCollapse"] * 100, 0), "Close that pair"],
        ["Maintenance margin", f"{pct(r['maxMarginRatio'] * 100, 0)} of equity", "Close everything"],
    ], left=3, wrap=[0, 0, 1], keep=True, size=9.5)


def sensitivity(w):
    rows = []
    for name, v in [("Default settings", ""), ("Decides once a day, not hourly", "decide once a day"), ("One pair, not five", "1 pair"),
                    ("Orders through Pear, chase limit", "via Pear, chase limit"), ("Orders through Pear, all taker", "via Pear, all taker"),
                    ("Restarted 7 days after a halt", "resumed 7 days after a halt"), *[(f"Intraday limit {x}%", f"intraday {x}%") for x in (3, 4, 6)],
                    *[(f"Daily limit {x}%", f"daily {x}%") for x in (6, 10)], *[(f"Total limit {x}%", f"total {x}%") for x in (15, 25)],
                    *[(f"Leverage {x}x", f"leverage {x}x") for x in (0.5, 2)], *[(f"Volume from ${x}M a day", f"volume floor ${x}M") for x in (1, 20)],
                    ("No intraday or total limit", "no intraday or total limit")]:
        s, e = KS(w, v), exits(KT(w, v), "reason")
        rows.append([name, kret(w, v), kdd(w, v), usd(s["funding"]), usd(s["price"]), usd(s["costs"]), s["pairs"], pct(s["cash"] * 100, 0), e["intraday"], e["daily"], e["total"]])
    return table(["Keeper setting", "Return", "Max drawdown", "Funding", "Price", "Costs", "Pairs", "In cash", "Intraday stops", "Daily stops", "Total stops"], rows, size=8.5)


def scenarios(rule, w):
    rows = []
    for n, r in sorted(R.items(), key=lambda x: "_0.2x_" not in x[0]):
        p = n.split("_")
        if p[0] == rule and p[2] == f"{w}d":
            s = r["stats"]
            rows.append([p[1] + (", " + VAR[p[3]] if len(p) > 3 else ""), usd(s["final"]), pct(s["ret"] * 100), usd(s["funding"]), usd(s["price"]), usd(s["fees"]),
                         pct(-s["mdd"] * 100), pct(s["avg_funding_apy"]), s["trades"], int(s["wins"])])
    return table(["Leverage and variant", "Final value", "Return", "Funding", "Price", "Fees", "Max drawdown", "Avg daily APY", "Trades", "Won"], rows, size=8.5)


REASON = {"apy<9%": "under 9% APY"}
LOG = ["#", "Long", "Short", "Exit reason", "Entry", "Exit", "Days", "Signal APY", "Corr.", "Each leg", "Funding", "Price", "Costs", "Net"]


def log(trades):
    if "leg_notional" in trades[0]:
        rows = [[t["trade"], t["long"], t["short"], REASON.get(t["exit_reason"], t["exit_reason"]), t["entry"], t["exit"], t["days"], pct(t["signal_apy_30d"]), f"{t['correlation']:.2f}",
                 usd(t["leg_notional"]), usd(t["funding_usd"], 2), usd(t["price_usd"], 2), usd(t["fees_usd"], 2), usd(t["net_usd"], 2)] for t in trades]
    else:
        rows = [[i, t["long"], t["short"], t["reason"], t["entry"], t["exit"], t["days"], pct(t["expectedApy"] * 100), f"{t['correlation']:.2f}", usd(t["legNotional"]),
                 usd(t["funding"], 2), usd(t["price"], 2), usd(t["costs"], 2), usd(t["net"], 2)] for i, t in enumerate(trades, 1)]
    return table(LOG, rows, left=6, size=7.5)


# ── assembly ──

IMAGES = {"compare": "Account value by day for the original rule, the same rule with limits, and the keeper, 180 and 90 days",
          "app_equity": "Account value by day under the original rule at four leverages, 180 and 90 days",
          "app_apy": "Daily annualized funding yield under the original rule at 1x, 180 and 90 days",
          "hedged_equity": "Account value by day under the hedged rule at four leverages, 180 and 90 days",
          "hedged_apy": "Daily annualized funding yield under the hedged rule at 1x, 180 and 90 days",
          "spot": "Account value by day holding spot and shorting the same coins' perps, next to the keeper, 180 and 90 days"}
image = lambda k: dict(t="img", path=f"report_images/{k}.png", alt=IMAGES[k])
def spot_table():
    rows = []
    for name, label in (("all five", "BTC, ETH, SOL, HYPE and ZEC"), *((f"{c} only", f"{c} only") for c in ("BTC", "ETH", "SOL", "HYPE", "ZEC")),
                        ("maker fills", "All five, maker fills"), ("only while paying over 5%", "All five, held only while paying over 5%")):
        a, b = SP(name, 180), SP(name, 90)
        rows.append([label, usd(a["final"]), pct(a["apr"] * 100), pct(-a["mdd"] * 100), usd(b["final"]), pct(b["apr"] * 100), pct(-b["mdd"] * 100)])
    return table(["Spot plus short perp", "180 days", "Per year", "Max drawdown", "90 days", "Per year", "Max drawdown"], rows, keep=True, size=9.5)


TABLES = {"headline": headline, "layers": layers, "framework": framework, "sweep": sweeps, "spot": spot_table}
KIND = {"h1": "title", "h2": "h1", "p": "p", "sub": "sub", "note": "note"}


def prose():
    """Blocks from findings.html. <img name> and <table name> mark where charts and tables go."""
    text = re.sub(r"<!--.*?-->|<div.*?</div>", "", fill((HERE / "findings.html").read_text()), flags=re.S)
    inline = lambda s: re.sub(r"\s+", " ", html.unescape(re.sub(r"</?b>", "**", s))).strip()
    out = []
    for tag, attr, body in re.findall(r"<(h1|h2|p|sub|note|ul|img|table)(?: (\w+))?>(?:(.*?)</\1>)?", text, flags=re.S):
        if tag == "ul":
            out.append(dict(t="ul", items=[inline(x) for x in re.findall(r"<li>(.*?)</li>", body, flags=re.S)]))
        elif tag in ("img", "table"):
            out.append(image(attr) if tag == "img" else TABLES[attr]())
        else:
            out.append(block(KIND[tag], inline(body)))
    for a, b in zip(out, out[1:]):
        a["keep"] = a.get("keep") or (a["t"] in ("p", "note") and b["t"] in ("img", "table"))
    return out


def appendix():
    B = [block("h1", "Appendix A: original backtests, every scenario", newPage=True),
         block("p", "Each run starts from $10,000. Average daily APY covers the days before any liquidation. The 2x and 3x runs with drawdown limits only are not evidence for higher leverage: over 180 days they caught the CASHCAT fall in July, then hit the 20% limit within six weeks and stayed out.")]
    for r, name in RULES.items():
        for w in (180, 90):
            B += [block("h2", f"{name}, {w} days"), scenarios(r, w)]
    B += [block("h1", "Appendix B: keeper settings, one changed at a time", newPage=True),
          block("p", "The daily limit also sets position size, so changing it changes both. Differences of a few points are within the noise of the start date.")]
    for w in (180, 90):
        B += [block("h2", f"{w} days"), sensitivity(w)]
    B += [block("h1", "Appendix C: hedged rule charts", newPage=True), block("p", "Account value, in dollars.", keep=True), image("hedged_equity"),
          block("p", "Funding collected each day as a share of equity, times 365, at 1x leverage.", keep=True), image("hedged_apy"),
          dict(t="section", landscape=True), block("h1", "Appendix D: trade logs"),
          block("p", "Times are UTC; a date alone means midnight. Costs are fees for the original rule, and fees plus slippage for the keeper. Entry and exit prices, daily figures and the variants not shown here are in the CSV files in results/.")]
    for w in (180, 90):
        t = KT(w)
        B += [block("h2", f"Keeper, {w} days"), block("note", f"{len(t)} trades, {sum(x['net'] > 0 for x in t)} profitable. Final value {kfinal(w)}.", keep=True), log(t)]
    for r, name in RULES.items():
        for w in (180, 90):
            for l, v in [("1", "_limits"), *((l, "") for l in LEVS)]:
                run = f"{r}_{l}x{v}"
                s = S(run, w)
                B += [block("h2", f"{name}, {l}x{' with limits' if v else ''}, {w} days"),
                      block("note", f"{s['trades']} trades, {int(s['wins'])} profitable. Final value {usd(s['final'])}.", keep=True), log(T(run, w))]
    return B


def markdown(blocks):
    out = []
    for b in blocks:
        t = b["t"]
        if t in ("title", "h1", "h2"):
            out.append("#" * {"title": 1, "h1": 2, "h2": 3}[t] + " " + b["text"])
        elif t == "ul":
            out.append("\n".join("- " + x for x in b["items"]))
        elif t == "img":
            out.append(f"![{b['alt']}]({b['path']})")
        elif t == "table":
            n = len(b["head"])
            out.append("\n".join(["| " + " | ".join(b["head"]) + " |", "|" + "|".join(["---"] * b["left"] + ["---:"] * (n - b["left"])) + "|",
                                  *("| " + " | ".join(r) + " |" for r in b["rows"])]))
        elif t != "section":
            out.append(b["text"])
    return "\n\n".join(out) + "\n"


if __name__ == "__main__":
    charts()
    blocks = prose() + appendix()
    (HERE / "report.md").write_text(markdown(blocks))
    page = HERE / "print.html"
    page.write_text(blocks_html(blocks, "Hyperliquid pair trade backtest"))
    try:
        print_pdf(page, HERE / "report.pdf")
    finally:
        page.unlink()
    subprocess.run(["node", str(HERE / "build_docx.cjs"), str(HERE / "report.docx")], check=True, text=True,
                   input=json.dumps(dict(blocks=blocks, title=blocks[0]["text"], footer="Hyperliquid pair trade backtest")))
