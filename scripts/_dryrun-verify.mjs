import { Nepse } from "@rumess/nepse-api";
import fs from "node:fs";

const nepse = new Nepse();
const stats = await nepse.requestGETAPI("/api/nots/securityDailyTradeStat/58");
const symbols = Array.isArray(stats) ? stats.map(s => s.symbol).filter(Boolean) : [];
console.log("NEPSE symbols:", symbols.length);
fs.writeFileSync("scripts/_symbols.json", JSON.stringify(symbols));

// Helper: fetch NEPSE history for one symbol
async function nepseHistory(sym) {
  try {
    const st = stats.find(s => s.symbol === sym);
    const id = st?.securityId;
    if (!id) return [];
    const hist = await nepse.requestGETAPI(`/api/nots/market/security/price/${id}?size=2000&page=0`);
    const content = hist?.content ?? [];
    return content.map(c => ({
      date: c.businessDate,
      o: c.openPrice, h: c.highPrice, l: c.lowPrice, c: c.closePrice, v: c.totalTradedQuantity,
    }));
  } catch (e) {
    return [];
  }
}

// Helper: fetch app DB bars via production advanced route
async function appDbBars(sym) {
  try {
    const res = await fetch(`https://www.arthavednepse.online/api/chart/advanced?symbol=${encodeURIComponent(sym)}&resolution=D&from=0&to=9999999999`);
    if (!res.ok) return [];
    const j = await res.json();
    return (j.bars ?? []).map(b => {
      // convert ts (NPT midnight) to date string
      const d = new Date(b.t * 1000);
      const date = d.toLocaleDateString("en-CA", { timeZone: "Asia/Kathmandu" });
      return { date, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v };
    });
  } catch {
    return [];
  }
}

const results = { verified: 0, mismatch: 0, appOnly: 0, nepseOnly: 0, symbols: 0, details: [] };
const allNepseRows = [];
// Process first N symbols to keep runtime reasonable
const LIMIT = parseInt(process.argv[2] || "20", 10);
const target = symbols.slice(0, LIMIT);

for (const sym of target) {
  const nh = await nepseHistory(sym);
  const ab = await appDbBars(sym);
  const appByDate = new Map(ab.map(r => [r.date, r]));
  let v = 0, m = 0, ao = 0, no = 0;
  const mismatches = [];
  for (const n of nh) {
    const a = appByDate.get(n.date);
    if (!a) { no++; continue; }
    const match = a.o === n.o && a.h === n.h && a.l === n.l && a.c === n.c && a.v === n.v;
    if (match) v++; else { m++; if (mismatches.length < 3) mismatches.push({ date: n.date, nepse: n, app: a }); }
  }
  for (const a of ab) {
    if (!nh.find(n => n.date === a.date)) ao++;
  }
  results.verified += v;
  results.mismatch += m;
  results.appOnly += ao;
  results.nepseOnly += no;
  results.symbols++;
  results.details.push({ symbol: sym, nepse: nh.length, app: ab.length, verified: v, mismatch: m, appOnly: ao, nepseOnly: no, mismatches });
  // Save all NEPSE rows for sync
  allNepseRows.push(...nh.map(r => ({ symbol: sym, ...r })));

  console.log(`${sym}: nepse=${nh.length} app=${ab.length} verified=${v} mismatch=${m} appOnly=${ao} nepseOnly=${no}`);
  // throttle
  await new Promise(r => setTimeout(r, 300));
}

fs.writeFileSync("scripts/_dryrun-results.json", JSON.stringify(results, null, 2));
fs.writeFileSync("scripts/_nepse-rows.json", JSON.stringify(allNepseRows));
console.log("Saved", allNepseRows.length, "NEPSE rows");
console.log("TOTAL verified=", results.verified, "mismatch=", results.mismatch, "appOnly=", results.appOnly, "nepseOnly=", results.nepseOnly);
process.exit(0);
