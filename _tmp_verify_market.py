import json, urllib.request, collections, time

def get(url, timeout=60):
    t0 = time.time()
    with urllib.request.urlopen(url, timeout=timeout) as r:
        data = json.loads(r.read().decode())
    return data, time.time() - t0

d, dt = get("http://127.0.0.1:3107/api/market-all")
rows = d.get("data") or []
print(f"market-all cold: {dt:.2f}s total={d.get('total')} liveCount={d.get('liveCount')} rows={len(rows)} source={d.get('source')}")
c = collections.Counter(r.get("status") for r in rows)
print(" status:", dict(c))
k = collections.Counter(r.get("kind") for r in rows)
print(" kind:", dict(k))
live_syms = [r["symbol"] for r in rows if r.get("status") == "live"][:8]
stored_syms = [(r["symbol"], r.get("ltp"), r.get("closeDate")) for r in rows if r.get("status") == "stored"][:8]
listed_syms = [r["symbol"] for r in rows if r.get("status") == "listed"][:8]
print(" live sample:", live_syms)
print(" stored sample:", stored_syms)
print(" listed-only sample:", listed_syms)
# known missing before: ACLBSLP, AIL, AXIS, BBBL
for sym in ["NABIL", "ADBL", "ACLBSLP", "AIL", "AXIS", "BBBL"]:
    hit = [r for r in rows if r["symbol"] == sym]
    print(f"  {sym}:", hit[0] if hit else "MISSING")

d2, dt2 = get("http://127.0.0.1:3107/api/market-all")
print(f"market-all warm: {dt2:.2f}s total={d2.get('total')}")

live, _ = get("http://127.0.0.1:3107/api/live")
print("api/live count:", live.get("count"), "source:", live.get("source"))
