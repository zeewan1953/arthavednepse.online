import json, urllib.request, collections

def get(url, timeout=60):
    with urllib.request.urlopen(url, timeout=timeout) as r:
        return json.loads(r.read().decode())

d = get("http://127.0.0.1:3107/api/market-all")
rows = d.get("data") or []
print("shownCount:", d.get("shownCount"), "rows:", len(rows))
print("hiddenCount:", d.get("hiddenCount"), "hiddenByKind:", d.get("hiddenByKind"))
print("universeTotal:", d.get("universeTotal"), "total:", d.get("total"), "liveCount:", d.get("liveCount"))
print("status:", dict(collections.Counter(r.get("status") for r in rows)))
print("kind:", dict(collections.Counter(r.get("kind") for r in rows)))
novalue = [r["symbol"] for r in rows if r.get("ltp") in (None, 0)]
print("rows with no value in data:", len(novalue), novalue[:10])
for sym in ["AIL", "AXIS", "BBBL", "ACEDBL", "NABIL", "ACLBSLP"]:
    hit = [r for r in rows if r["symbol"] == sym]
    print(f"  {sym}:", "SHOWN " + str(hit[0].get("ltp")) + " " + str(hit[0].get("status")) if hit else "HIDDEN (no value)")
assert d.get("shownCount") == len(rows)
assert d.get("universeTotal") == d.get("shownCount") + d.get("hiddenCount")
assert len(novalue) == 0
print("ASSERT_OK shown+hidden=universe, data has only valued rows")
