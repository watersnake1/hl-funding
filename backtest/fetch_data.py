"""Download everything the backtest needs from Hyperliquid's public info API.

Resumable: one gzipped JSON file per coin, existing files are skipped.
Stays under the documented limit of 1200 request-weight per minute per IP
(fundingHistory costs 20 + 1 per 20 rows, candleSnapshot 20 + 1 per 60 rows).

  python3 fetch_data.py                 daily candles + hourly funding, all perps
  python3 fetch_data.py hourly BTC ETH  hourly candles for the named coins
  python3 fetch_data.py spot            hourly spot candles for coins that also have a perp (data/spot/)
  python3 fetch_data.py update          extend existing files to the end date in data/window.json
"""
import datetime as dt, gzip, json, math, sys, time, urllib.error, urllib.request
from pathlib import Path

RAW = Path(__file__).parent / "data" / "raw"
H, D = 3_600_000, 86_400_000
WINDOW = json.loads((RAW.parent / "window.json").read_text())           # "end" is the midnight after the last day
END = int(dt.datetime.fromisoformat(WINDOW["end"]).replace(tzinfo=dt.UTC).timestamp() * 1000)
START = END - 210 * D                                                   # 180d + 30d signal lookback
BUDGET = 850 / 60  # weight per second


def post(body, rows_hint):
    for attempt in range(10):
        try:
            req = urllib.request.Request("https://api.hyperliquid.xyz/info", json.dumps(body).encode(),
                                         {"Content-Type": "application/json"})
            t0 = time.time()
            out = json.load(urllib.request.urlopen(req, timeout=40))
            weight = 20 + math.ceil(len(out) / rows_hint)
            time.sleep(max(0, weight / BUDGET - (time.time() - t0)))
            return out
        except urllib.error.HTTPError as e:
            if e.code != 429 and e.code < 500:
                raise
            time.sleep(10 * (attempt + 1))
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            time.sleep(5 * (attempt + 1))
    raise RuntimeError(f"gave up on {body}")


def candles(coin, interval, start, end):
    return post({"type": "candleSnapshot",
                 "req": {"coin": coin, "interval": interval, "startTime": start, "endTime": end}}, 60)


def funding(coin, start, end):
    out, cur = [], start
    while cur <= end:
        page = post({"type": "fundingHistory", "coin": coin, "startTime": cur, "endTime": end}, 20)
        out += [[r["time"], r["fundingRate"]] for r in page]
        if len(page) < 500:
            break
        cur = page[-1]["time"] + 1
    return out


def save(path, obj):
    tmp = path.with_suffix(".tmp")
    with gzip.open(tmp, "wt") as f:
        json.dump(obj, f)
    tmp.rename(path)


def merge(old, new):
    """Rows keyed by time. New ones win: the last candle on file was still open when it was fetched."""
    return [v for _, v in sorted({r[0]: r for r in [*old, *new]}.items())]


def update():
    """Fetch only what is missing since each file's last candle. Resumable: a file already at END is skipped."""
    save(RAW / "meta.json.gz", post({"type": "metaAndAssetCtxs"}, 20))
    meta = json.load(gzip.open(RAW / "meta.json.gz"))[0]["universe"]
    for i, a in enumerate(meta):
        c, p = a["name"], RAW / f"{a['name']}.json.gz"
        old = json.load(gzip.open(p)) if p.exists() else {"candles": [], "funding": []}
        if old.get("to") == END:
            continue
        gone = bool(a.get("isDelisted"))
        if not (gone and old.get("delisted") and p.exists()):   # a coin already delisted has nothing new
            last = old["candles"][-1][0] if old["candles"] else START
            k = [[x["t"], x["o"], x["h"], x["l"], x["c"], x["v"]] for x in candles(c, "1d", last, END)]
            old["candles"] = merge(old["candles"], k)
            paid = old["funding"][-1][0] + 1 if old["funding"] else START
            if old["candles"]:
                old["funding"] = merge(old["funding"], funding(c, paid, END + 60_000))
        save(p, {"coin": c, "maxLeverage": a["maxLeverage"], "delisted": gone, "candles": old["candles"], "funding": old["funding"], "to": END})
        print(f"{i + 1}/{len(meta)} {c} candles={len(old['candles'])} funding={len(old['funding'])}", flush=True)
    for p in sorted(RAW.glob("*.1h.json.gz")):
        old = json.load(gzip.open(p))
        c = p.name.removesuffix(".1h.json.gz")
        if old and old[-1][0] < END:
            k = [[x["t"], x["o"], x["h"], x["l"], x["c"]] for x in candles(c, "1h", old[-1][0], END + H)]
            if len(k) > 1:
                save(p, merge(old, k))
                print(c, "hourly +", len(k) - 1, flush=True)
    print("DONE", flush=True)


# Hyperliquid's own spot markets liquid enough to hedge a perp with (perp coin: spot market id), checked 2026-12-21.
SPOT = {"BTC": "@142", "ETH": "@151", "SOL": "@156", "HYPE": "@107", "ZEC": "@272"}


def spot():
    out = RAW.parent / "spot"
    out.mkdir(exist_ok=True)
    for c, market in SPOT.items():
        k = candles(market, "1h", END - 181 * D, END + H)
        save(out / f"{c}.1h.json.gz", [[x["t"], x["o"], x["h"], x["l"], x["c"], x["v"]] for x in k])
        print(c, len(k), flush=True)


def main():
    if sys.argv[1:] == ["spot"]:
        return spot()
    RAW.mkdir(parents=True, exist_ok=True)
    if sys.argv[1:] == ["update"]:
        return update()
    if len(sys.argv) > 2 and sys.argv[1] == "hourly":
        for c in sys.argv[2:]:
            p = RAW / f"{c}.1h.json.gz"
            if not p.exists():
                k = candles(c, "1h", END - 181 * D, END + H)
                save(p, [[x["t"], x["o"], x["h"], x["l"], x["c"]] for x in k])
                print(c, len(k), flush=True)
        return
    mp = RAW / "meta.json.gz"
    if not mp.exists():
        save(mp, post({"type": "metaAndAssetCtxs"}, 20))
    meta = json.load(gzip.open(mp))[0]["universe"]
    for i, a in enumerate(meta):
        c = a["name"]
        p = RAW / f"{c}.json.gz"
        if p.exists():
            continue
        k = candles(c, "1d", START, END)  # includes the candle opening at END: its open is the final exit price
        k = [[x["t"], x["o"], x["h"], x["l"], x["c"], x["v"]] for x in k]
        f = funding(c, START, END + 60_000) if k else []
        save(p, {"coin": c, "maxLeverage": a["maxLeverage"], "delisted": bool(a.get("isDelisted")),
                 "candles": k, "funding": f})
        print(f"{i + 1}/{len(meta)} {c} candles={len(k)} funding={len(f)}", flush=True)
    print("DONE", flush=True)


main()
