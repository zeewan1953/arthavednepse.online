import sqlite3, ssl, urllib.request, json, re

ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE

con = sqlite3.connect("data/chart.db")
cur = con.cursor()
print("chart.db symbols:", cur.execute("SELECT COUNT(*) FROM symbols").fetchone())
print("chart.db ohlcv_daily distinct:", cur.execute("SELECT COUNT(DISTINCT symbol) FROM ohlcv_daily").fetchone())
syms = [r[0] for r in cur.execute("SELECT symbol, name FROM symbols ORDER BY symbol LIMIT 5").fetchall()]
print(" sample symbols:", syms)
sql_syms = {r[0].upper() for r in cur.execute("SELECT symbol FROM symbols").fetchall()}
con.close()

# local live
req = urllib.request.Request("http://127.0.0.1:3107/api/live", headers={"User-Agent": "Mozilla/5.0"})
with urllib.request.urlopen(req, timeout=20) as r:
    live = json.loads(r.read().decode())
live_syms = {x["symbol"].upper() for x in (live.get("data") or [])}
print("live:", len(live_syms))
missing = sorted(sql_syms - live_syms)
print("in chart DB but NOT in live:", len(missing), missing[:30])
extra = sorted(live_syms - sql_syms)
print("in live but NOT chart DB:", len(extra), extra[:20])

# ShareHub sitemap with no-verify (public page)
try:
    req = urllib.request.Request("https://sharehub.com.np/sitemap/company.xml", headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=25, context=ctx) as r:
        xml = r.read().decode("utf-8", "ignore")
    s = sorted(set(re.findall(r"/company/([A-Za-z0-9]+)", xml)))
    print("ShareHub sitemap:", len(s))
    print("  sitemap not in live:", len(set(x.upper() for x in s) - live_syms))
except Exception as e:
    print("sitemap err:", e)

# historical DB distinct
try:
    con = sqlite3.connect("data/historical_market.db")
    cur = con.cursor()
    tbls = [r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()]
    print("historical tables:", tbls)
    for t in tbls:
        if "symbol" in t or "stock" in t or "price" in t:
            try:
                print(" ", t, cur.execute(f"SELECT COUNT(*) FROM {t}").fetchone())
            except Exception as e:
                print(" ", t, e)
    con.close()
except Exception as e:
    print("hist err:", e)
