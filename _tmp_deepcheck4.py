import sqlite3, json, urllib.request

def cols(con, t):
    return [r[1] for r in con.execute(f"PRAGMA table_info({t})")]

con = sqlite3.connect("data/chart.db")
print("chart symbols cols:", cols(con, "symbols"))
print("chart ohlcv_daily cols:", cols(con, "ohlcv_daily"))
rows = con.execute("SELECT * FROM symbols LIMIT 3").fetchall()
print(" chart symbols sample:", rows)
# latest bar per symbol
try:
    n = con.execute("SELECT COUNT(DISTINCT symbol) FROM ohlcv_daily").fetchone()[0]
    print(" ohlcv distinct:", n)
    mx = con.execute("SELECT MAX(trade_date) FROM ohlcv_daily").fetchone()[0]
    print(" ohlcv max date:", mx)
except Exception as e:
    print(" ohlcv err", e)
chart_syms = {str(r[0]).upper() for r in con.execute("SELECT symbol FROM symbols").fetchall()}
con.close()

con = sqlite3.connect("data/historical_market.db")
print("hist symbols cols:", cols(con, "symbols"))
print(" hist sample:", con.execute("SELECT * FROM symbols LIMIT 3").fetchall())
try:
    print(" hist symbols count:", con.execute("SELECT COUNT(*) FROM symbols").fetchone())
    # columns maybe symbol,name...
    for r in con.execute("SELECT * FROM symbols LIMIT 2"):
        print("  row:", r)
except Exception as e:
    print(e)
hist_syms = set()
try:
    sym_col = cols(con, "symbols")[0]
    hist_syms = {str(r[0]).upper() for r in con.execute(f"SELECT {sym_col} FROM symbols").fetchall()}
except Exception as e:
    print("hist sym err", e)
con.close()

req = urllib.request.Request("http://127.0.0.1:3107/api/live", headers={"User-Agent": "Mozilla/5.0"})
live = json.loads(urllib.request.urlopen(req, timeout=20).read().decode())
live_syms = {x["symbol"].upper() for x in (live.get("data") or [])}
print("live:", len(live_syms))
print("hist not live:", len(hist_syms - live_syms), sorted(hist_syms - live_syms)[:15])
print("chart not live:", len(chart_syms - live_syms))
print("overlap hist∩chart:", len(hist_syms & chart_syms))
# weird chart syms
weird = [s for s in chart_syms if " " in s or "INDEX" in s]
print("chart weird (space/index):", len(weird), weird[:15])
digit = [s for s in chart_syms if any(c.isdigit() for c in s)]
print("chart with digit:", len(digit), digit[:15])
