// Read-only permitted source check for the audit. GET only, no writes.
const UA = "AxtionNepseAgent/1.0 (market data research)";
async function timed(url, opts = {}) {
  const t = Date.now();
  try {
    const res = await fetch(url, { headers: { "user-agent": UA, ...(opts.headers || {}) }, signal: AbortSignal.timeout(15000) });
    const text = await res.text();
    return { url, status: res.status, ms: Date.now() - t, len: text.length, text };
  } catch (e) {
    return { url, status: 0, ms: Date.now() - t, error: String(e?.message ?? e) };
  }
}

const out = {};
// 1. MeroLagani market summary (existing permitted endpoint used by app)
{
  const r = await timed("https://merolagani.com/handlers/webrequesthandler.ashx?type=market_summary", { headers: { Referer: "https://merolagani.com/MarketSummary.aspx", Accept: "application/json" } });
  let sum = null;
  try {
    const j = JSON.parse(r.text);
    const detail = j.stock?.detail ?? [];
    const qSum = detail.reduce((a, s) => a + Number(s.q || 0), 0);
    const tSum = (j.turnover?.detail ?? []).reduce((a, s) => a + Number(s.t || 0), 0);
    sum = { rows: detail.length, sumQ: qSum, overallQ: j.overall?.q, sumT: Math.round(tSum * 100) / 100, overallT: j.overall?.t, date: j.overall?.d, mt: j.mt };
  } catch {}
  out.merolagani = { status: r.status, ms: r.ms, sum };
}
// 2. NepseTrading live market page (robots allows /)
{
  const r = await timed("https://nepsetrading.com/live-market");
  out.nepsetrading = { status: r.status, ms: r.ms, len: r.len, hasTable: /<table/i.test(r.text || "") };
}
// 3. robots.txt files
for (const [name, url] of [
  ["merolagani", "https://merolagani.com/robots.txt"],
  ["sharehub", "https://sharehubnepal.com/robots.txt"],
  ["nepalstock", "https://www.nepalstock.com.np/robots.txt"],
  ["nepsetrading", "https://nepsetrading.com/robots.txt"],
  ["nepsealpha", "https://nepsealpha.com/robots.txt"],
]) {
  const r = await timed(url);
  out["robots:" + name] = { status: r.status, ms: r.ms, head: (r.text || "").slice(0, 400) };
}
console.log(JSON.stringify(out, null, 2));
