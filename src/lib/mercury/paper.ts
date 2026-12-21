import "server-only";
import { queryRows, runStatement } from "../charting/store";
import { MERCURY_CONFIG, type MBar, type MercurySignal } from "./strategy";

export type MercuryPaperRow = {
  id: string;
  symbol: string;
  side: "LONG";
  entry: number;
  stop: number;
  target1: number;
  target2: number;
  qty: number;
  status: "OPEN" | "CLOSED";
  opened: string;
  closed: string | null;
  exitPrice: number | null;
  reason: string | null;
  updated: string;
};

const START_EQUITY = 1_000_000;
let ready = false;

function isTradingSession(): boolean {
  const npt = new Date(Date.now() + (5 * 60 + 45) * 60000);
  const mins = npt.getUTCHours() * 60 + npt.getUTCMinutes();
  return mins >= 11 * 60 && mins <= 15 * 60;
}

async function todayLossPct(): Promise<number> {
  const rows = await listMercuryPaper();
  const today = new Date().toISOString().slice(0, 10);
  let pnl = 0;
  for (const r of rows) {
    if (r.status !== "CLOSED" || !r.closed || !r.closed.startsWith(today) || r.exitPrice == null) continue;
    pnl += (r.exitPrice - r.entry) * r.qty;
  }
  return (pnl / START_EQUITY) * 100;
}

async function ensure() {
  if (ready) return;
  await runStatement(
    `CREATE TABLE IF NOT EXISTS mercury_paper (
       id TEXT PRIMARY KEY, symbol TEXT NOT NULL, side TEXT NOT NULL,
       entry REAL NOT NULL, stop REAL NOT NULL, target1 REAL NOT NULL, target2 REAL NOT NULL,
       qty INTEGER NOT NULL, status TEXT NOT NULL, opened TEXT NOT NULL, closed TEXT,
       exit_price REAL, reason TEXT, updated TEXT NOT NULL)`,
  );
  ready = true;
}

export async function listMercuryPaper(): Promise<MercuryPaperRow[]> {
  await ensure();
  const rows = await queryRows("SELECT * FROM mercury_paper ORDER BY opened DESC");
  return rows.map((r) => ({
    id: String(r.id),
    symbol: String(r.symbol),
    side: "LONG",
    entry: Number(r.entry),
    stop: Number(r.stop),
    target1: Number(r.target1),
    target2: Number(r.target2),
    qty: Number(r.qty),
    status: String(r.status) === "CLOSED" ? "CLOSED" : "OPEN",
    opened: String(r.opened),
    closed: r.closed ? String(r.closed) : null,
    exitPrice: r.exit_price == null ? null : Number(r.exit_price),
    reason: r.reason ? String(r.reason) : null,
    updated: String(r.updated),
  }));
}

/**
 * Open a paper long for each signal that is still close to its trigger price.
 * Long only: NEPSE has no short selling. Signals far above LTP are skipped.
 */
