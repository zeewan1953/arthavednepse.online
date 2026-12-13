import json, urllib.request, collections

def get(url, headers=None, timeout=25):
    req = urllib.request.Request(url, headers=headers or {"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read().decode())
    except Exception as e:
        return 0, {"_err": str(e)}

# 1) MeroLagani correct endpoint (what app uses)
st, m = get("https://merolagani.com/handlers/webrequesthandler.ashx?type=market_summary",
            {"Accept": "application/json", "Referer": "https://merolagani.com/MarketSummary.aspx"})
print("MERO status", st)
if isinstance(m, dict) and m.get("stock"):
    det = m["stock"]["detail"]
    print("  stock.detail:", len(det), "date:", m["stock"].get("date"), "mt:", m.get("mt"))
    print("  overall:", m.get("overall"))
    print("  turnover.detail:", len((m.get("turnover") or {}).get("detail") or []))
    print("  lp>0:", sum(1 for s in det if s.get("lp", 0) > 0), "q>0:", sum(1 for s in det if s.get("q", 0) > 0))
    print("  sample:", det[:2])
else:
    print("  raw:", str(m)[:400])

# 2) Local DB rows vs NEPSE listed count
st, live = get("http://127.0.0.1:3107/api/live")
rows = live.get("data") or []
local_syms = {r.get("symbol") for r in rows}
print("LOCAL rows:", len(rows), "unique:", len(local_syms))

# 3) NEPSE direct security list via app? try public endpoints used by @rumess/nepse-api
for url, hdrs in [
    ("https://nepseapi.com/api/noticesecurities", {}),
    ("https://api.nps.gov.np/api/noticesecurities", {}),
]:
    st2, sec = get(url, hdrs)
    if isinstance(sec, list) and sec:
        print("NEPSE", url, st2, "total:", len(sec))
        active = [s for s in sec if (s.get("activeStatus") == "A")]
        print("  active:", len(active))
        syms = {(s.get("symbol") or "").upper() for s in active}
        missing = sorted(syms - {s.upper() for s in local_syms if s})
        print("  missing from live (not in Mero today):", len(missing), missing[:20])
        break
    else:
        print("NEPSE", url, st2, str(sec)[:200])
