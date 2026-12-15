// Stage 2 source comparison (dry-run only, read-only).
// Run: node scripts/compare-stage2-sources.mjs
// Fetches MeroLagani market_summary JSON + NepseTrading /live-market HTML,
// parses both the same way the adapters do, and compares them against stored
// daily bars if ohlcv_daily is reachable. Writes nothing.
import { createClient } from "@libsql/client";

const t0 = Date.now();
const UA = "FinanceBot/1.0";

function num(v) {
  const n = typeof v === "string" ? Number(v.replace(/[,\s\u2212-]/g, "")) : Number(v);
  return Number.isFinite(n) ? n : null;
}
function strip(s) {
  return s.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
}
function rows(html) {
  const out = [];
  for (const m of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const c = [...m[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((x) => strip(x[1]));
    if (c.length) out.push(c);
  }
  return out;
}

const report = { startedAt: new Date().toISOString() };

// --- MeroLagani
let mero = null;
{
  const start = Date.now();
  const res = await fetch("https://merolagani.com/handlers/webrequesthandler.ashx?type=market_summary", {
    headers: { Accept: "application/json", "User-Agent": UA, Referer: "https://merolagani.com/MarketSummary.aspx" },
  });
  mero = await res.json();
  report.merolagani = {
    http: res.status,
    durationMs: Date.now() - start,
    marketTime: mero.overall?.d ?? null,
    overall: mero.overall ?? null,
    turnoverRows: mero.turnover?.detail?.length ?? 0,
    stockRows: mero.stock?.detail?.length ?? 0,
    sumTurnoverQ: (mero.turnover?.detail ?? []).reduce((s, r) => s + (Number(r.q) || 0), 0),
    sumTurnoverT: Math.round((mero.turnover?.detail ?? []).reduce((s, r) => s + (Number(r.t) || 0), 0) * 100) / 100,
    sumStockQ: (mero.stock?.detail ?? []).reduce((s, r) => s + (Number(r.q) || 0), 0),
  };
  const date = (mero.overall?.d ?? "").match(/(\d{4})[/-](\d{2})[/-](\d{2})/);
  report.tradeDate = date ? `${date[1]}-${date[2]}-${date[3]}` : null;
}

// --- NepseTrading
const nt = new Map();
{
  const start = Date.now();
  const res = await fetch("https://nepsetrading.com/live-market", { headers: { "User-Agent": UA } });
  const html = await res.text();
  let inTable = false;
  for (const c of rows(html)) {
    if (c.length >= 10 && c[1] === "LTP") { inTable = true; continue; }
    if (!inTable || c.length < 10) continue;
    const m = c[0].match(/^([A-Z0-9]{2,})/);
    if (!m) continue;
    nt.set(m[1], { open: num(c[4]), high: num(c[5]), low: num(c[6]), close: num(c[1]), volume: num(c[8]) });
  }
  report.nepsetrading = {
    http: res.status,
    durationMs: Date.now() - start,
    fullTableRows: nt.size,
    sumVolume: [...nt.values()].reduce((s, r) => s + (r.volume ?? 0), 0),
  };
}

// --- Compare
const meroBySym = new Map((mero.turnover?.detail ?? []).map((r) => [r.s, r]));
let agree = 0, disagree = 0, volumeDiff = 0, missingInNt = 0;
const examples = [];
for (const [sym, m] of meroBySym) {
  const n = nt.get(sym);
  if (!n) { missingInNt++; continue; }
  const closeDiff = Math.abs((n.close ?? 0) - m.lp) > 0.01;
  const volDiff = n.volume != null && Math.abs(n.volume - m.q) > 0.5;
  if (volDiff) volumeDiff++;
  if (closeDiff || volDiff) {
    disagree++;
    if (examples.length < 5) examples.push({ symbol: sym, meroClose: m.lp, ntClose: n.close, meroQ: m.q, ntQ: n.volume });
  } else agree++;
}
report.comparison = {
  meroSymbols: meroBySym.size,
  nepseTradingSymbols: nt.size,
  compared: agree + disagree,
  agree,
  disagree,
  volumeDifferences: volumeDiff,
  missingInNepseTrading: missingInNt,
  examples,
};

// --- Stored daily bars (read-only, best effort)
try {
  const url = process.env.TURSO_DATABASE_URL;
  const token = process.env.TURSO_AUTH_TOKEN;
  if (url && report.tradeDate) {
    const db = createClient({ url, authToken: token });
    const r = await db.execute({
      sql: "SELECT symbol, open, high, low, close, volume FROM ohlcv_daily WHERE trade_date = ? LIMIT 5000",
      args: [report.tradeDate],
    });
    let match = 0, mismatch = 0, volMismatch = 0;
    for (const row of r.rows) {
      const m = meroBySym.get(String(row.symbol));
      if (!m) continue;
      const volOk = row.volume == null || Math.abs(Number(row.volume) - m.q) <= Math.max(1, m.q * 0.001);
      const closeOk = Math.abs(Number(row.close) - m.lp) <= 0.01;
      if (closeOk && volOk) match++; else { mismatch++; if (!volOk) volMismatch++; }
    }
    report.stored = { rows: r.rows.length, matchVsMero: match, mismatchVsMero: mismatch, volumeMismatch: volMismatch };
  }
} catch (e) {
  report.stored = { error: String(e?.message ?? e).slice(0, 160) };
}

report.totalDurationMs = Date.now() - t0;
console.log(JSON.stringify(report, null, 2));
