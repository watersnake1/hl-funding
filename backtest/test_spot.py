"""Checks spot.py on made-up markets with known answers."""
from dataclasses import replace
import sys
import numpy as np
from spot import HOURS, Spot, SpotMarket, run


def market(px, rate=0.0, basis=0.0, maxlev=10):
    m = object.__new__(SpotMarket)
    px = np.broadcast_to(px, HOURS + 1).astype(float)
    m.perp, m.high, m.spot = {"A": px}, {"A": px.copy()}, {"A": px * (1 - np.broadcast_to(basis, HOURS + 1))}
    m.spot_low, m.rate, m.maxlev = {"A": m.spot["A"]}, {"A": np.full(HOURS, rate)}, {"A": maxlev}
    return m


FREE = Spot(coins=("A",), spot_fee=0, perp_fee=0, slippage=0)
D0 = HOURS - 180 * 24
ramp = lambda k: np.r_[np.full(D0, 100.0), np.linspace(100, 100 * k, HOURS + 1 - D0)]


def test_funding():
    r = run(market(100.0, rate=0.00001), FREE)          # 8.76% a year on 70% of equity
    assert abs(r["funding"] - 7000 * 0.00001 * 4320) < 0.01 and abs(r["ret"] - 0.03024) < 1e-6 and r["rebalances"] == 1


def test_price_moves_cancel():
    for k in (3.0, 0.3):
        r = run(market(ramp(k)), FREE)
        assert abs(r["final"] - 10_000) < 0.01 and r["rebalances"] > 3 and not r["liquidated"], (k, r["final"])


def test_costs():
    r = run(market(100.0), replace(FREE, spot_fee=0.0007, perp_fee=0.00045, slippage=0.0002))
    assert abs(r["costs"] - 2 * 7000 * (0.0009 + 0.00065)) < 0.01      # in and out, both sides


def test_basis():
    gap = np.zeros(HOURS + 1); gap[D0 + 100:] = 0.01                    # spot falls 1% below the perp and stays there
    r = run(market(100.0, basis=gap), FREE)
    assert abs(r["basis"] + 70) < 1


def test_jump_liquidates():
    px = np.full(HOURS + 1, 100.0); px[D0 + 500:] = 150.0               # +50% in an hour, with 30% held in cash
    assert run(market(px), FREE)["liquidated"] and not run(market(px), replace(FREE, invest=0.4))["liquidated"]


def test_paying_only():
    r = run(market(100.0, rate=-0.00001), replace(FREE, min_apy=0.05))
    assert r["final"] == 10_000 and r["rebalances"] == 0


if __name__ == "__main__":
    bad = 0
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            try:
                fn(); print("ok  ", name)
            except Exception as e:
                bad += 1; print("FAIL", name, type(e).__name__, e)
    sys.exit(bad)
