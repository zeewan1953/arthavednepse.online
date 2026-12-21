// ─── Pick persistence (versioned, idempotent) ───────────────────────────────
// A scan for a trading day is stored once per strategy version. Every pick
// row carries the full JSON (zones, evidence snapshot) plus the outcome
// columns that Paper Trading (Prompt 2) will fill in. Re-running a scan for
// the same day replaces the day's row — it never duplicates.

import { queryRows, runStatement } from "@/lib/charting/store";
import type { LevelPick, PickOutcome, ScanResult } from "./types";

let ready = false;

export async function ensureLevelTables(): Promise<void> {
  if (ready) return;
  await runStatement(
    `CREATE TABLE IF NOT EXISTS level_scans (
       scan_date TEXT NOT NULL,
       strategy_version TEXT NOT NULL,
       payload TEXT NOT NULL,
       created_at INTEGER NOT NULL
     )`,
  );
  await runStatement(
    `CREATE TABLE IF NOT EXISTS level_picks (
       pick_id TEXT PRIMARY KEY,
       scan_date TEXT NOT NULL,
       symbol TEXT NOT NULL,
       strategy_version TEXT NOT NULL,
       status TEXT NOT NULL,
       grade TEXT NOT NULL,
       payload TEXT NOT NULL,
       order_state TEXT,
       fill_summary TEXT,
       result TEXT,
       net_pnl_rs REAL,
       created_at INTEGER NOT NULL,
       updated_at INTEGER
     )`,
  );
  ready = true;
}

export async function saveScan(scan: ScanResult): Promise<void> {
  await ensureLevelTables();
  await runStatement("DELETE FROM level_scans WHERE scan_date = ? AND strategy_version = ?", [scan.scan_date, scan.strategy_version]);
  await runStatement("INSERT INTO level_scans (scan_date, strategy_version, payload, created_at) VALUES (?, ?, ?, ?)", [
    scan.scan_date,
    scan.strategy_version,
    JSON.stringify(scan),
    scan.generated_at,
  ]);
  await runStatement("DELETE FROM level_picks WHERE scan_date = ? AND strategy_version = ?", [scan.scan_date, scan.strategy_version]);
  for (const p of scan.picks) {
    await runStatement(
      `INSERT INTO level_picks (pick_id, scan_date, symbol, strategy_version, status, grade, payload, order_state, fill_summary, result, net_pnl_rs, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        p.pick_id,
        p.scan_date,
        p.symbol,
        p.strategy_version,
        p.status,
        p.grade,
        JSON.stringify(p),
        p.outcome.orderState,
        p.outcome.fillSummary,
        p.outcome.result,
        p.outcome.netPnlRs,
        p.generated_at,
        null,
      ],
    );
  }
}

export async function loadScan(scanDate: string, strategyVersion: string): Promise<ScanResult | null> {
  await ensureLevelTables();
  const rows = (await queryRows("SELECT payload FROM level_scans WHERE scan_date = ? AND strategy_version = ? LIMIT 1", [
    scanDate,
    strategyVersion,
  ])) as Array<{ payload: string }>;
  if (!rows.length) return null;
  try {
    return JSON.parse(rows[0].payload) as ScanResult;
  } catch {
    return null;
  }
}

export async function loadLatestScan(strategyVersion: string): Promise<ScanResult | null> {
  await ensureLevelTables();
  const rows = (await queryRows("SELECT payload FROM level_scans WHERE strategy_version = ? ORDER BY scan_date DESC LIMIT 1", [
    strategyVersion,
  ])) as Array<{ payload: string }>;
  if (!rows.length) return null;
  try {
    return JSON.parse(rows[0].payload) as ScanResult;
  } catch {
    return null;
  }
}

export async function loadPick(pickId: string): Promise<LevelPick | null> {
  await ensureLevelTables();
  const rows = (await queryRows("SELECT payload FROM level_picks WHERE pick_id = ? LIMIT 1", [pickId])) as Array<{ payload: string }>;
  if (!rows.length) return null;
  try {
    return JSON.parse(rows[0].payload) as LevelPick;
  } catch {
    return null;
  }
}

export async function loadLatestPicksForSymbol(symbol: string, strategyVersion: string): Promise<LevelPick | null> {
  await ensureLevelTables();
  const rows = (await queryRows(
    "SELECT payload FROM level_picks WHERE symbol = ? AND strategy_version = ? ORDER BY scan_date DESC LIMIT 1",
    [symbol.toUpperCase(), strategyVersion],
  )) as Array<{ payload: string }>;
  if (!rows.length) return null;
  try {
    return JSON.parse(rows[0].payload) as LevelPick;
  } catch {
    return null;
  }
}

/** Prompt 2 (paper trading) writes the outcome back here. */
export async function savePickOutcome(pickId: string, outcome: PickOutcome): Promise<void> {
  await ensureLevelTables();
  await runStatement(
    "UPDATE level_picks SET order_state = ?, fill_summary = ?, result = ?, net_pnl_rs = ?, updated_at = ? WHERE pick_id = ?",
    [outcome.orderState, outcome.fillSummary, outcome.result, outcome.netPnlRs, Date.now(), pickId],
  );
}

/** Forward-test record used to promote a strategy version to "verified". */
export async function forwardStats(strategyVersion: string): Promise<{ closed: number; wins: number; hitRatePct: number | null }> {
  await ensureLevelTables();
  const rows = (await queryRows(
    "SELECT result FROM level_picks WHERE strategy_version = ? AND result IS NOT NULL",
    [strategyVersion],
  )) as Array<{ result: string | null }>;
  const closed = rows.length;
  const wins = rows.filter((r) => r.result === "win").length;
  return { closed, wins, hitRatePct: closed ? Math.round((wins / closed) * 1000) / 10 : null };
}
