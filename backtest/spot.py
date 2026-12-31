"""Hold a coin's spot and short the same coin's perp: collects funding with little price risk.

One account. A share of equity (`invest`) buys spot; the rest stays in USDC as margin for a short of the same size,
because Hyperliquid does not count spot coins as collateral for the short. When the price rises the short loses cash
while the spot gains, so spot is sold to top the cash up; when it falls, the reverse. That is the main running cost.

  python3 fetch_data.py spot && python3 spot.py
"""
import gzip, json
from dataclasses import dataclass, replace
import numpy as np
from engine import END, H, HERE, Market, NDAYS, START

HOURS = NDAYS * 24
COINS = ("BTC", "ETH", "SOL", "HYPE", "ZEC")


@dataclass(frozen=True)
class Spot:
    days: int = 180
    start: int = 0                    # days later than `days` ago
    coins: tuple = COINS
    invest: float = 0.7               # share of equity in spot, matched by the short
    band: float = 0.10                # rebalance a coin when its spot or short is this far from target
    spot_fee: float = 0.0007          # taker, base tier
    perp_fee: float = 0.00045
    slippage: float = 0.0002          # per fill, each side: books today show 1 bp spreads and over $100k within 20 bp
    min_apy: float | None = None      # hold a coin only while its trailing funding pays this much
    exit_apy: float = 0.0
    window: int = 168                 # hours of funding that decision looks at


class SpotMarket:
    def __init__(self):
        m = Market()
        self.spot, self.spot_low, self.perp, self.high, self.rate, self.maxlev = {}, {}, {}, {}, {}, {}
        for c in COINS:
            i = m.coins.index(c)
            px, low = np.full(HOURS + 1, np.nan), np.full(HOURS + 1, np.nan)
            for t, o, h, l, *_ in json.load(gzip.open(HERE / "data" / "spot" / f"{c}.1h.json.gz")):
                k = (t - START) // H
                if 0 <= k <= HOURS:
                    px[k], low[k] = float(o), float(l)
            self.spot[c], self.spot_low[c] = px, low
            self.perp[c], self.high[c] = m.hourly(i)[0], m.hourly(i)[1]
            self.rate[c], self.maxlev[c] = np.nan_to_num(m.f[i]), m.maxlev[i]


