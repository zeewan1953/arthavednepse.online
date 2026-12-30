import fs from "node:fs";
const SECRET = process.env.CRON_SECRET || "";
const URL = "https://www.arthavednepse.online/api/admin/chart/sync-verified";
const rows = JSON.parse(fs.readFileSync("scripts/_nepse-rows.json", "utf8"));
// group by symbol
let done = new Set();
try { done = new Set(JSON.parse(fs.readFileSync("scripts/_sync-done.json", "utf8"))); } catch {}
const bySym = new Map();
for (const r of rows) {
  if (!bySym.has(r.symbol)) bySym.set(r.symbol, []);
  bySym.get(r.symbol).push({
    symbol: r.symbol,
    tradeDate: r.date,
    open: r.o, high: r.h, low: r.l, close: r.c,
    prevClose: null, volume: r.v, turnover: null, trades: null,
    source: "nepse-verified", status: "ok",
  });
}
const totals = { inserted: 0, updated: 0, skipped: 0, failed: 0, batches: 0, failures: [] };
for (const [sym, rs] of bySym) {
  if (done.has(sym)) { console.log(sym, "SKIP (already done)"); continue; }
  // batch in chunks of 500 (batched SQL = 2 subrequests per batch)
  let symFailed = false;
  for (let i = 0; i < rs.length; i += 200) {
    const chunk = rs.slice(i, i + 200);
    let res, text;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        res = await fetch(URL, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": `Bearer ${SECRET}` },
          body: JSON.stringify({ rows: chunk }),
        });
        text = await res.text();
        if (res.ok) break;
      } catch (e) {
        text = String(e);
      }
      if (attempt < 2) await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    }
    let j;
    try { j = JSON.parse(text); } catch {
      console.error(sym, "NON-JSON", res.status, text.slice(0,200));
      totals.failed += chunk.length;
      totals.failures.push({ symbol: sym, error: `non-json ${res.status}: ${text.slice(0,100)}` });
      continue;
    }
    if (!res.ok) {
      console.error(sym, "HTTP", res.status, j);
      totals.failed += chunk.length;
      totals.failures.push({ symbol: sym, error: j.error || res.status });
      symFailed = true;
      continue;
    }
    if (j.failed > 0) symFailed = true;
    totals.inserted += j.inserted || 0;
    totals.updated += j.updated || 0;
    totals.skipped += j.skipped || 0;
    totals.failed += j.failed || 0;
    if (j.failures) totals.failures.push(...j.failures);
    totals.batches++;
  }
  console.log(sym, "done", symFailed ? "(had failures)" : "");
  if (!symFailed) {
    done.add(sym);
    fs.writeFileSync("scripts/_sync-done.json", JSON.stringify([...done]));
  }
}
fs.writeFileSync("scripts/_sync-totals.json", JSON.stringify(totals, null, 2));
console.log("TOTALS:", JSON.stringify({ inserted: totals.inserted, updated: totals.updated, skipped: totals.skipped, failed: totals.failed, batches: totals.batches }));
process.exit(0);
