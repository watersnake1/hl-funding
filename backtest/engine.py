"""Pair-trade backtest engine. See README.md for the rules and assumptions."""
import datetime as dt, gzip, json
from dataclasses import dataclass, replace
from pathlib import Path
import numpy as np

HERE = Path(__file__).parent
RAW = HERE / "data" / "raw"
H, D = 3_600_000, 86_400_000
WINDOW = json.loads((HERE / "data" / "window.json").read_text())   # shared with fetch_data.py and the keeper's replay
END = int(dt.datetime.fromisoformat(WINDOW["end"]).replace(tzinfo=dt.UTC).timestamp() * 1000)
NDAYS, LOOKBACK = WINDOW["days"], 30
START = END - NDAYS * D
day = lambda i: dt.datetime.fromtimestamp((START + i * D) / 1000, dt.UTC).strftime("%Y-%m-%d")


class Market:
    """Dense arrays over [coin, day] and [coin, hour]. NaN where a coin was not trading."""

    def __init__(self, raw=RAW):
        files = sorted(p for p in raw.glob("*.json.gz") if p.name != "meta.json.gz" and ".1h." not in p.name)
        rows = [json.load(gzip.open(p)) for p in files]
        rows = [r for r in rows if len(r["candles"]) > 1 and r["funding"]]
        self.raw, self.coins = raw, [r["coin"] for r in rows]
        n = len(rows)
        self.maxlev = np.array([r["maxLeverage"] for r in rows], float)
        self.o, self.c, self.vol = (np.full((n, NDAYS + 1), np.nan) for _ in range(3))
        # f[i, h]: rate paid at the END of hour h, i.e. stamped START + (h + 1) hours
        self.f = np.full((n, NDAYS * 24), np.nan)
        for i, r in enumerate(rows):
            for t, o, h, l, c, v in r["candles"]:
                d = (t - START) // D
                if 0 <= d <= NDAYS:
                    self.o[i, d], self.c[i, d], self.vol[i, d] = float(o), float(c), float(v) * float(c)
            for t, rate in r["funding"]:
                h = round((t - START) / H) - 1
                if 0 <= h < NDAYS * 24:
                    self.f[i, h] = float(rate)
        self.ret = self.c[:, 1:] / self.c[:, :-1] - 1  # ret[:, d-1] = return over day d
        self._hourly, self._signals = {}, {}

    def hourly(self, i):
        """(open, high, low) per hour, or None when hourly candles were not downloaded."""
        if i not in self._hourly:
            p = self.raw / f"{self.coins[i]}.1h.json.gz"
            a = None
            if p.exists():
                a = np.full((3, NDAYS * 24 + 1), np.nan)
                for t, o, h, l, c in json.load(gzip.open(p)):
                    k = (t - START) // H
                    if 0 <= k <= NDAYS * 24:
                        a[:, k] = float(o), float(h), float(l)
            self._hourly[i] = a
        return self._hourly[i]


@dataclass(frozen=True)
class Limits:
    """The keeper's drawdown ladder and volatility sizing (keeper/src/risk/config.ts), for the original rules."""
    intraday: float = 0.05           # fall from the day's high: close, and take the best other pair if none was opened today
    daily: float = 0.08              # fall from the day's open: close, cash until the next midnight
    total: float = 0.20              # fall from the all-time high: close and stay out
    derisk: float = 0.10             # new positions are halved past this total drawdown
    stress_sigmas: float = 4.0       # a move of this many daily deviations of the spread costs at most `daily`. 0: off


