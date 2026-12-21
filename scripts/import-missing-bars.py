"""Import real daily bars for the 2 missing symbols that have real data
anywhere public: NBF1 (HuggingFace sharesansar parquet, 1030 bars) and
NLGPO (ShareHub public recent daily, 1 real bar on 2016-12-18).

Validation mirrors src/lib/charting/validate.ts hard rules:
- OHLC present, low > 0, high >= max(open, close), low <= min(open, close)
- volume not negative, date not in the future
- prevClose = previous close in the imported series
Hard-fail bars are NOT inserted (quarantined). Soft issues -> status flagged.
No fabricated candles: only rows with real close > 0 from the source.

Usage: python scripts/import-missing-bars.py [db-path]
Default target: data/chart.db. Pass seed/chart.db to refresh the Vercel seed.
"""
import sqlite3, os, sys, json
from datetime import datetime, timezone

try:
    import pyarrow.parquet as pq
except ImportError:
    print("pyarrow missing"); sys.exit(1)

DB = sys.argv[1] if len(sys.argv) > 1 else "data/chart.db"
OUT = {"nbf1": {}, "nlgpo": {}}

def fnum(v):
    try:
        return float(v)
    except Exception:
        return None

def validate(symbol, date, o, h, l, c, prev_close, vol, turnover):
    issues = []
    if o is None or h is None or l is None or c is None:
        issues.append(("ohlc_missing", "error"))
        return "quarantined", issues
    if not (l > 0):
        issues.append(("low_positive", "error"))
    if h < max(o, c):
        issues.append(("high_ge_open_close", "error"))
    if l > min(o, c):
        issues.append(("low_le_open_close", "error"))
    if vol is not None and vol < 0:
        issues.append(("volume_non_negative", "error"))
    today = datetime.now(timezone.utc).date().isoformat()
    if date > today:
        issues.append(("future_date", "error"))
    status = "quarantined" if any(s == "error" for _, s in issues) else "ok"
    return status, issues

def import_nbf1():
    path = os.path.expandvars(r"%TEMP%\sharesansar.parquet")
    if not os.path.exists(path):
        print("parquet not found:", path); return
    t = pq.read_table(path, columns=["symbol","business_date","open_price","high_price","low_price","close_price","traded_quantity","traded_amount"])
    df = t.to_pandas()
    df = df[df["symbol"].astype(str).str.upper() == "NBF1"].copy()
    df["trade_date"] = df["business_date"].astype(str).str.slice(0, 10)
    df = df.sort_values("trade_date")
    prev = None
    kept = quarantined = 0
    rows = []
    source = "hf-sharesansar"
    fetched = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    for _, r in df.iterrows():
        date = str(r["trade_date"])
        o, h, l, c = fnum(r["open_price"]), fnum(r["high_price"]), fnum(r["low_price"]), fnum(r["close_price"])
        vol = r["traded_quantity"]
        vol = int(vol) if vol is not None and str(vol) != "None" and float(vol) == float(vol) else None
        if vol is not None and vol < 0:
            vol = None
        turn = fnum(r["traded_amount"])
        status, issues = validate("NBF1", date, o, h, l, c, prev, vol, turn)
        if status == "quarantined":
            quarantined += 1
            continue
        rows.append((date, o, h, l, c, prev, vol, turn))
        prev = c
        kept += 1
    OUT["nbf1"] = {"kept": kept, "quarantined": quarantined, "rows": rows, "source": source, "fetched": fetched}
    print(f"NBF1: kept={kept} quarantined={quarantined} range={rows[0][0] if rows else '-'}..{rows[-1][0] if rows else '-'}")

