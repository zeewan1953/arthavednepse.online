import { execute, one } from "@/lib/db";
import { getStock, isDataFresh } from "@/lib/atharv/interface";
import { placeOrder } from "@/lib/paper-trading/matcher";
import { ensureAccount } from "@/lib/paper-trading/matcher";

export type AutoExecResult = {
  plansChecked: number;
  ordersCreated: number;
  rejected: { symbol: string; reason: string }[];
};

export async function autoCreatePaperOrders(): Promise<AutoExecResult> {
  const result: AutoExecResult = { plansChecked: 0, ordersCreated: 0, rejected: [] };
  if (!isDataFresh()) return result;

  const account = await ensureAccount();
  const rows = await execute(
    "SELECT * FROM paper_trade_plan WHERE order_id IS NULL AND lifecycle_status IN ('BUY_CONFIRMED','WATCHLIST','SETUP_FORMING','ACTIVE')",
  );
  for (const r of rows.rows) {
    result.plansChecked++;
    const symbol = String(r.symbol);
    const positionType = String(r.position_type ?? "LONG");
    // Only LONG executable on NEPSE
    if (positionType !== "LONG") {
      result.rejected.push({ symbol, reason: "short/bearish not executable" });
      continue;
    }
    const stock = getStock(symbol);
    const price = Number(stock?.close);
    if (!stock || !Number.isFinite(price) || price <= 0) {
      result.rejected.push({ symbol, reason: "symbol data unavailable" });
      continue;
    }
    const entryLow = Number(r.entry_zone_low ?? r.entry_price);
    const entryHigh = Number(r.entry_zone_high ?? r.entry_price);
    // entry condition: price within entry zone
    if (price < entryLow || price > entryHigh) {
      result.rejected.push({ symbol, reason: "entry condition not met" });
      continue;
    }
    // duplicate order check
    const dup = await execute(
      "SELECT 1 FROM paper_order WHERE symbol = ? AND status = 'PENDING' LIMIT 1",
      [symbol],
    );
    if (dup.rows.length) {
      result.rejected.push({ symbol, reason: "duplicate pending order" });
      continue;
    }
    const qty = Number(r.position_size ?? 0);
    if (qty <= 0) {
      result.rejected.push({ symbol, reason: "invalid position size" });
      continue;
    }
    const limitPrice = Number(r.entry_price);
    const res = await placeOrder(account.id, symbol, "BUY", limitPrice, qty);
    if (!res.ok) {
      result.rejected.push({ symbol, reason: res.error });
      continue;
    }
    // link order to plan
    await execute("UPDATE paper_trade_plan SET order_id = ?, updated_at = ? WHERE trade_uid = ?", [
      res.order.id,
      Date.now(),
      String(r.trade_uid),
    ]);
    result.ordersCreated++;
  }
  return result;
}
