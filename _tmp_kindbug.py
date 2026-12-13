import json, urllib.request, sqlite3
req = urllib.request.Request("http://127.0.0.1:3107/api/market-all")
rows = json.loads(urllib.request.urlopen(req, timeout=30).read().decode()).get("data") or []
print("rows:", len(rows))
extra = [r for r in rows if r["status"] == "live"]
print("live rows:", len(extra))
# chart DB kinds for live symbols
con = sqlite3.connect("data/chart.db")
kindmap = {str(a).upper(): b for a, b in con.execute("SELECT symbol, kind FROM symbols").fetchall()}
from collections import Counter
print("live kind in chart DB:", Counter(kindmap.get(r["symbol"].upper(), "NOT_IN_CHART") for r in rows if r["status"] == "live"))
print("all kind in chart DB:", Counter(kindmap.get(r["symbol"].upper(), "NOT_IN_CHART") for r in rows))
# duplicates?
syms = [r["symbol"] for r in rows]
print("unique:", len(set(syms)), "dups:", len(syms) - len(set(syms)))
dup = [s for s in syms if syms.count(s) > 1][:10]
print(" dup sample:", dup)
con.close()
# NEPSE live may include debentures/MF traded today; those get kind stock in our merge.
mismatch = [(r["symbol"], kindmap.get(r["symbol"].upper())) for r in rows if r["status"] == "live" and kindmap.get(r["symbol"].upper()) not in (None, "stock")]
print("live non-stock in chart DB:", len(mismatch), mismatch[:15])
unknown = [r["symbol"] for r in rows if r["symbol"].upper() not in kindmap]
print("not in chart DB at all:", len(unknown), unknown[:15])
