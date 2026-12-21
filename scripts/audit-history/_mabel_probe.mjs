const base = "http://127.0.0.1:3121";
const lr = await fetch(base + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "041008", password: "1953" }), redirect: "manual" });
const cookie = lr.headers.get("set-cookie")?.split(";")[0] || "";
console.log("login", lr.status);
const t0 = Date.now();
try {
  const r = await fetch(base + "/api/trade-plan/MABEL", { headers: { cookie }, signal: AbortSignal.timeout(90000) });
  const text = await r.text();
  console.log("trade-plan MABEL status", r.status, "ms", Date.now() - t0, "len", text.length);
  try { const j = JSON.parse(text); console.log("plan status", j.plan?.status, "symbol", j.plan?.symbol, "has nepali", !!j.nepaliText, "has synthesis", !!j.synthesis, "error", j.error); }
  catch { console.log("body head:", text.slice(0, 300)); }
} catch (e) { console.log("FETCH FAIL ms", Date.now() - t0, e.name, e.message); }
// also check suggest + chart bar availability for MABEL
const u = `${base}/api/chart/udf/history?symbol=MABEL&resolution=1D&countback=4000&adjust=unadj`;
const hr = await fetch(u, { headers: { cookie } });
const hb = await hr.json().catch(() => null);
console.log("MABEL chart", hb?.s, "n", hb?.t?.length, "first", hb?.t?.[0] ? new Date(hb.t[0]*1000).toISOString().slice(0,10) : null, "last", hb?.t?.length ? new Date(hb.t[hb.t.length-1]*1000).toISOString().slice(0,10) : null, hb?.errmsg || "");
