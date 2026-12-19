import { NextResponse } from "next/server";
import { execute } from "@/lib/db";
import { runBacktest } from "@/lib/backtest/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function ensureTables() {
  await execute(`CREATE TABLE IF NOT EXISTS backtest_run (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL UNIQUE,
    symbols TEXT,
    from_date TEXT,
    to_date TEXT,
    trade_count INTEGER,
    metrics_json TEXT,
    created_at INTEGER NOT NULL
  )`);
  await execute(`CREATE TABLE IF NOT EXISTS backtest_trade (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL,
    symbol TEXT,
    signal_time TEXT,
    entry_price REAL,
    stop_loss REAL,
    target1 REAL,
    target2 REAL,
    target3 REAL,
    exit_price REAL,
    exit_reason TEXT,
    quantity INTEGER,
    gross_pnl REAL,
    fees REAL,
    slippage REAL,
    net_pnl REAL,
    duration_bars INTEGER,
    ambiguous INTEGER
  )`);
}

export async function POST(req: Request) {
  await ensureTables();
  const body = await req.json().catch(() => ({}));
  const symbols: string[] = Array.isArray(body.symbols) ? body.symbols : [];
  const fromDate = body.fromDate ? String(body.fromDate) : undefined;
  const toDate = body.toDate ? String(body.toDate) : undefined;
  const signalSource = body.signalSource ? String(body.signalSource) : undefined;
  const direction = body.direction ? String(body.direction) : undefined;
  try {
    const result = await runBacktest(symbols, fromDate, toDate, signalSource as any, direction as any);
    const now = Date.now();
    await execute(
      `INSERT INTO backtest_run (run_id, symbols, from_date, to_date, trade_count, metrics_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [result.runId, JSON.stringify(result.symbols), result.from, result.to, result.trades.length, JSON.stringify(result.metrics), now],
    );
    for (const t of result.trades) {
      await execute(
        `INSERT INTO backtest_trade (run_id, symbol, signal_time, entry_price, stop_loss, target1, target2, target3, exit_price, exit_reason, quantity, gross_pnl, fees, slippage, net_pnl, duration_bars, ambiguous) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [result.runId, t.symbol, t.signalTime, t.entryPrice, t.stopLoss, t.target1, t.target2, t.target3, t.exitPrice, t.exitReason, t.quantity, t.grossPnl, t.fees, t.slippage, t.netPnl, t.durationBars, t.ambiguous ? 1 : 0],
      );
    }
    return NextResponse.json({ runId: result.runId, tradeCount: result.trades.length, metrics: result.metrics });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? String(e) }, { status: 500 });
  }
}

export async function GET() {
  await ensureTables();
  const runs = await execute("SELECT * FROM backtest_run ORDER BY created_at DESC LIMIT 20");
  return NextResponse.json({ runs: runs.rows });
}