@dataclass(frozen=True)
class Config:
    days: int = 180
    gross_leverage: float = 2.0      # sum of both legs' notional / equity (the app's card assumes 2x)
    corr_sign: int = -1              # -1: reward inverse correlation (the app). +1: reward positive correlation
    threshold: float = 9.0           # % annualised
    hold_days: int = 5
    fee: float = 0.00045             # taker fee, base tier, per fill
    slippage: float = 0.0            # extra cost per fill
    min_volume: float = 0.0          # trailing 30d median daily $ volume required on both legs
    min_history: int = 4             # daily candles required (the app uses 4)
    as_coded: bool = False           # reproduce the app's funding x3, 500-row cap and date misalignment
    rescan_after_early_exit: bool = True
    start_equity: float = 10_000.0
    liq_keeps_margin: bool = False   # False: a liquidation takes all equity. True: maintenance margin survives
    limits: Limits | None = None     # None: the original rules, which have no loss limits


def rank_pairs(m, d, cfg):
    """Score every pair using only data before day d opens. Returns [(score, long, short, apy, corr)] matrices."""
    key = (d, cfg.corr_sign, cfg.min_volume, cfg.min_history, cfg.as_coded, cfg.threshold)
    if key in m._signals:
        return m._signals[key]
    w = slice(d - LOOKBACK, d)
    ncand = np.isfinite(m.c[:, w]).sum(1)
    live = np.isfinite(m.c[:, d - 1]) & np.isfinite(m.o[:, d]) & (ncand >= cfg.min_history)
    if cfg.min_volume:
        with np.errstate(all="ignore"):
            live &= np.nan_to_num(np.nanmedian(np.where(np.isfinite(m.vol[:, w]), m.vol[:, w], 0), 1)) >= cfg.min_volume
    ix = np.flatnonzero(live)
    fw = m.f[ix, (d - LOOKBACK) * 24:d * 24]
    ok = np.isfinite(fw).sum(1) >= 24
    ix, fw = ix[ok], fw[ok]
    if len(ix) < 2:
        m._signals[key] = None
        return None
    if cfg.as_coded:
        daily = np.array([np.mean(r[np.isfinite(r)][:500]) for r in fw]) * 3
    else:
        daily = np.nanmean(fw, 1) * 24
    last24 = np.nansum(fw[:, -24:], 1) * (3 / 24 if cfg.as_coded else 1)
    R = m.ret[ix, d - LOOKBACK:d - 1]  # 29 close-to-close returns inside the window
    corr = corr_as_coded(R) if cfg.as_coded else corr_aligned(R)
    apy = (daily[None, :] - daily[:, None]) * 36500          # [long, short]
    apy24 = (last24[None, :] - last24[:, None]) * 36500
    valid = (apy > 0) & np.isfinite(corr)
    np.fill_diagonal(valid, False)
    if not valid.any():
        m._signals[key] = None
        return None
    score = 0.7 * apy / apy[valid].max() + 0.3 * (1 + cfg.corr_sign * corr) / 2
    score = np.where(valid, score, -np.inf)
    m._signals[key] = (ix, score, apy, apy24, corr)
    return m._signals[key]


def corr_aligned(R):
    """Pairwise Pearson correlation over the dates both coins have."""
    M = np.isfinite(R).astype(float)
    X = np.where(M > 0, R, 0)
    n, sx = M @ M.T, X @ M.T
    sxx, sxy = (X * X) @ M.T, X @ X.T
    with np.errstate(all="ignore"):
        cov = sxy - sx * sx.T / n
        r = cov / np.sqrt((sxx - sx**2 / n) * (sxx - sx**2 / n).T)
    return np.where(n >= 3, np.clip(np.where(np.isfinite(r), r, 0), -1, 1), np.nan)


def corr_as_coded(R):
    """The app compares the first minLen returns of each coin, whatever dates they fall on."""
    rows = [r[np.isfinite(r)] for r in R]
    L = np.array([len(r) for r in rows])
    out = np.full((len(rows), len(rows)), np.nan)
    for k in np.unique(L):
        if k < 3:
            continue
        sub = [i for i in range(len(rows)) if L[i] >= k]
        C = corr_aligned(np.array([rows[i][:k] for i in sub]))
        for a, i in enumerate(sub):
            for b, j in enumerate(sub):
                if min(L[i], L[j]) == k:
                    out[i, j] = C[a, b]
    return out


