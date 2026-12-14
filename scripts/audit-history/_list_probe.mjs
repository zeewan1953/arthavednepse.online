const base = "http://127.0.0.1:3121";
const lr = await fetch(base + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "041008", password: "1953" }), redirect: "manual" });
const cookie = lr.headers.get("set-cookie")?.split(";")[0] || "";
for (const path of ["/api/ai-analysis/suggest", "/api/ai-analysis/suggest?q=", "/api/ai-analysis/suggest?q=NAB"]) {
  const t0 = Date.now();
  const r = await fetch(base + path, { headers: { cookie } });
  const text = await r.text();
  console.log(path, "status", r.status, "ms", Date.now() - t0, "len", text.length);
  try { const j = JSON.parse(text); console.log("  data len", j.data?.length, "first", JSON.stringify(j.data?.[0]), "exact", j.exact); }
  catch { console.log("  head", text.slice(0, 200)); }
}
