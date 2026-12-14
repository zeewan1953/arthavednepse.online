import "server-only";

// ─── Probability forecast storage ───────────────────────────────────────────

// Stored in the chart database (data/chart.db), reusing the existing

// queryRows/runStatement helpers. A NEW table is created only when this

// module runs for the first time (CREATE TABLE IF NOT EXISTS). No existing

// table is altered. Every write is idempotent: a symbol+date+horizon is

// stored once, and evaluation never overwrites a forecast.

import { queryRows, runStatement } from "@/lib/charting/store";

import type { Category } from "./types";

let tableReady = false;

/** Completed overview kept in the DB (single row) so the page can show the

 *  last good data instantly while a fresh scan runs in the background. */

export type StoredOverview = { genKey: string; overviewJson: string; generatedAt: number };

export async function saveStoredOverview(genKey: string, overviewJson: string, generatedAt: number): Promise<void> {

  await ensureProbabilityTable();

  await runStatement(

    `INSERT INTO probability_overview_store (gen_key, overview_json, generated_at)

     VALUES (?, ?, ?)

     ON CONFLICT(gen_key) DO UPDATE SET overview_json = excluded.overview_json, generated_at = excluded.generated_at`,

    [genKey, overviewJson, generatedAt],

  );

}

export async function loadStoredOverview(): Promise<StoredOverview | null> {

  try {

    await ensureProbabilityTable();

    const rows = (await queryRows(

      "SELECT gen_key, overview_json, generated_at FROM probability_overview_store ORDER BY generated_at DESC LIMIT 1",

    )) as StoredOverview[];

    const r = rows?.[0];

    return r && (r as any).overview_json ? { genKey: (r as any).gen_key ?? "", overviewJson: (r as any).overview_json, generatedAt: Number((r as any).generated_at ?? 0) } : null;

  } catch {

    return null;

  }

}

/** All pending rows whose target session has been reached (one query). */

export async function loadDuePending(limit = 10000): Promise<ForecastRow[]> {

  await ensureProbabilityTable();

  const now = new Date().toISOString().slice(0, 10);

  return (await queryRows(

    "SELECT * FROM probability_forecasts WHERE evaluated = 0 AND target_session_date IS NOT NULL AND target_session_date <= ? ORDER BY id LIMIT ?",

    [now, limit],

  )) as ForecastRow[];

}

/** Batch-update evaluated forecasts (single transaction when available). */

export async function markForecastsEvaluated(rows: Array<{ id: number; actualPrice: number; actualReturnPct: number; outcome: string }>): Promise<number> {

  if (!rows.length) return 0;

  await ensureProbabilityTable();

  const now = new Date().toISOString().slice(0, 10);

  for (const r of rows) {

    await runStatement(

      "UPDATE probability_forecasts SET evaluated = 1, actual_price = ?, actual_return_pct = ?, outcome = ?, evaluated_at = ? WHERE id = ?",

      [r.actualPrice, r.actualReturnPct, r.outcome, now, r.id],

    );

  }

  return rows.length;

}

export async function ensureProbabilityTable(): Promise<void> {

  if (tableReady) return;

  await runStatement(

    `CREATE TABLE IF NOT EXISTS probability_forecasts (

       id INTEGER PRIMARY KEY AUTOINCREMENT,

       forecast_date TEXT NOT NULL,

       symbol TEXT NOT NULL,

       horizon INTEGER NOT NULL,

       target_session_date TEXT,

       reference_price REAL NOT NULL,

       score REAL,

       probability_pct REAL,

       category TEXT NOT NULL,

       direction TEXT NOT NULL,

       evaluated INTEGER NOT NULL DEFAULT 0,

       actual_price REAL,

       actual_return_pct REAL,

       outcome TEXT,

       evaluated_at TEXT,

       created_at TEXT NOT NULL,

       UNIQUE (forecast_date, symbol, horizon)

     )`,

  );

  await runStatement(

    `CREATE TABLE IF NOT EXISTS probability_overview_store (

       gen_key TEXT PRIMARY KEY,

       overview_json TEXT NOT NULL,

       generated_at INTEGER NOT NULL

     )`,

  );

  tableReady = true;

}

