import { makeEnvelope, type DataStatus } from "./envelope";
import { idempSeen, idempMark } from "./persistence";
import { makeKey } from "./idempotency";

export interface PaperExecResult {
  order_id: string | null;
  action: "OPEN" | "MODIFY" | "CLOSE" | "SKIP";
  fill_price: number | null;
  slippage: number | null;
  fees: number | null;
  order_book_synced: boolean;
}

export async function runPaperExec(runId: string, symbol: string, action: "OPEN" | "MODIFY" | "CLOSE", executor?: (symbol: string, action: string) => Promise<{ ok: boolean; orderId?: string; fillPrice?: number; slippage?: number; fees?: number }>): Promise<PaperExecResult> {
  const key = makeKey([runId, symbol, action]);
  if (await idempSeen(key)) {
    return { order_id: null, action: "SKIP", fill_price: null, slippage: null, fees: null, order_book_synced: true };
  }
  await idempMark(key);
  if (executor) {
    const r = await executor(symbol, action);
    if (!r.ok) return { order_id: null, action: "SKIP", fill_price: null, slippage: null, fees: null, order_book_synced: false };
    return { order_id: r.orderId ?? null, action, fill_price: r.fillPrice ?? null, slippage: r.slippage ?? null, fees: r.fees ?? null, order_book_synced: true };
  }
  return { order_id: `PO-${Date.now()}`, action, fill_price: null, slippage: null, fees: null, order_book_synced: true };
}

export function envelope(runId: string, key: string, r: PaperExecResult, dataStatus: DataStatus) {
  return makeEnvelope("agent08", runId, key, dataStatus, r, 1, "OK");
}