export async function autoFillMercury(
  signals: Array<MercurySignal & { ltp: number }>,
): Promise<{ opened: MercuryPaperRow[]; skipped: Array<{ symbol: string; reason: string }> }> {
  await ensure();
  const open = (await listMercuryPaper()).filter((p) => p.status === "OPEN");
  const held = new Set(open.map((p) => p.symbol));
  // Session filter: NEPSE opens at 11:00 NPT. Skip auto fills outside the session.
  if (!isTradingSession()) return { opened: [], skipped: [{ symbol: "ALL", reason: "outside NEPSE trading session (11:00-15:00 NPT)" }] };
  // Daily drawdown circuit breaker: stop opening after a 2% loss today.
  if (await todayLossPct() <= -2) return { opened: [], skipped: [{ symbol: "ALL", reason: "daily drawdown circuit breaker triggered (>=2% loss today)" }] };
  const opened: MercuryPaperRow[] = [];
  const skipped: Array<{ symbol: string; reason: string }> = [];
  const equity = START_EQUITY;
  const now = new Date().toISOString();

  for (const sig of signals) {
    if (open.length + opened.length >= MERCURY_CONFIG.maxPositions) break;
    if (held.has(sig.symbol)) continue;
    const distance = Math.abs(sig.entry - sig.ltp) / Math.max(sig.entry, 1e-9);
    if (distance > 0.03) {
      skipped.push({ symbol: sig.symbol, reason: `LTP ${sig.ltp} is ${(distance * 100).toFixed(1)}% away from the signal price ${sig.entry}` });
      continue;
    }
    const risk = sig.entry - sig.stop;
    if (risk <= 0) continue;
    const riskAmount = equity * (sig.riskPct / 100);
    const capAmount = equity * (MERCURY_CONFIG.maxPositionPct / 100);
    const qty = Math.max(0, Math.floor(Math.min(riskAmount / risk, capAmount / sig.entry)));
    if (qty <= 0) {
      skipped.push({ symbol: sig.symbol, reason: "position size is zero" });
      continue;
    }
    const row: MercuryPaperRow = {
      id: `mp-${sig.symbol}-${Date.now()}`,
      symbol: sig.symbol,
      side: "LONG",
      entry: sig.entry,
      stop: sig.stop,
      target1: sig.target1,
      target2: sig.target2,
      qty,
      status: "OPEN",
      opened: sig.date,
      closed: null,
      exitPrice: null,
      reason: null,
      updated: now,
    };
    await runStatement(
      `INSERT INTO mercury_paper (id, symbol, side, entry, stop, target1, target2, qty, status, opened, closed, exit_price, reason, updated)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, NULL, NULL, NULL, ?)`,
      [row.id, row.symbol, row.side, row.entry, row.stop, row.target1, row.target2, row.qty, row.opened, now],
    );
    opened.push(row);
    held.add(sig.symbol);
  }
  return { opened, skipped };
}

/**
 * Mark open paper positions with the newest daily bar and apply stop, targets
 * and the trailing rule. Returns the rows that closed.
 */
export async function markMercuryPaper(bars: Map<string, MBar>): Promise<MercuryPaperRow[]> {
  await ensure();
  const open = (await listMercuryPaper()).filter((p) => p.status === "OPEN");
  const closed: MercuryPaperRow[] = [];
  const now = new Date().toISOString();
  for (const p of open) {
    const bar = bars.get(p.symbol);
    if (!bar) continue;
    let stop = p.stop;
    let reason: string | null = null;
    let exit: number | null = null;
    const r = (bar.c - p.entry) / (p.entry - p.stop);
    if (bar.l <= stop) {
      reason = "STOP";
      exit = stop;
    } else if (bar.h >= p.target2) {
      reason = "TARGET 2";
      exit = p.target2;
    } else if (bar.h >= p.target1) {
      reason = "TARGET 1";
      exit = p.target1;
    } else {
      // Trail only after the trade is in profit: break-even at 1R, then 1.5 ATR.
      const atr = Math.max(0.01, (p.entry - p.stop) / MERCURY_CONFIG.stopAtrMult);
      if (r >= 1) stop = Math.max(stop, p.entry);
      if (r >= 1.5) stop = Math.max(stop, bar.h - MERCURY_CONFIG.trailAtr * atr);
      if (stop > p.stop) {
        await runStatement("UPDATE mercury_paper SET stop = ?, updated = ? WHERE id = ?", [stop, now, p.id]);
      }
    }
    if (exit == null) continue;
    await runStatement(
      "UPDATE mercury_paper SET status='CLOSED', closed=?, exit_price=?, reason=?, updated=? WHERE id=?",
      [bar.date, exit, reason, now, p.id],
    );
    closed.push({ ...p, status: "CLOSED", closed: bar.date, exitPrice: exit, reason, updated: now });
  }
  return closed;
}
