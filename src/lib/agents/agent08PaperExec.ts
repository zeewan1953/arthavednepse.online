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

export async function runPaperExec(runId: string, symbol: string, action: "OPEN" | "MODIFY" | "CLOSE"): Promise<PaperExecResult> {
  const key = makeKey([runId, symbol, action]);
  if (await idempSeen(key)) {
    return { order_id: null, action: "SKIP", fill_price: null, slippage: null, fees: null, order_book_synced: true };
  }
  await idempMark(key);
  // Adapter: real order placement delegated to existing paper-trading matcher by caller.
  return { order_id: `PO-${Date.now()}`, action, fill_price: null, slippage: null, fees: null, order_book_synced: true };
}

export function envelope(runId: string, key: string, r: PaperExecResult, dataStatus: DataStatus) {
  return makeEnvelope("agent08", runId, key, dataStatus, r, 1, "OK");
}