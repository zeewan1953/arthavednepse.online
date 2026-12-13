// ─── Live plan ledger: every issued plan is tracked to its outcome ──────────
// When a plan is generated with status OK, one row is saved. A daily pass
// (called from the scorecard route and the live-sync tick) checks later real
// bars: hit T1/T2/T3, stopped, or expired. Losing plans stay in the scorecard.

import { execute, one } from "@/lib/db";
import type { TradePlan } from "./tradePlanTypes";
import type { SynthesisVerdict } from "./aiSynthesis";

export type LedgerRow = {
  id: number;
  symbol: string;
  issued_at: number;
  plan_version: string;
  bias: string;
  grade: string;
  confidence: number | null;
  entry: number | null;
  stop: number | null;
  t1: number | null;
  t2: number | null;
  t3: number | null;
  outcome: string; // open | T1 | T2 | T3 | stop | expired
  outcome_at: number | null;
  days_held: number | null;
};

let ensured = false;
export async function ensureLedger(): Promise<void> {
  if (ensured) return;
  await execute(`
    CREATE TABLE IF NOT EXISTS trade_plan_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      symbol TEXT NOT NULL,
      issued_at INTEGER NOT NULL,
      plan_version TEXT NOT NULL,
      bias TEXT NOT NULL,
      grade TEXT NOT NULL,
      confidence NUMERIC,
      entry NUMERIC,
      stop NUMERIC,
      t1 NUMERIC,
      t2 NUMERIC,
      t3 NUMERIC,
      outcome TEXT NOT NULL DEFAULT 'open',
      outcome_at INTEGER,
      days_held INTEGER
    )`);
  try {
    await execute(`CREATE INDEX IF NOT EXISTS idx_plan_ledger_symbol ON trade_plan_ledger(symbol, issued_at DESC)`);
  } catch {}
  // Prompt 1.10 §C: every AI verdict is logged and scored at 5/10/20 days.
  try {
    await execute(`
      CREATE TABLE IF NOT EXISTS ai_verdict_ledger (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        symbol TEXT NOT NULL,
        as_of TEXT,
        version TEXT NOT NULL,
        bias_tier TEXT,
        holder_guidance TEXT,
        payload TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        score_5d REAL,
        score_10d REAL,
        score_20d REAL,
        scored_at INTEGER
      )`);
    await execute(`CREATE INDEX IF NOT EXISTS idx_ai_verdict_symbol ON ai_verdict_ledger(symbol, created_at DESC)`);
  } catch {}
  ensured = true;
}

/** Save an OK plan once (same symbol+day+version is not duplicated). */
export async function recordPlan(plan: TradePlan): Promise<number | null> {
  if (plan.status !== "OK" || !plan.entryZone || !plan.stopLoss) return null;
  await ensureLedger();
  const dayStart = new Date(plan.generatedAt);
  dayStart.setHours(0, 0, 0, 0);
  const existing = await one<{ id: number }>(
    `SELECT id FROM trade_plan_ledger WHERE symbol = ? AND plan_version = ? AND issued_at >= ? LIMIT 1`,
    [plan.symbol, plan.version, dayStart.getTime()],
  );
  if (existing) return existing.id;
  const res = await execute(
    `INSERT INTO trade_plan_ledger (symbol, issued_at, plan_version, bias, grade, confidence, entry, stop, t1, t2, t3, outcome)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open') RETURNING id`,
    [
      plan.symbol,
      plan.generatedAt,
      plan.version,
      plan.bias,
      plan.grade,
      plan.confidence,
      plan.entryZone[1],
      plan.stopLoss,
      plan.targets[0]?.price ?? null,
      plan.targets[1]?.price ?? null,
      plan.targets[2]?.price ?? null,
    ],
  );
  const id = (res.rows?.[0] as any)?.id;
  return id ? Number(id) : null;
}

/** Advance open plans with real bars after issue (first touch decides). */
export async function advanceLedger(
  barsBySymbol: (symbol: string, afterDate: string) => Promise<Array<{ date: string; high: number; low: number; close: number }>>,
): Promise<number> {
  await ensureLedger();
  const open = (await execute(`SELECT * FROM trade_plan_ledger WHERE outcome = 'open' ORDER BY issued_at ASC LIMIT 500`)).rows as unknown as LedgerRow[];
  let updated = 0;
  for (const row of open) {
    const after = new Date(row.issued_at).toISOString().slice(0, 10);
    const bars = await barsBySymbol(row.symbol, after).catch(() => []);
    const isBuy = row.bias === "Buy";
    let outcome: string | null = null;
    let outcomeAt: number | null = null;
    let days = 0;
    for (const b of bars) {
      days++;
      const hitStop = row.stop !== null && (isBuy ? b.low <= row.stop : b.high >= row.stop);
      const hit = (lvl: number | null) => lvl !== null && (isBuy ? b.high >= lvl : b.low <= lvl);
      if (hitStop) { outcome = "stop"; outcomeAt = Date.parse(b.date); break; }
      if (hit(row.t3)) { outcome = "T3"; }
      else if (hit(row.t2)) { outcome = "T2"; }
      else if (hit(row.t1)) { outcome = "T1"; }
      if (outcome) { outcomeAt = Date.parse(b.date); break; }
      if (days >= 60) { outcome = "expired"; outcomeAt = Date.parse(b.date); break; }
    }
    if (outcome && outcomeAt) {
      await execute(`UPDATE trade_plan_ledger SET outcome = ?, outcome_at = ?, days_held = ? WHERE id = ?`, [outcome, outcomeAt, days, row.id]);
      updated++;
    }
  }
  return updated;
}

