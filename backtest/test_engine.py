"""Checks the engine on synthetic markets with known answers, and against the app's own TypeScript."""
import json, subprocess, sys, tempfile
from pathlib import Path
import numpy as np
import engine as E

REPO = E.HERE.parent


def market(prices, rates, maxlev=10):
    m = object.__new__(E.Market)
    n = len(prices)
    m.raw, m.coins, m.maxlev = Path("/nonexistent"), [f"C{i}" for i in range(n)], np.full(n, float(maxlev))
    m.o = np.array(prices, float)
    m.c = np.c_[m.o[:, 1:], m.o[:, -1]]
    m.vol = np.full_like(m.o, 1e9)
    m.f = np.array(rates, float)
    m.ret = m.c[:, 1:] / m.c[:, :-1] - 1
    m._hourly, m._signals = {}, {}
    return m


def flat(n=2):
    return np.full((n, E.NDAYS + 1), 100.0), np.zeros((n, E.NDAYS * 24))


def test_funding_math():
    px, f = flat()
    f[1] = 0.0001                                  # 0.24%/day = 87.6% APY
    r = E.run(market(px, f), E.Config(fee=0))
    s = E.stats(r)
    assert abs(s["funding"] - (10000 * 1.012**36 - 10000)) < 1e-6   # resized to equity every 5 days
    assert s["trades"] == 36 and abs(r["daily"][0]["funding_apy"] - 87.6) < 1e-9
    assert abs(s["pnl"] - s["funding"]) < 1e-6


def test_fees_and_rolls():
    px, f = flat()
    f[1] = 0.0001
    r = E.run(market(px, f), E.Config())
    s = E.stats(r)
    # Flat prices: a pair that keeps rolling buys its final size once and sells it once, per leg.
    # Each leg's final size is the equity at the last resize (just before that resize's own fee).
    last = r["trades"][-1]["leg_notional"]
    assert abs(s["fees"] - 2 * 2 * last * 0.00045) < 1e-6, s["fees"]
    assert abs(s["pnl"] - (s["funding"] + s["price"] - s["fees"])) < 1e-6


def test_exit_and_cash():
    px, f = flat()
    f[1] = 0.0001
    k = (E.NDAYS - 180 + 2) * 24
    f[1, k:] = 0                                    # yield dies on the third day
    r = E.run(market(px, f), E.Config(fee=0))
    assert [t["reason"] for t in r["trades"]] == ["apy<9%"] and r["trades"][0]["exit_day"] == 33
    assert all(x["long"] is None for x in r["daily"][3:])


def test_price_direction():
    px, f = flat()
    f[1] = 0.0001
    px[0, 31:] = 110                                # long leg +10% on day one
    r = E.run(market(px, f), E.Config(fee=0))
    assert abs(r["daily"][0]["price"] - 1000) < 1e-6


def test_liquidation():
    px, f = flat()
    f[1] = 0.0001
    px[1, 32:] = 250                                # short leg +150%
    r = E.run(market(px, f), E.Config())
    assert r["trades"][0]["reason"] == "liquidated" and r["daily"][-1]["equity"] == 0


def test_no_lookahead():
    rng = np.random.default_rng(1)
    px = 100 * np.exp(np.cumsum(rng.normal(0, .03, (12, E.NDAYS + 1)), 1))
    f = rng.normal(1e-5, 4e-5, (12, E.NDAYS * 24))
    a = E.pick(market(px, f), 100, E.Config())
    px2, f2 = px.copy(), f.copy()
    px2[:, 101:] *= rng.uniform(.5, 2, px2[:, 101:].shape)
    f2[:, 2400:] = rng.normal(0, 1e-3, f2[:, 2400:].shape)
    assert a == E.pick(market(px2, f2), 100, E.Config())


def test_matches_app():
    """as_coded ranking must equal findBestPairs() from src/utils/algorithm.ts on the same inputs."""
    rng = np.random.default_rng(7)
    n, d = 15, 60
    px = 100 * np.exp(np.cumsum(rng.normal(0, .04, (n, E.NDAYS + 1)), 1))
    f = rng.normal(1e-5, 4e-5, (n, E.NDAYS * 24))
    m = market(px, f)
    for i, born in ((3, 50), (8, 40)):              # two coins listed inside the window
        m.o[i, :born] = m.c[i, :born] = np.nan
        m.f[i, :born * 24] = np.nan
    m.ret = m.c[:, 1:] / m.c[:, :-1] - 1
    ix, score, apy, _, corr = E.rank_pairs(m, d, E.Config(as_coded=True, threshold=0))
    inp = []
    for i in range(n):
        w = [x for x in range(d - 30, d) if np.isfinite(m.c[i, x])]
        fr = [x for x in m.f[i, (d - 30) * 24:d * 24] if np.isfinite(x)][:500]
        inp.append(dict(name=str(i), candles=[dict(o=str(m.o[i, x]), c=repr(float(m.c[i, x]))) for x in w],
                        funding=[dict(fundingRate=repr(float(x))) for x in fr]))
    with tempfile.TemporaryDirectory() as t:
        t = Path(t)
        (t / "in.json").write_text(json.dumps(inp))
        (t / "e.ts").write_text(
            f"import {{prepareAssetData,findBestPairs}} from '{REPO}/src/utils/algorithm';import fs from 'fs';"
            f"const a=JSON.parse(fs.readFileSync('{t}/in.json','utf8'));"
            "console.log(JSON.stringify(findBestPairs(a.map((x:any)=>prepareAssetData(x.name,x.funding,x.candles)))"
            ".map(p=>[p.longAsset,p.shortAsset,p.fundingAPY,p.correlation,p.compositeScore])))")
        subprocess.run([REPO / "node_modules/.bin/esbuild", t / "e.ts", "--bundle", "--platform=node",
                        "--log-level=error", f"--outfile={t}/e.cjs"], check=True)
        app = json.loads(subprocess.run(["node", t / "e.cjs"], check=True, capture_output=True, text=True).stdout)
    pos = {int(c): k for k, c in enumerate(ix)}
    assert len(app) == np.isfinite(score).sum() > 90
    for l, s, a, c, sc in app:
        i, j = pos[int(l)], pos[int(s)]
        assert np.allclose([apy[i, j], corr[i, j], score[i, j]], [a, c, sc], atol=1e-9), (l, s)