def pick(m, d, cfg, exclude=()):
    s = rank_pairs(m, d, cfg)
    if s is None:
        return None
    ix, score, apy, apy24, corr = s
    ok = (apy > cfg.threshold) & (apy24 > cfg.threshold) & np.isfinite(score)
    if len(exclude):
        bad = np.isin(ix, exclude)
        ok &= ~(bad[:, None] | bad[None, :])
    if not ok.any():
        return None
    a, b = np.unravel_index(np.argmax(np.where(ok, score, -np.inf)), score.shape)
    return dict(long=int(ix[a]), short=int(ix[b]), apy=apy[a, b], apy24=apy24[a, b],
                corr=corr[a, b], score=score[a, b])


def run(m, cfg):
    first, eq = NDAYS - cfg.days, cfg.start_equity
    pos, trades, daily, next_scan, used_hourly = None, [], [], first, True
    cost = cfg.fee + cfg.slippage
    pending = []   # fees of the position just closed, so a roll only pays for the change in size

    lim = cfg.limits
    high = day_high = eq

    def open_pair(p, d, h=0):
        nonlocal pos
        leg = eq * cfg.gross_leverage / 2
        if lim:
            if lim.stress_sigmas:
                leg = min(leg, eq * lim.daily / (lim.stress_sigmas * max(spread_vol(m, p["long"], p["short"], d), 0.01)))
            if 1 - eq / high >= lim.derisk:
                leg /= 2
        pos = dict(p, entry_day=d, entry_hour=h, leg_notional=leg, equity_in=eq, fees=0.0, funding=0.0, price=0.0,
                   long_funding=0.0, short_funding=0.0, worst=0.0, _keep={})
        for k in ("long", "short"):
            pos[k + "_entry"] = px_at(m, pos[k], d, h)
            pos[k + "_units"] = leg / pos[k + "_entry"]
        settle(pos)

    def close(d, reason, h=0):
        nonlocal pos, eq
        px = {k: px_at(m, pos[k], d, h) for k in ("long", "short")}
        for k, sgn in (("long", 1), ("short", -1)):
            pos[k + "_exit"] = px[k]
            pending.append((pos[k], sgn, pos[k + "_units"], px[k], pos))
        pos.update(exit_day=d, exit_hour=h, reason=reason)
        trades.append(pos)
        pos = None

    def settle(new):
        """Charge exit fees for what was really sold, and entry fees for what was really bought."""
        nonlocal eq
        for coin, sgn, units, px, tr in pending:
            keep = 0.0
            if new:
                k = "long" if sgn > 0 else "short"
                if new[k] == coin:
                    keep = min(units, new[k + "_units"])
                    new["_keep"][k] = keep
            fee = (units - keep) * px * cost
            tr["fees"] += fee
            eq -= fee
        pending.clear()
        if new:
            for k in ("long", "short"):
                fee = (new[k + "_units"] - new["_keep"].get(k, 0.0)) * new[k + "_entry"] * cost
                new["fees"] += fee
                eq -= fee

    for d in range(first, NDAYS):
        eq0 = eq
        # --- decision at 00:00 UTC, the open of day d ---
        if pos is None and d >= next_scan:
            p = pick(m, d, cfg)
            if p:
                open_pair(p, d)
            else:
                settle(None)
                next_scan = d + cfg.hold_days
        else:
            settle(None)
        row = dict(day=d, equity_start=eq0, long=None, short=None, funding=0.0, price=0.0, funding_apy=0.0, pair_apy=0.0)
        day_open, h0 = eq0, 0
        day_high = max(day_open, eq)
        while pos:
            fl, fs, price, path, mmh, marks, hourly_ok = accrue(m, pos, d, h0)
            before, hit_limit, h1 = eq, None, 24
            if lim:
                hit_limit, at = first_breach(lim, before + marks, high, day_open, day_high)
                if hit_limit:
                    h1 = min(h0 + at + 2, 24)     # seen at the end of an hour, out one hour later
                    if h1 < 24:
                        fl, fs, price, path, mmh, marks, hourly_ok = accrue(m, pos, d, h0, h1)
                high, day_high = max(high, float((before + marks).max())), max(day_high, float((before + marks).max()))
            worst = float(path.min())
            used_hourly &= hourly_ok
            eq += fl + fs + price
            pos["long_funding"] += fl
            pos["short_funding"] += fs
            pos["funding"] += fl + fs
            pos["price"] += price
            pair_apy = pair_day_apy(m, pos, d, cfg)
            row.update(long=m.coins[pos["long"]], short=m.coins[pos["short"]], funding=row["funding"] + fl + fs, price=row["price"] + price,
                       funding_apy=row["funding_apy"] + (fl + fs) / eq0 * 36500, pair_apy=pair_apy)
            hit = np.flatnonzero(before + path <= mmh)   # hours where equity is at or under maintenance margin
            pos["worst"] = min(pos["worst"], (before + worst) / pos["equity_in"] - 1)
            gone = any(not np.isfinite(m.o[pos[k], d + 1]) for k in ("long", "short"))
            end = (d, h1) if h1 < 24 else (d + 1, 0)
            if len(hit):
                # Liquidated. Book the outcome as a price loss so the ledger still balances.
                left = float(min(mmh[hit[0]], before)) if cfg.liq_keeps_margin else 0.0
                row["price"] -= eq - left
                pos["price"] -= eq - left
                eq = left
                close(d + 1, "liquidated")
                pending.clear()
            elif hit_limit:
                fresh = pos["entry_day"] == d
                losers = [pos["long"], pos["short"]]
                close(end[0], hit_limit, end[1])
                if hit_limit == "total limit":
                    next_scan = NDAYS + 1
                if h1 < 24:
                    p = None if fresh or hit_limit != "intraday limit" else pick(m, d, cfg, losers)
                    if p:
                        open_pair(p, d, h1)
                        h0, day_high = h1, eq
                        continue
                    settle(None)
            elif gone:
                close(d + 1, "delisted")
            elif pair_apy < cfg.threshold:
                close(d + 1, "apy<9%")
                if not cfg.rescan_after_early_exit:
                    next_scan = trades[-1]["entry_day"] + cfg.hold_days
            elif d + 1 - pos["entry_day"] >= cfg.hold_days:
                close(d + 1, "5-day limit")
            break
        if d == NDAYS - 1:
            if pos:
                close(d + 1, "end of test")
            settle(None)
        row.update(equity=eq, ret=eq / eq0 - 1 if eq0 else 0.0)
        daily.append(row)
        if eq <= 0:
            for e in range(d + 1, NDAYS):
                daily.append(dict(day=e, equity_start=0.0, long=None, short=None, funding=0.0, price=0.0,
                                  funding_apy=0.0, pair_apy=0.0, equity=0.0, ret=0.0))
            break
    return dict(cfg=cfg, trades=trades, daily=daily, hourly=used_hourly)


