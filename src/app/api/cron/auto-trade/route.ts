import { NextResponse } from "next/server";
import { db, execute } from "@/lib/db";
import { ensureAccount, getHolding, placeOrder, resolveLtpMap, matchOrders } from "@/lib/paper-trading/matcher";
import { buildStrategyScan, type ScanInput } from "@/lib/strategy-scan";
import { consensusFromScan } from "@/lib/paper-trading/consensus";
import { listStockSymbols, queryRows } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HISTORY_DAYS = 250;
const RISK_PCT = 0.01;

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
    const consensus = consensusFromScan(scan as any);
    const qualified = consensus.filter((c) => c.qualified);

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
        const budget = account.cash_balance * RISK_PCT;
        const requestedQty = Math.max(1, Math.floor(budget / ltp));
        const r = await placeOrder(account.id, q.symbol, "BUY", ltp, requestedQty);
        const pendingQty = r.ok ? requestedQty : 0;
        // Create trade plan so existing monitor handles SL/targets/trailing
        if (r.ok) {
          const tradeUid = `AUTO-${q.symbol}-${Date.now()}`;
          const sl = ltp * 0.95;
          const t1 = ltp * 1.05;
          const t2 = ltp * 1.10;
          const t3 = ltp * 1.15;
          await execute(
            `INSERT INTO paper_trade_plan (trade_uid, symbol, entry_price, entry_zone_low, entry_zone_high, stop_loss_initial, stop_loss_current, target1, target2, target3, position_size, risk_amount, lifecycle_status, position_type, created_at, updated_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [tradeUid, q.symbol, ltp, ltp * 0.995, ltp * 1.005, sl, sl, t1, t2, t3, requestedQty, (ltp - sl) * requestedQty, "BUY_CONFIRMED", "LONG", Date.now(), Date.now()],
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
  }
}