def hourly_market(moves, rates=None, n=4):
    """Flat prices except `moves`: {(coin, hour): factor}, applied from that hour on. Coins 0/1 pay best, then 2/3."""
    hrs = E.NDAYS * 24 + 1
    px = np.full((n, hrs), 100.0)
    for (c, h), k in moves.items():
        px[c, h:] *= k
    f = np.zeros((n, E.NDAYS * 24))
    f[1], f[3] = 0.0001, 0.00005
    m = market(px[:, ::24], f)
    m._hourly = {i: np.array([px[i], px[i], px[i]]) for i in range(n)}
    return m


D0 = (E.NDAYS - 180) * 24
LIM = E.Limits(stress_sigmas=0)


def lim_run(moves, **kw):
    return E.run(hourly_market(moves), E.Config(fee=0, limits=LIM, **{"gross_leverage": 1.0, **kw}))


def test_limits_that_never_bind_change_nothing():
    off = E.Limits(9, 9, 9, 9, 0)
    moves = {(0, D0 + 30): 0.9, (1, D0 + 80): 1.2}
    a, b = E.run(hourly_market(moves), E.Config()), E.run(hourly_market(moves), E.Config(limits=off))
    assert [x["equity"] for x in a["daily"]] == [x["equity"] for x in b["daily"]] and E.stats(a) == E.stats(b)


def test_intraday_limit_moves_to_another_pair_on_a_later_day():
    t = lim_run({(0, D0 + 24 + 10): 0.88})["trades"]      # long leg -12%: 6% of equity at 0.5x a leg
    assert t[0]["reason"] == "intraday limit" and (t[0]["exit_day"], t[0]["exit_hour"]) == (31, 11)
    assert {t[1]["long"], t[1]["short"]}.isdisjoint({t[0]["long"], t[0]["short"]}) and (t[1]["entry_day"], t[1]["entry_hour"]) == (31, 11)


def test_intraday_limit_on_the_entry_day_goes_to_cash():
    t = lim_run({(0, D0 + 10): 0.88})["trades"]
    assert t[0]["reason"] == "intraday limit" and t[1]["entry_day"] == 31 and t[1]["entry_hour"] == 0


def test_daily_limit_goes_to_cash_until_midnight():
    t = lim_run({(0, D0 + 24 + 10): 0.82})["trades"]
    assert t[0]["reason"] == "daily limit" and t[1]["entry_day"] == 32


def test_total_limit_stays_out_and_later_sizes_are_halved():
    r = lim_run({(0, D0 + 34): 0.55})
    assert [x["reason"] for x in r["trades"]] == ["total limit"] and r["trades"][0]["exit_day"] == 31
    t = lim_run({(0, D0 + 34): 0.76})["trades"]             # -12%: past 10%, short of 20%
    assert abs(t[1]["leg_notional"] / t[1]["equity_in"] - 0.25) < 1e-9


def test_volatility_sizing():
    m = hourly_market({})
    m.ret[0] = np.resize([0.05, -0.05], m.ret.shape[1])
    r = E.run(m, E.Config(fee=0, limits=E.Limits()))
    t = r["trades"][0]
    vol = E.spread_vol(m, t["long"], t["short"], t["entry_day"])
    assert abs(t["leg_notional"] / t["equity_in"] - 0.08 / (4 * vol)) < 1e-9 and vol > 0.04


def test_books_balance_with_limits():
    s = E.stats(E.run(hourly_market({(0, D0 + 34): 0.88, (3, D0 + 200): 1.15, (1, D0 + 900): 1.2}), E.Config(limits=E.Limits())))
    assert abs(s["pnl"] - (s["funding"] + s["price"] - s["fees"])) < 1e-6


if __name__ == "__main__":
    bad = 0
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            try:
                fn(); print("ok  ", name)
            except Exception as e:
                bad += 1; print("FAIL", name, type(e).__name__, e)
    sys.exit(bad)