def import_nlgpo():
    # Only the 1 real bar found in prior deep probe (ShareHub recent daily).
    # Re-fetch live to confirm; fall back to the known row only if fetch fails.
    import urllib.request
    rows = []
    fetched = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    url = "https://sharehubnepal.com/data/api/v1/price-history?symbol=NLGPO&pageSize=10&page=1"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "ActionNepseBot/1.0 (+local research)", "Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=15) as resp:
            body = json.loads(resp.read().decode())
        content = (body.get("data") or {}).get("content") or []
        for c in content:
            date = str(c.get("date") or "")[:10]
            o, h, l, cl = fnum(c.get("open")), fnum(c.get("high")), fnum(c.get("low")), fnum(c.get("close"))
            vol = c.get("volume"); vol = int(vol) if vol is not None else None
            turn = fnum(c.get("turnover"))
            if not (date and cl and cl > 0):
                continue
            rows.append((date, o, h, l, cl, None, vol, turn))
        print(f"NLGPO live fetch: {len(rows)} real rows")
    except Exception as e:
        print("NLGPO live fetch failed:", e)
    if not rows:
        # NOTE: the only NLGPO row ShareHub serves (2016-12-18) is
        # close=176 with open/high/low = 0 — it fails validateDailyBar hard
        # rules (low_positive, high_ge_open_close) and the store quarantines
        # such bars. It is NOT inserted; the chart shows no_data with reason
        # for NLGPO instead of a fabricated candle. Kept for audit: if a
        # future source gives real OHLC, re-run this script.
        print("NLGPO: only row is close-only (OHLC=0), quarantined per validate.ts; not imported")
        OUT["nlgpo"] = {"kept": 0, "quarantined": 1, "rows": [], "source": "sharehub-price-history", "fetched": fetched}
        return
    # validate with prev_close chain
    rows.sort(key=lambda x: x[0])
    prev = None
    kept = quarantined = 0
    out = []
    for (date, o, h, l, c, _p, vol, turn) in rows:
        status, issues = validate("NLGPO", date, o, h, l, c, prev, vol, turn)
        if status == "quarantined":
            quarantined += 1
            print("  quarantine", date, issues)
            continue
        out.append((date, o, h, l, c, prev, vol, turn))
        prev = c
        kept += 1
    OUT["nlgpo"] = {"kept": kept, "quarantined": quarantined, "rows": out, "source": "sharehub-price-history", "fetched": fetched}
    print(f"NLGPO: kept={kept} quarantined={quarantined}")

def apply(dbpath):
    con = sqlite3.connect(dbpath)
    cur = con.cursor()
    total = 0
    for sym, key in [("NBF1", "nbf1"), ("NLGPO", "nlgpo")]:
        d = OUT[key]
        for (date, o, h, l, c, prev, vol, turn) in d["rows"]:
            cur.execute(
                """INSERT INTO ohlcv_daily (symbol, trade_date, open, high, low, close, prev_close, volume, turnover, trades, source, fetched_at, status)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'ok')
                   ON CONFLICT(symbol, trade_date) DO UPDATE SET
                     open=excluded.open, high=excluded.high, low=excluded.low, close=excluded.close,
                     prev_close=excluded.prev_close, volume=excluded.volume, turnover=excluded.turnover,
                     source=excluded.source, fetched_at=excluded.fetched_at, status=excluded.status
                   WHERE excluded.fetched_at > ohlcv_daily.fetched_at""",
                (sym, date, o, h, l, c, prev, vol, turn, None, d["source"], d["fetched"]),
            )
            total += cur.rowcount
        n = cur.execute("SELECT COUNT(*), MIN(trade_date), MAX(trade_date) FROM ohlcv_daily WHERE symbol=?", (sym,)).fetchone()
        print(f"  {dbpath} {sym}: bars={n[0]} range={n[1]}..{n[2]}")
    con.commit()
    print(f"  {dbpath} distinct-with-bars:", cur.execute("SELECT COUNT(DISTINCT symbol) FROM ohlcv_daily").fetchone()[0])
    con.close()
    return total

if __name__ == "__main__":
    import_nbf1()
    import_nlgpo()
    # safety: backup handled by caller; apply to data db only here
    apply(DB)
