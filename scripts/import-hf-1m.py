"""Download bars_1m parquet from HF dataset and load into data/darisir.db intraday_candles.

Session rule mirrors src/lib/db.ts isRealSessionMinute (NPT = UTC+5:45):
Mon-Fri 11:00-15:00 NPT only. Existing rows are never deleted; upsert follows
the app's rule (open keeps first, high=max, low=min, close=excluded, volume=max).
Run: python scripts/import-hf-1m.py [--dry]
"""
import io, sqlite3, sys, urllib.request
from datetime import datetime, timedelta, timezone
from decimal import Decimal

HF = "https://huggingface.co/api/datasets/AnkitSanjyal/nepse-market-data/tree/main/bars_1m?recursive=true"
RES = "https://huggingface.co/datasets/AnkitSanjyal/nepse-market-data/resolve/main"
NPT_OFF = timedelta(hours=5, minutes=45)
DRY = "--dry" in sys.argv

def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    return urllib.request.urlopen(req, timeout=120).read()

def real_session(ts_sec: int) -> bool:
    d = datetime.fromtimestamp(ts_sec, tz=timezone.utc) + NPT_OFF
    if d.weekday() >= 5:  # Sat=5, Sun=6
        return False
    mins = d.hour * 60 + d.minute
    return 11 * 60 <= mins < 15 * 60

def wall_to_epoch_naive_npt(dt) -> int:
    # HF bar_ts is a NAIVE NPT wall-clock time (e.g. 2026-12-11 12:18).
    # Convert wall time -> epoch seconds (UTC) by subtracting the offset.
    return int((dt.replace(tzinfo=timezone.utc) - NPT_OFF).timestamp())

def main():
    tree = __import__("json").loads(fetch(HF))
    files = sorted(f["path"] for f in tree if f["type"] == "file" and f["path"].endswith("part-0.parquet"))
    dates = sorted(f.split("business_date=")[1].split("/")[0] for f in files)
    print("HF bars_1m dates:", dates[0], "..", dates[-1], "files:", len(files))
    import pyarrow.parquet as pq
    conn = sqlite3.connect("data/darisir.db")
    conn.execute("PRAGMA busy_timeout=10000")
    total_ins = total_skip = 0
    for f in files:
        data = fetch(f"{RES}/{f}")
        t = pq.ParquetFile(io.BytesIO(data)).read()
        rows = t.to_pylist()
        out, skip = [], 0
        for r in rows:
            dt = r["bar_ts"]
            ts = wall_to_epoch_naive_npt(dt) if dt.tzinfo is None else int(dt.timestamp())
            if not real_session(ts):
                skip += 1
                continue
            out.append((str(r["symbol"]).upper(), ts, float(r["open"]), float(r["high"]),
                        float(r["low"]), float(r["close"]), float(r["volume"])))
        n0 = conn.execute("SELECT COUNT(*) FROM intraday_candles").fetchone()[0]
        n1n = conn.execute("SELECT COUNT(*) FROM intraday_candles WHERE ts>=? AND ts<?",
                            (min(r[1] for r in out) if out else 0, (max(r[1] for r in out) + 1) if out else 0)).fetchone()[0] if out else 0
        if not DRY and out:
            conn.executemany(
                """INSERT INTO intraday_candles(symbol, ts, open, high, low, close, volume)
                   VALUES (?,?,?,?,?,?,?)
                   ON CONFLICT(symbol, ts) DO UPDATE SET
                     high=max(intraday_candles.high, excluded.high),
                     low=min(intraday_candles.low, excluded.low),
                     close=excluded.close,
                     volume=max(intraday_candles.volume, excluded.volume)""",
                out,
            )
            conn.commit()
        total_ins += len(out); total_skip += skip
        print(f"{f.split('business_date=')[1].split('/')[0]}: hf_rows={len(rows)} session_ok={len(out)} skipped={skip} db_before_day={n1n} db_total={conn.execute('SELECT COUNT(*) FROM intraday_candles').fetchone()[0]}")
    print("total session rows processed:", total_ins, "skipped non-session:", total_skip, "dry:", DRY)
    print("db total now:", conn.execute("SELECT COUNT(*) FROM intraday_candles").fetchone()[0])
    print("dates:", conn.execute("SELECT date(ts,'unixepoch') dt, COUNT(*) n, COUNT(DISTINCT symbol) sym FROM intraday_candles GROUP BY dt ORDER BY dt").fetchall())
    conn.close()

if __name__ == "__main__":
    main()