def run(m, cfg):
    h0 = HOURS - (cfg.days - cfg.start) * 24
    cash, spot, short = 10_000.0, dict.fromkeys(cfg.coins, 0.0), dict.fromkeys(cfg.coins, 0.0)
    out = dict(funding=0.0, basis=0.0, costs=0.0, rebalances=0, thinnest=9.0, liquidated=False)
    path, held_hours, by_coin = [cash], 0, dict.fromkeys(cfg.coins, 0.0)

    def trade(c, h, spot_to, short_to):
        nonlocal cash
        s, p = m.spot[c][h], m.perp[c][h]
        cost = abs(spot_to - spot[c]) * s * (cfg.spot_fee + cfg.slippage) + abs(short_to - short[c]) * p * (cfg.perp_fee + cfg.slippage)
        cash -= (spot_to - spot[c]) * s + cost      # the short's gains and losses are already settled into cash hour by hour
        spot[c], short[c] = spot_to, short_to
        out["costs"] += cost

    for h in range(h0, HOURS):
        # Before any rebalance: a jump since the last hour may already have used up the short's margin.
        if any(short.values()) and cash <= sum(short[c] * m.perp[c][h] / (2 * m.maxlev[c]) for c in cfg.coins):
            out["liquidated"] = True
        equity = cash + sum(spot[c] * m.spot[c][h] for c in cfg.coins)
        want = []
        for c in cfg.coins:
            if cfg.min_apy is None:
                want.append(c)
                continue
            apy = m.rate[c][h - cfg.window:h].mean() * 8760
            if apy >= (cfg.exit_apy if spot[c] else cfg.min_apy):
                want.append(c)
        for c in cfg.coins:
            # Each coin keeps its own share, so one that stops paying leaves cash instead of crowding the others.
            target = equity * cfg.invest / len(cfg.coins) if c in want else 0.0
            value, owed = spot[c] * m.spot[c][h], short[c] * m.perp[c][h]
            if target == 0 and value == 0:
                continue
            if target == 0 or value == 0 or max(abs(value / target - 1), abs(owed / target - 1)) > cfg.band:
                out["rebalances"] += 1
                q = target / m.spot[c][h]
                trade(c, h, q, q)                   # the same number of coins on both sides
        # one hour: the short is marked to the perp, funding is paid on it, spot is marked to spot
        worst = cash - sum(short[c] * (m.high[c][h] - m.perp[c][h]) for c in cfg.coins)
        need = sum(short[c] * m.high[c][h] / (2 * m.maxlev[c]) for c in cfg.coins)
        used = sum(short[c] * m.perp[c][h] for c in cfg.coins)
        if used:
            held_hours += 1
            out["thinnest"] = min(out["thinnest"], worst / used)
            if worst <= need:                       # all highs in the same hour: harsher than reality
                out["liquidated"] = True
        for c in cfg.coins:
            if not short[c]:
                continue
            move, paid = short[c] * (m.perp[c][h + 1] - m.perp[c][h]), short[c] * m.perp[c][h + 1] * m.rate[c][h]
            cash += paid - move
            out["funding"] += paid
            by_coin[c] += paid
            out["basis"] += spot[c] * (m.spot[c][h + 1] - m.spot[c][h]) - move
        path.append(cash + sum(spot[c] * m.spot[c][h + 1] for c in cfg.coins))
    for c in cfg.coins:
        if spot[c]:
            trade(c, HOURS, 0.0, 0.0)
    path.append(cash)
    e = np.array(path)
    daily = e[:-1][::24]
    assert abs(e[-1] - 10_000 - (out["funding"] + out["basis"] - out["costs"])) < 0.01
    days = cfg.days - cfg.start
    return dict(out, final=e[-1], ret=e[-1] / 10_000 - 1, apr=(e[-1] / 10_000 - 1) * 365 / days, mdd=float((1 - e / np.maximum.accumulate(e)).max()),
                worst_day=float((np.diff(daily) / daily[:-1]).min()), invested=held_hours / (HOURS - h0), by_coin=by_coin, daily=[float(x) for x in e[:-1][24::24]])


def scenarios():
    B = Spot()
    for w in (180, 90):
        b = replace(B, days=w)
        yield f"all five|{w}", b
        for c in COINS:
            yield f"{c} only|{w}", replace(b, coins=(c,))
        yield f"BTC, ETH, HYPE|{w}", replace(b, coins=("BTC", "ETH", "HYPE"))
        for x in (0.5, 0.8):
            yield f"{x:.0%} invested|{w}", replace(b, invest=x)
        for x in (0.05, 0.2):
            yield f"rebalance at {x:.0%}|{w}", replace(b, band=x)
        yield f"maker fills|{w}", replace(b, spot_fee=0.0004, perp_fee=0.00015, slippage=0.0)
        yield f"only while paying over 5%|{w}", replace(b, min_apy=0.05)


def main():
    m = SpotMarket()
    res = {n: run(m, c) for n, c in scenarios()}
    sweep = [run(m, replace(Spot(), start=k)) for k in range(30)]
    (HERE / "results" / "spot.json").write_text(json.dumps(dict(runs=res, sweep=[dict(final=r["final"], mdd=r["mdd"], apr=r["apr"], liquidated=r["liquidated"]) for r in sweep])))
    print(f"{'':32}{'final':>8}{'ret%':>7}{'yr%':>7}{'fund$':>7}{'basis$':>8}{'costs$':>8}{'mdd%':>6}{'worst day%':>11}{'rebal':>6}{'cash/short low':>15}{'liq':>5}")
    for n, r in res.items():
        print(f"{n:32}{r['final']:8.0f}{r['ret']*100:7.2f}{r['apr']*100:7.2f}{r['funding']:7.0f}{r['basis']:8.1f}{r['costs']:8.0f}{r['mdd']*100:6.2f}{r['worst_day']*100:11.2f}{r['rebalances']:6}{r['thinnest']:15.2f}{'YES' if r['liquidated'] else 'no':>5}")
    f = [r["final"] for r in sweep]
    print("30 start dates: lowest %.0f, median %.0f, highest %.0f, lost money %d, worst drawdown %.2f%%" % (min(f), np.median(f), max(f), sum(x < 10000 for x in f), max(r["mdd"] for r in sweep) * 100))


if __name__ == "__main__":
    main()
