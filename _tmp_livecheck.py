import json, urllib.request

def get(url, timeout=20):
    try:
        with urllib.request.urlopen(url, timeout=timeout) as r:
            return json.loads(r.read().decode())
    except Exception as e:
        return {"_err": str(e)}

d = get("http://127.0.0.1:3107/api/live")
rows = d.get("data") or []
print("LOCAL live: source=", d.get("source"), "count=", d.get("count"), "rows=", len(rows))
if rows:
    for r in rows[:3]:
        print({k: r.get(k) for k in ("symbol","lastTradedPrice","percentageChange","totalTradeQuantity","totalTradeValue","previousClose","openPrice")})
    print("ltp0=", sum(1 for r in rows if not r.get("lastTradedPrice")),
          "qty0=", sum(1 for r in rows if not r.get("totalTradeQuantity")),
          "pct0=", sum(1 for r in rows if not r.get("percentageChange")))
    print("symbols:", [r.get("symbol") for r in rows[:12]])
else:
    print("err:", d.get("_err") or d.get("error"))

# MeroLagani public summary directly (same source live-sync uses)
for url in [
    "https://merolagani.com/api/MarketSummary/",
    "https://merolagani.com/api/MarketSummaryGetData",
]:
    m = get(url)
    det = ((m.get("stock") or {}).get("detail")) or []
    print("MERO", url, "detail:", len(det))
    if det:
        print("  first:", det[0])
        print("  sample keys:", list(det[0].keys()))