export type ForecastRow = {

  id: number;

  forecast_date: string;

  symbol: string;

  horizon: number;

  target_session_date: string | null;

  reference_price: number;

  score: number | null;

  probability_pct: number | null;

  category: Category;

  direction: string;

  evaluated: number;

  actual_price: number | null;

  actual_return_pct: number | null;

  outcome: string | null;

  evaluated_at: string | null;

  created_at: string;

};

export async function saveForecasts(

  forecastDate: string,

  rows: Array<{

    symbol: string;

    horizon: number;

    targetSessionDate: string | null;

    referencePrice: number;

    score: number | null;

    probabilityPct: number | null;

    category: Category;

    direction: string;

  }>,

): Promise<number> {

  if (!rows.length) return 0;

  await ensureProbabilityTable();

  const now = new Date().toISOString();

  const CHUNK = 250;

  let saved = 0;

  for (let start = 0; start < rows.length; start += CHUNK) {

    const chunk = rows.slice(start, start + CHUNK);

    const values = chunk.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ");

    const params: unknown[] = [];

    for (const r of chunk) {

      params.push(

        forecastDate, r.symbol, r.horizon, r.targetSessionDate, r.referencePrice,

        r.score, r.probabilityPct, r.category, r.direction, now,

      );

    }

    await runStatement(

      `INSERT INTO probability_forecasts

         (forecast_date, symbol, horizon, target_session_date, reference_price, score, probability_pct, category, direction, created_at)

       VALUES ${values}

       ON CONFLICT (forecast_date, symbol, horizon) DO NOTHING`,

      params,

    );

    saved += chunk.length;

  }

  return saved;

}

export async function loadForecastsForDate(forecastDate: string): Promise<ForecastRow[]> {

  await ensureProbabilityTable();

  return (await queryRows(

    "SELECT * FROM probability_forecasts WHERE forecast_date = ? ORDER BY symbol, horizon",

    [forecastDate],

  )) as ForecastRow[];

}

export async function loadRecentForecasts(limit = 5000): Promise<ForecastRow[]> {

  await ensureProbabilityTable();

  return (await queryRows(

    "SELECT * FROM probability_forecasts ORDER BY forecast_date DESC, symbol, horizon LIMIT ?",

    [limit],

  )) as ForecastRow[];

}

/** Evaluate pending horizons whose target session has been reached. */

export async function evaluatePending(

  closeBySymbolDate: (symbol: string, date: string) => Promise<number | null>,

): Promise<{ evaluated: number; hits: number }> {

  await ensureProbabilityTable();

  const pending = (await queryRows(

    "SELECT * FROM probability_forecasts WHERE evaluated = 0 AND target_session_date IS NOT NULL",

  )) as ForecastRow[];

  const now = new Date().toISOString().slice(0, 10);

  let evaluated = 0;

  let hits = 0;

  for (const r of pending) {

    if (!r.target_session_date || r.target_session_date > now) continue;

    const actual = await closeBySymbolDate(r.symbol, r.target_session_date);

    if (actual === null) continue;

    const ret = (actual / r.reference_price - 1) * 100;

    const predictedUp = r.direction === "possible_upside" || r.direction === "likely_upside";

    const outcome = predictedUp ? (ret > 0 ? "hit" : "miss") : ret <= 0 ? "hit" : "miss";

    if (outcome === "hit") hits++;

    evaluated++;

    await runStatement(

      "UPDATE probability_forecasts SET evaluated = 1, actual_price = ?, actual_return_pct = ?, outcome = ?, evaluated_at = ? WHERE id = ?",

      [actual, ret, outcome, now, r.id],

    );

  }

  return { evaluated, hits };

}

