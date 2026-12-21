import json, urllib.request, sqlite3, pathlib, re

# Listed symbols from chart.db (history DB)
for dbp in ["data/chart.db", "../data/chart.db"]:
    if pathlib.Path(dbp).exists():
        con = sqlite3.connect(dbp)
        cur = con.cursor()
        try:
            n = cur.execute("SELECT COUNT(DISTINCT symbol) FROM daily_bars").fetchone()[0]
            print(dbp, "chart distinct symbols:", n)
        except Exception as e:
            print(dbp, "err", e)
            print(cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall())
        con.close()
        break

# main DB file?
import glob
for p in sorted(glob.glob("data/*.db"))[:20]:
    print("data db:", p, pathlib.Path(p).stat().st_size)

# ShareHub sitemap count (public, used before: 662)
try:
    req = urllib.request.Request("https://sharehub.com.np/sitemap/company.xml", headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=25) as r:
        xml = r.read().decode("utf-8", "ignore")
    syms = sorted(set(re.findall(r"/company/([A-Za-z0-9]+)", xml)))
    print("ShareHub sitemap symbols:", len(syms), syms[:10])
except Exception as e:
    print("sitemap err:", e)
