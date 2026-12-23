import { NextResponse } from "next/server";
import { db, execute } from "@/lib/db";
import { ensureAccount, getHolding, hasOpenTrade, placeOrder, resolveLtpMap, matchOrders } from "@/lib/paper-trading/matcher";
import { buildStrategyScan, type ScanInput } from "@/lib/strategy-scan";
import { agreementConsensus } from "@/lib/paper-trading/consensus";
import { listStockSymbols, queryRows } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HISTORY_DAYS = 250;
const RISK_PCT = 0.01;

/** Average true range of the last 14 bars (0 when there is not enough data). */
function atr14(bars: Array<{ h: number; l: number; c: number }>): number {
  if (bars.length < 2) return 0;
  const n = Math.min(14, bars.length - 1);
  let sum = 0;
  for (let i = bars.length - n; i < bars.length; i++) {
    const prev = bars[i - 1].c;
    const b = bars[i];
    sum += Math.max(b.h - b.l, Math.abs(b.h - prev), Math.abs(b.l - prev));
  }
  return sum / n;
}

function isMarketHours(): boolean {
  const now = new Date();
  // NPT = UTC+5:45
  const npt = new Date(now.getTime() + (5 * 60 + 45) * 60 * 1000);
  const h = npt.getUTCHours();
  const m = npt.getUTCMinutes();
  const mins = h * 60 + m;
  // Market 11:00-15:00 NPT = 660-900 mins
  return mins >= 660 && mins <= 900;
}

