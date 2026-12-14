const base = "http://127.0.0.1:3121";
const lr = await fetch(base + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "041008", password: "1953" }), redirect: "manual" });
const cookie = lr.headers.get("set-cookie")?.split(";")[0] || "";
console.log("login", lr.status, cookie ? "ok" : "no-cookie");
async function hist(sym, res, cb = 4000) {
  const u = `${base}/api/chart/udf/history?symbol=${encodeURIComponent(sym)}&resolution=${res}&countback=${cb}&adjust=unadj`;
  const r = await fetch(u, { headers: { cookie } });
  const b = await r.json().catch(() => null);
  if (!b || b.s !== "ok") return { sym, res, err: b?.errmsg || ("HTTP " + r.status) };
  const dates = b.t.map(t => new Date(t * 1000).toISOString().slice(0, 10));
  const dow = t => new Date(t * 1000).getUTCDay();
  const now = Math.floor(Date.now() / 1000);
  return {
    sym, res, n: b.t.length, first: dates[0], last: dates.slice(-3),
    sunBars: b.t.filter(t => dow(t) === 0).length,
    satBars: b.t.filter(t => dow(t) === 6).length,
    friOld: b.t.filter(t => dow(t) === 5 && new Date(t * 1000).toISOString().slice(0, 10) < "2026-04-06").length,
    future: b.t.filter(t => t > now + 86400).length,
    lastClose: b.c[b.c.length - 1],
  };
}
for (const s of ["SCB", "NABIL", "NICA", "UPPER", "SANIMA", "SHL"]) console.log(JSON.stringify(await hist(s, "1D")));
console.log(JSON.stringify(await hist("SCB", "1W", 800)));
console.log(JSON.stringify(await hist("SCB", "1M", 300)));
for (const s of ["AVU", "BSL", "ACEDBL"]) console.log(JSON.stringify(await hist(s, "1D")));