/** Prompt 1.10 §C: log every synthesis verdict (dedupe same symbol+day+version). */
export async function recordVerdict(v: SynthesisVerdict): Promise<number | null> {
  await ensureLedger();
  const existing = await one<{ id: number }>(
    `SELECT id FROM ai_verdict_ledger WHERE symbol = ? AND version = ? AND as_of = ? LIMIT 1`,
    [v.symbol, v.version, v.as_of],
  ).catch(() => undefined);
  if (existing) return existing.id;
  const res = await execute(
    `INSERT INTO ai_verdict_ledger (symbol, as_of, version, bias_tier, holder_guidance, payload, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [v.symbol, v.as_of, v.version, v.bias_tier_ne, v.holder_guidance_ne, JSON.stringify(v), v.generated_at],
  );
  const id = (res.rows?.[0] as any)?.id;
  return id ? Number(id) : null;
}

/**
 * Score logged verdicts at 5/10/20 trading days against real later bars:
 * correct direction = bias tier matches the sign of the forward return.
 * Returns counts; rows are updated in place. Losses stay visible.
 */
export async function scoreVerdicts(
  barsBySymbol: (symbol: string, afterDate: string) => Promise<Array<{ date: string; close: number }>>,
): Promise<{ scored: number; correct5: number; correct10: number; correct20: number }> {
  await ensureLedger();
  const rows = ((await execute(`SELECT id, symbol, as_of, bias_tier, payload FROM ai_verdict_ledger WHERE scored_at IS NULL ORDER BY created_at ASC LIMIT 500`)).rows) as unknown as Array<{
    id: number; symbol: string; as_of: string | null; bias_tier: string | null; payload: string;
  }>;
  let scored = 0;
  let correct5 = 0;
  let correct10 = 0;
  let correct20 = 0;
  for (const row of rows) {
    if (!row.as_of) continue;
    let verdict: SynthesisVerdict | null = null;
    try { verdict = JSON.parse(row.payload) as SynthesisVerdict; } catch {}
    const startClose = verdict?.key_levels.find((k) => k.price)?.price ?? null;
    void startClose;
    const bars = await barsBySymbol(row.symbol, row.as_of).catch(() => []);
    if (bars.length < 3) continue;
    const base = bars[0]?.close;
    if (!base || !(base > 0)) continue;
    const signAt = (n: number) => {
      const b = bars[n - 1];
      if (!b) return null;
      const r = (b.close / base - 1) * 100;
      return r > 0.5 ? 1 : r < -0.5 ? -1 : 0;
    };
    const tier = row.bias_tier ?? "";
    const want = tier.includes("बलियो माथि") || tier.includes("माथि तर्फ") ? 1 : tier.includes("तल") ? -1 : 0;
    const s5 = signAt(5);
    const s10 = signAt(10);
    const s20 = signAt(20);
    const ok = (s: number | null) => (s !== null && want !== 0 ? (s === want ? 1 : 0) : null);
    const v5 = ok(s5);
    const v10 = ok(s10);
    const v20 = ok(s20);
    if (v5 !== null) correct5 += v5;
    if (v10 !== null) correct10 += v10;
    if (v20 !== null) correct20 += v20;
    await execute(
      `UPDATE ai_verdict_ledger SET score_5d = ?, score_10d = ?, score_20d = ?, scored_at = ? WHERE id = ?`,
      [v5, v10, v20, Date.now(), row.id],
    );
    scored++;
  }
  return { scored, correct5, correct10, correct20 };
}

export async function getScorecard() {
  await ensureLedger();
  const rows = (
    (await execute(`SELECT * FROM trade_plan_ledger ORDER BY issued_at DESC LIMIT 500`)).rows as unknown as LedgerRow[]
  );
  const closed = rows.filter((r) => r.outcome !== "open");
  const wins = closed.filter((r) => r.outcome === "T1" || r.outcome === "T2" || r.outcome === "T3").length;
  const byGrade: Record<string, { n: number; wins: number }> = {};
  for (const r of closed) {
    byGrade[r.grade] = byGrade[r.grade] ?? { n: 0, wins: 0 };
    byGrade[r.grade].n++;
    if (r.outcome.startsWith("T")) byGrade[r.grade].wins++;
  }
  // Calibration buckets: stated confidence vs realized hit rate (min sample rule).
  const buckets: Array<{ claimed: number; realized: number | null; n: number }> = [];
  for (const claimed of [40, 50, 60, 70, 80, 90]) {
    const inBucket = closed.filter((r) => r.confidence !== null && Math.abs(r.confidence - claimed) <= 5);
    buckets.push({
      claimed,
      realized: inBucket.length >= 10 ? Math.round((inBucket.filter((r) => r.outcome.startsWith("T")).length / inBucket.length) * 100) : null,
      n: inBucket.length,
    });
  }
  return {
    total: rows.length,
    open: rows.filter((r) => r.outcome === "open").length,
    closed: closed.length,
    hitRate: closed.length >= 10 ? Math.round((wins / closed.length) * 100) : null,
    byGrade: Object.entries(byGrade).map(([grade, v]) => ({ grade, n: v.n, hitRate: v.n >= 10 ? Math.round((v.wins / v.n) * 100) : null })),
    calibration: buckets,
    recent: rows.slice(0, 50),
  };
}