export async function GET(req: Request) {
  // Verify cron secret if set
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = req.headers.get("authorization");
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const force = new URL(req.url).searchParams.get("force") === "1";
  if (!force && !isMarketHours()) {
    return NextResponse.json({ ok: true, skipped: "outside market hours" });
  }

  // Loop control: a new run must never start while the last one is still
  // working. The in-process flag stops double clicks; the database lease
  // stops two processes (cron + server) from trading at the same time.
  const shared = globalThis as typeof globalThis & { __autoTradeCronBusy?: boolean };
  if (shared.__autoTradeCronBusy) {
    return NextResponse.json({ ok: true, skipped: "previous run still running" });
  }
  const leaseKey = `auto-trade:${new Date().toISOString().slice(0, 10)}`;
  const leaseMs = 10 * 60_000;
  try {
    const started = Date.now();
    const ins = await db.execute({
      sql: `INSERT OR IGNORE INTO pipeline_run_log (run_date, pipeline, status, rows_written, started_at) VALUES (?, 'auto_trade', 'running', 0, ?)`,
      args: [leaseKey, started],
    });
    if (ins.rowsAffected === 0) {
      const cur = await db.execute({ sql: "SELECT status, started_at FROM pipeline_run_log WHERE run_date = ?", args: [leaseKey] });
      const row = cur.rows[0];
      const since = Number(row?.started_at ?? 0);
      if (String(row?.status ?? "") === "running" && started - since < leaseMs) {
        return NextResponse.json({ ok: true, skipped: "previous run still running" });
      }
      // A crashed run left a stale lease: take it over.
      await db.execute({ sql: "UPDATE pipeline_run_log SET status = 'running', started_at = ? WHERE run_date = ?", args: [started, leaseKey] });
    }
  } catch {
    // A missing log table must not stop trading; the in-process flag still holds.
  }
  shared.__autoTradeCronBusy = true;

  try {
    // Build scan
    const symbols = await listStockSymbols();
    const meta = new Map(symbols.map((s) => [s.symbol, s] as const));
    const symList = symbols.map((s) => s.symbol);
    const maxRows = await queryRows("SELECT MAX(trade_date) AS d FROM ohlcv_daily", []).catch(() => [] as any[]);
    const maxDate = String((maxRows as any[])?.[0]?.d ?? "");
    const fromDate = maxDate ? new Date(Date.parse(maxDate + "T00:00:00Z") - HISTORY_DAYS * 86400000).toISOString().slice(0, 10) : "";
    const rows = symList.length && maxDate
      ? await queryRows(`SELECT symbol, trade_date, open, high, low, close, volume FROM ohlcv_daily WHERE trade_date >= ? AND trade_date <= ? ORDER BY symbol, trade_date`, [fromDate, maxDate]).catch(() => [] as any[])
      : [];

    const bySymbol = new Map<string, any[]>();
    for (const r of rows as any[]) {
      const sym = String(r.symbol ?? "");
      if (!meta.has(sym)) continue;
      const o = Number(r.open); const h = Number(r.high); const l = Number(r.low); const c = Number(r.close);
      if (![o, h, l, c].every(Number.isFinite)) continue;
      const t = Date.parse(String(r.trade_date ?? "") + "T00:00:00Z") / 1000;
      if (!Number.isFinite(t)) continue;
      const arr = bySymbol.get(sym) ?? [];
      arr.push({ t, o, h, l, c, v: Number(r.volume) || 0 });
      bySymbol.set(sym, arr);
    }
    const inputs: ScanInput[] = [...bySymbol.entries()].map(([symbol, bars]) => ({ symbol, name: meta.get(symbol)?.name ?? null, bars }));
    const scan = buildStrategyScan(inputs);
    // Only symbols where EMA Momentum AND Volume Zone Master agree.
    const qualified = agreementConsensus(scan as any);

    const account = await ensureAccount();
    const ltpMap = await resolveLtpMap();

    const today = new Date().toISOString().slice(0, 10);
    const results: any[] = [];

    for (const q of qualified) {
      const ltp = ltpMap[q.symbol];
      if (!ltp || ltp <= 0) { results.push({ symbol: q.symbol, action: "skipped", detail: "no LTP" }); continue; }

      // Floorsheet reconciliation: actual filled qty today
      let fsQty = 0;
      try {
        const fs = await db.execute({ sql: "SELECT COALESCE(SUM(contractQuantity),0) AS q FROM floorsheet_trades WHERE stockSymbol = ? AND tradeDate = ?", args: [q.symbol, today] });
        fsQty = Number(fs.rows[0]?.q ?? 0);
      } catch {}

      if (q.direction === "BUY") {
        const holding = await getHolding(account.id, q.symbol);
        if (holding && holding.quantity > 0) { results.push({ symbol: q.symbol, action: "skipped", detail: "already holding" }); continue; }
        // One trade per symbol until it closes: no second pending order while
        // an order or an open plan for the same symbol still exists.
        if (await hasOpenTrade(q.symbol)) { results.push({ symbol: q.symbol, action: "skipped", detail: "trade still open" }); continue; }
        const budget = account.cash_balance * RISK_PCT;
        const requestedQty = Math.max(1, Math.floor(budget / ltp));
        const r = await placeOrder(account.id, q.symbol, "BUY", ltp, requestedQty);
        const pendingQty = r.ok ? requestedQty : 0;
        // Create trade plan so existing monitor handles SL/targets/trailing
        if (r.ok) {
          const tradeUid = `AUTO-${q.symbol}-${Date.now()}`;
          // Risk management from the market itself: the stop and the targets
          // are set in ATR units, not fixed percentages. The trade risks 1.5
          // ATR (at least 2%) and the targets sit at 1R, 2R and 3R, so the
          // trailing stop can take over after the first target.
          const atr = atr14(bySymbol.get(q.symbol) ?? []);
          const riskPerShare = Math.max(atr * 1.5, ltp * 0.02);
          const sl = Math.max(0.01, ltp - riskPerShare);
          const t1 = ltp + riskPerShare;
          const t2 = ltp + riskPerShare * 2;
          const t3 = ltp + riskPerShare * 3;
          await execute(
            `INSERT INTO paper_trade_plan (trade_uid, symbol, entry_price, entry_zone_low, entry_zone_high, stop_loss_initial, stop_loss_current, target1, target2, target3, position_size, risk_amount, lifecycle_status, position_type, created_at, updated_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [tradeUid, q.symbol, ltp, ltp - riskPerShare * 0.25, ltp + riskPerShare * 0.25, sl, sl, t1, t2, t3, requestedQty, riskPerShare * requestedQty, "BUY_CONFIRMED", "LONG", Date.now(), Date.now()],
          ).catch(() => {});
        }
        // Log trigger
        await execute(
          `INSERT INTO auto_trade_log (symbol, side, trigger_price, trigger_ts, consensus_votes, supporting, requested_qty, floorsheet_qty, filled_qty, pending_qty, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
          [q.symbol, "BUY", ltp, Date.now(), q.buyVotes, JSON.stringify(q.supporting ?? []), requestedQty, fsQty, Math.min(fsQty, requestedQty), Math.max(0, requestedQty - Math.min(fsQty, requestedQty)), r.ok ? "OPENED" : "REJECTED", Date.now()],
        ).catch(() => {});
        results.push({ symbol: q.symbol, direction: "BUY", action: r.ok ? "opened" : "rejected", detail: r.ok ? `qty ${requestedQty} @ ${ltp} (floorsheet ${fsQty})` : (r as any).error });
      } else if (q.direction === "SELL") {
        const requestedQty = 1; // short placeholder qty
        // Log trigger for short
        await execute(
          `INSERT INTO auto_trade_log (symbol, side, trigger_price, trigger_ts, consensus_votes, supporting, requested_qty, floorsheet_qty, filled_qty, pending_qty, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
          [q.symbol, "SELL", ltp, Date.now(), q.sellVotes, JSON.stringify(q.supporting ?? []), requestedQty, fsQty, Math.min(fsQty, requestedQty), Math.max(0, requestedQty - Math.min(fsQty, requestedQty)), "RECORDED", Date.now()],
        ).catch(() => {});
        results.push({ symbol: q.symbol, direction: "SELL", action: "recorded-short", detail: `@ ${ltp} (floorsheet ${fsQty})` });
      }
    }

    // Match pending orders against LTP
    const filled = await matchOrders(ltpMap);

    return NextResponse.json({ ok: true, scanned: scan.scanned, qualified: qualified.length, triggers: results.length, filled, results, at: Date.now() });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message ?? "Failed" }, { status: 500 });
  } finally {
    shared.__autoTradeCronBusy = false;
    // Release the lease so the next run starts cleanly.
    await execute(
      `UPDATE pipeline_run_log SET status = 'completed', completed_at = ? WHERE run_date = ? AND pipeline = 'auto_trade'`,
      [Date.now(), leaseKey],
    ).catch(() => {});
  }
}