def exit_px(m, i, d):
    return m.o[i, d] if np.isfinite(m.o[i, d]) else m.c[i, d - 1]


def px_at(m, i, d, h):
    """Price at hour h of day d."""
    if h == 0:
        return exit_px(m, i, d)
    hr = m.hourly(i)
    p = hr[0, d * 24 + h] if hr is not None else np.nan
    a, b = m.o[i, d], exit_px(m, i, d + 1)
    return p if np.isfinite(p) else a + (b - a) * h / 24


def spread_vol(m, i, j, d):
    """Daily deviation of long return minus short return over the signal window."""
    x = m.ret[i, d - LOOKBACK:d - 1] - m.ret[j, d - LOOKBACK:d - 1]
    return float(x[np.isfinite(x)].std(ddof=1))


def first_breach(lim, equity, high, day_open, day_high):
    """First hour-end at which a limit is broken, and the most severe limit broken then."""
    for h, e in enumerate(equity):
        high, day_high = max(high, e), max(day_high, e)
        if 1 - e / high >= lim.total:
            return "total limit", h
        if 1 - e / day_open >= lim.daily:
            return "daily limit", h
        if 1 - e / day_high >= lim.intraday:
            return "intraday limit", h
    return None, None


def pair_day_apy(m, pos, d, cfg):
    """Day's realised funding on equal notional legs, annualised: the app's APY measure."""
    s = slice(d * 24, (d + 1) * 24)
    net = np.nansum(m.f[pos["short"], s]) - np.nansum(m.f[pos["long"], s])
    return net * 36500 * (3 / 24 if cfg.as_coded else 1)


