import { NextResponse } from "next/server";
import { execute } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  await (async () => {
    await execute(`CREATE TABLE IF NOT EXISTS backtest_run (id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT NOT NULL UNIQUE, symbols TEXT, from_date TEXT, to_date TEXT, trade_count INTEGER, metrics_json TEXT, created_at INTEGER NOT NULL)`);
    await execute(`CREATE TABLE IF NOT EXISTS backtest_trade (id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT NOT NULL, symbol TEXT, signal_time TEXT, entry_price REAL, stop_loss REAL, target1 REAL, target2 REAL, target3 REAL, exit_price REAL, exit_reason TEXT, quantity INTEGER, gross_pnl REAL, fees REAL, slippage REAL, net_pnl REAL, duration_bars INTEGER, ambiguous INTEGER)`);
  })();
  const url = new URL(req.url);
  const runId = url.searchParams.get("runId");
  if (runId) {
    const trades = await execute("SELECT * FROM backtest_trade WHERE run_id = ? ORDER BY id ASC", [runId]);
    const run = await execute("SELECT * FROM backtest_run WHERE run_id = ?", [runId]);
    return NextResponse.json({ run: run.rows[0] ?? null, trades: trades.rows });
  }
  const runs = await execute("SELECT * FROM backtest_run ORDER BY created_at DESC LIMIT 20");
  return NextResponse.json({ runs: runs.rows });
}
