"""Results on file, and the small helpers that findings.html, report.py and document.py use to quote them."""
import datetime as dt, json, re
from statistics import median
from engine import END, HERE

R = json.loads((HERE / "results" / "results.json").read_text())
SHIFTS, SWEEP = R.pop("_shifts"), R.pop("_sweep")
K = json.loads((HERE / "results" / "keeper.json").read_text())["runs"]
SPOT = json.loads((HERE / "results" / "spot.json").read_text())
SP = lambda name, w: SPOT["runs"][f"{name}|{w}"]


def spot_daily(w, name="all five"):
    """(date, equity) at the end of each day of a spot run."""
    first = dt.datetime.fromtimestamp(END / 1000, dt.UTC).replace(tzinfo=None) - dt.timedelta(days=w)
    return [(first + dt.timedelta(days=i + 1), x) for i, x in enumerate(SP(name, w)["daily"])]


def spot_sweep():
    f = sorted(x["final"] for x in SPOT["sweep"])
    return dict(low=f[0], high=f[-1], lost=sum(x < 10000 for x in f), mdd=max(x["mdd"] for x in SPOT["sweep"]) * 100,
                gone=sum(bool(x["liquidated"]) for x in SPOT["sweep"]))
KCFG = json.loads((HERE / "results" / "keeper.json").read_text())
LEVS, RULES = ("0.5", "1", "2", "3"), {"app": "Original rule", "hedged": "Hedged rule"}
LAST = dt.datetime.fromtimestamp(END / 1000, dt.UTC) - dt.timedelta(days=1)
usd = lambda x, d=0: ("-" if round(x, d) < 0 else "") + f"${abs(x):,.{d}f}"
pct = lambda x, d=1: f"{x:,.{d}f}%"
date = lambda s: f"{dt.datetime.fromisoformat(s[:10]):%B %-d}"
last_day = f"{LAST:%B %-d, %Y}"
at = lambda run, w: re.sub(r"^([a-z]+_[\d.]+x)", rf"\1_{w}d", run)      # app_1x_limits, 180 -> app_1x_180d_limits


def daily(name):
    """Daily rows of a run, keeper runs included, in one shape."""
    if name.startswith("keeper"):
        return [dict(date=x["date"], equity_end=x["equity"], funding_apy_on_equity=x["fundingApy"] * 100) for x in keeper(name)["daily"]]
    return R[name]["daily"]


def keeper(name):
    """keeper_180d, or keeper_180d|leverage 2x for a variant."""
    base, _, variant = name.partition("|")
    return K[f"{variant or 'defaults'}|{base.split('_')[1][:-1]}"]


S = lambda run, w: R[at(run, w)]["stats"]
T = lambda run, w: R[at(run, w)]["trades"]
KS = lambda w, variant="": keeper(f"keeper_{w}d|{variant}")["stats"]
KT = lambda w, variant="": keeper(f"keeper_{w}d|{variant}")["trades"]
final = lambda run, w: usd(S(run, w)["final"])
ret = lambda run, w: pct(S(run, w)["ret"] * 100)
mdd = lambda run, w: pct(-S(run, w)["mdd"] * 100, 0)
kfinal = lambda w, v="": usd(10000 * (1 + KS(w, v)["ret"]))
kret = lambda w, v="": pct(KS(w, v)["ret"] * 100)
kdd = lambda w, v="": pct(KS(w, v)["maxDrawdown"] * 100, 0)


def sweep(name):
    """Worst, median and best final value, how many of the 30 starts were wiped out, and the worst drawdown."""
    v = KCFG["sweep"] if name == "keeper" else SWEEP[name]
    f = sorted(x["final"] for x in v)
    return dict(low=f[0], mid=(f[14] + f[15]) / 2, high=f[-1], gone=sum(x["liquidations"] > 0 for x in v), mdd=max(abs(x["mdd"]) for x in v) * 100,
                lost=sum(x < 10000 for x in f), halted=sum(bool(x.get("halted")) for x in v))


avg_gross = lambda run, w: sum(2 * t["leg_notional"] / t["equity_in"] for t in T(run, w)) / len(T(run, w))
grow = lambda ts: __import__("math").prod(1 + t["net_usd"] / t["equity_in"] for t in ts)
without_best = lambda run, w, n=2: 10000 * grow(sorted(T(run, w), key=lambda t: t["net_usd"] / t["equity_in"])[:-n])
signal_apy = lambda run, w: sum(t["signal_apy_30d"] for t in T(run, w)) / len(T(run, w))
held_apy = lambda run, w: sorted(x["pair_funding_apy"] for x in R[at(run, w)]["daily"] if x["long"])


def exits(trades, key="exit_reason"):
    return {k: sum(t[key] == f"{k} limit" for t in trades) for k in ("intraday", "daily", "total")}


def fill(text):
    return re.sub(r"\{\{(.+?)\}\}", lambda m: str(eval(m[1])), text)