def accrue(m, pos, d, h0=0, h1=24):
    """Funding and price P&L for hours h0 to h1 of day d, plus hour by hour: worst-case P&L and maintenance margin
    (long at the hour's low, short at the hour's high), and P&L marked at the end of the hour."""
    h, n = slice(d * 24 + h0, d * 24 + h1), h1 - h0
    out, path, mm, marks, ok = {}, np.zeros(n), np.zeros(n), np.zeros(n), True
    price = 0.0
    for k, sgn in (("long", 1), ("short", -1)):
        i, u = pos[k], pos[k + "_units"]
        p0, p1 = px_at(m, i, d, h0), px_at(m, i, d + h1 // 24, h1 % 24)
        hr = m.hourly(i)
        if hr is None:
            ok = False
            px = np.linspace(p0, p1, n + 1)[1:]
            bad = np.full(n, min(p0, p1) if sgn > 0 else max(p0, p1))
        else:
            nxt = hr[0, d * 24 + h0 + 1:d * 24 + h1 + 1]
            px = np.where(np.isfinite(nxt), nxt, p1)
            bad = hr[2 if sgn > 0 else 1, h]
            bad = np.where(np.isfinite(bad), bad, p0)
        paid = -sgn * u * np.nan_to_num(m.f[i, h]) * px
        out[k] = float(paid.sum())
        path += sgn * u * (bad - p0) + np.r_[0, np.cumsum(paid)[:-1]]   # mark plus funding received so far today
        marks += sgn * u * (np.r_[px[:-1], p1] - p0) + np.cumsum(paid)
        mm += u * bad / (2 * m.maxlev[i])
        price += sgn * u * (p1 - p0)
    return out["long"], out["short"], float(price), path, mm, marks, ok


def stats(res):
    e = np.array([res["cfg"].start_equity] + [r["equity"] for r in res["daily"]])
    r = np.array([x["ret"] for x in res["daily"]])
    T = res["trades"]
    n = len(r)
    net = [t["funding"] + t["price"] - t["fees"] for t in T]
    return dict(final=e[-1], pnl=e[-1] - e[0], ret=e[-1] / e[0] - 1,
                ann=(e[-1] / e[0]) ** (365 / n) - 1, funding=sum(t["funding"] for t in T),
                price=sum(t["price"] for t in T), fees=sum(t["fees"] for t in T),
                mdd=float((e / np.maximum.accumulate(e) - 1).min()), vol=r.std() * 365**0.5,
                sharpe=r.mean() / r.std() * 365**0.5 if r.std() else 0.0,
                avg_funding_apy=float(np.mean([x["funding_apy"] for x in res["daily"] if x["equity_start"] > 0])),
                trades=len(T), wins=sum(x > 0 for x in net), liquidations=sum(t["reason"] == "liquidated" for t in T),
                days_in=sum(x["long"] is not None for x in res["daily"]))


def variant(cfg, **kw):
    return replace(cfg, **kw)
