import "server-only";
import { queryRows, runStatement } from "../charting/store";
import { cleanBars, marketStates, marketAsOf } from "../scanner2/entry";
import { indicatorPoints, evaluateVenus, classifySignal, isSellSignal } from "./indicator";
import type { Bar } from "../scanner2/types";
import { resample1h } from "../signals/mtfEngine";
import type { MBar } from "../mercury/strategy";

export type VenusPaperRow = {
  id: string; symbol: string; side: "LONG"; entry: number; stop: number; target1: number; target2: number;
  qty: number; status: "OPEN" | "CLOSED"; opened: string; closed: string | null; exitPrice: number | null;
  reason: string | null; updated: string;
};

const START_EQUITY = 1_000_000;
let ready = false;

async function ensure() {
  if (ready) return;
  await runStatement(
    `CREATE TABLE IF NOT EXISTS venus_paper (
       id TEXT PRIMARY KEY, symbol TEXT NOT NULL, side TEXT NOT NULL,
       entry REAL NOT NULL, stop REAL NOT NULL, target1 REAL NOT NULL, target2 REAL NOT NULL,
       qty INTEGER NOT NULL, status TEXT NOT NULL, opened TEXT NOT NULL, closed TEXT,
       exit_price REAL, reason TEXT, updated TEXT NOT NULL)`,
  );
  ready = true;
}

export async function listVenusPaper(): Promise<VenusPaperRow[]> {
  await ensure();
  const rows = await queryRows("SELECT * FROM venus_paper ORDER BY opened DESC");
  return rows.map((r) => ({
    id: String(r.id), symbol: String(r.symbol), side: "LONG",
    entry: Number(r.entry), stop: Number(r.stop), target1: Number(r.target1), target2: Number(r.target2),
    qty: Number(r.qty), status: String(r.status) === "CLOSED" ? "CLOSED" : "OPEN",
    opened: String(r.opened), closed: r.closed ? String(r.closed) : null,
    exitPrice: r.exit_price == null ? null : Number(r.exit_price),
    reason: r.reason ? String(r.reason) : null, updated: String(r.updated),
  }));
}

function isTradingSession(): boolean {
  const npt = new Date(Date.now() + (5 * 60 + 45) * 60000);
  const mins = npt.getUTCHours() * 60 + npt.getUTCMinutes();
  return mins >= 11 * 60 && mins <= 15 * 60;
}

async function todayLossPct(): Promise<number> {
  const rows = await listVenusPaper();
  const today = new Date().toISOString().slice(0, 10);
  let pnl = 0;
  for (const r of rows) {
    if (r.status !== "CLOSED" || !r.closed || !r.closed.startsWith(today) || r.exitPrice == null) continue;
    pnl += (r.exitPrice - r.entry) * r.qty;
  }
  return (pnl / START_EQUITY) * 100;
}

export type VenusSignal = {
  symbol: string; sector: string; date: string; close: number; entry: number; stop: number;
  target1: number; target2: number; atr: number; reasons: string[];
};

export type VenusSellSignal = {
  symbol: string; sector: string; date: string; close: number; reasons: string[];
};

export type VenusScanResult = { buy: VenusSignal[]; sell: VenusSellSignal[] };

export async function venusScan(): Promise<VenusScanResult> {
  // 1-hour timeframe: resample intraday 1-minute bars to 1H and run the same
  // Supertrend + TMA/DMA logic on hourly candles.
  const maxTsRow = await queryRows(`SELECT MAX(ts) AS m FROM intraday_candles`);
  const maxTs = Number(maxTsRow[0]?.m ?? 0);
  const cutoff = maxTs - 14 * 86400;
  const rows = await queryRows(
    `SELECT i.symbol, i.ts, i.open, i.high, i.low, i.close, i.volume, s.sector
     FROM intraday_candles i JOIN symbols s ON s.symbol = i.symbol
     WHERE s.kind = 'stock' AND i.ts >= ? ORDER BY i.symbol, i.ts`,
    [cutoff],
  );
  const idxRows = await queryRows(
    `SELECT ts, open, high, low, close, volume FROM intraday_candles
     WHERE symbol = 'NEPSE INDEX' AND ts >= ? ORDER BY ts`,
    [cutoff],
  );
  // Daily NEPSE index for the market regime (carried to hourly bars by date).
  const dailyIdx = await queryRows(
    `SELECT trade_date, open, high, low, close, volume FROM ohlcv_daily
     WHERE symbol = 'NEPSE INDEX' ORDER BY trade_date`,
  );
  const indexBars = dailyIdx.map((r) => ({ date: String(r.trade_date), o: Number(r.open), h: Number(r.high), l: Number(r.low), c: Number(r.close), v: Number(r.volume ?? 0) }));
  const market = marketStates(indexBars as Bar[]);

  const bySymbol = new Map<string, { sector: string; rows: Array<{ ts: number; open: number; high: number; low: number; close: number; volume: number }> }>();
  for (const r of rows) {
    const symbol = String(r.symbol);
    let g = bySymbol.get(symbol);
    if (!g) { g = { sector: String(r.sector ?? "Unknown"), rows: [] }; bySymbol.set(symbol, g); }
    g.rows.push({ ts: Number(r.ts), open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close), volume: Number(r.volume ?? 0) });
  }
  const indexHourlyRows = idxRows.map((r) => ({ ts: Number(r.ts), open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close), volume: Number(r.volume ?? 0) }));
  const indexHourly = resample1h(indexHourlyRows);

  const buy: VenusSignal[] = [];
  const sell: VenusSellSignal[] = [];
  for (const [symbol, g] of bySymbol) {
    const hourly = resample1h(g.rows);
    const bars: Bar[] = hourly.map((h) => ({ date: h.date, o: h.open, h: h.high, l: h.low, c: h.close, v: h.volume }));
    if (bars.length < 30) continue;
    const points = indicatorPoints(bars);
    const last = bars.at(-1)!;
    const ms = marketAsOf(market, last.date);
    const d = evaluateVenus(bars, points, bars.length - 1, ms);
    if (d) {
      buy.push({
        symbol, sector: g.sector, date: d.date, close: d.close,
        entry: d.entryHigh!, stop: d.stop!, target1: d.target1!, target2: d.target2!,
        atr: d.atr, reasons: d.reasons,
      });
    }
    if (isSellSignal(points, bars.length - 1)) {
      sell.push({ symbol, sector: g.sector, date: last.date, close: last.c, reasons: ["Supertrend bearish or TMA below DMA"] });
    }
  }
  buy.sort((a, b) => a.symbol.localeCompare(b.symbol));
  sell.sort((a, b) => a.symbol.localeCompare(b.symbol));
  return { buy, sell };
}

export async function venusSignals(): Promise<VenusSignal[]> {
  return (await venusScan()).buy;
}

export async function venusSellSignals(): Promise<VenusSellSignal[]> {
  return (await venusScan()).sell;
}

export async function autoFillVenus(signals: Array<VenusSignal & { ltp: number }>): Promise<{ opened: VenusPaperRow[]; skipped: Array<{ symbol: string; reason: string }> }> {
  await ensure();
  const open = (await listVenusPaper()).filter((p) => p.status === "OPEN");
  const held = new Set(open.map((p) => p.symbol));
  const opened: VenusPaperRow[] = [];
  const skipped: Array<{ symbol: string; reason: string }> = [];
  if (!isTradingSession()) return { opened: [], skipped: [{ symbol: "ALL", reason: "outside NEPSE trading session" }] };
  if (await todayLossPct() <= -2) return { opened: [], skipped: [{ symbol: "ALL", reason: "daily drawdown circuit breaker triggered" }] };
  for (const sig of signals) {
    if (open.length + opened.length >= 8) break;
    if (held.has(sig.symbol)) continue;
    const distance = Math.abs(sig.entry - sig.ltp) / Math.max(sig.entry, 1e-9);
    if (distance > 0.03) { skipped.push({ symbol: sig.symbol, reason: `LTP ${sig.ltp} is ${(distance * 100).toFixed(1)}% away` }); continue; }
    const risk = sig.entry - sig.stop;
    if (risk <= 0) continue;
    const riskAmount = START_EQUITY * (0.75 / 100);
    const capAmount = START_EQUITY * (15 / 100);
    const qty = Math.max(0, Math.floor(Math.min(riskAmount / risk, capAmount / sig.entry)));
    if (qty <= 0) { skipped.push({ symbol: sig.symbol, reason: "position size is zero" }); continue; }
    const now = new Date().toISOString();
    const row: VenusPaperRow = {
      id: `vp-${sig.symbol}-${Date.now()}`, symbol: sig.symbol, side: "LONG", entry: sig.entry, stop: sig.stop,
      target1: sig.target1, target2: sig.target2, qty, status: "OPEN", opened: sig.date, closed: null,
      exitPrice: null, reason: null, updated: now,
    };
    await runStatement(
      `INSERT INTO venus_paper (id, symbol, side, entry, stop, target1, target2, qty, status, opened, closed, exit_price, reason, updated)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, NULL, NULL, NULL, ?)`,
      [row.id, row.symbol, row.side, row.entry, row.stop, row.target1, row.target2, row.qty, row.opened, now],
    );
    opened.push(row);
    held.add(sig.symbol);
  }
  return { opened, skipped };
}

export async function markVenusPaper(bars: Map<string, MBar>, sellSymbols?: Set<string>): Promise<VenusPaperRow[]> {
  await ensure();
  const open = (await listVenusPaper()).filter((p) => p.status === "OPEN");
  const closed: VenusPaperRow[] = [];
  const now = new Date().toISOString();
  for (const p of open) {
    const bar = bars.get(p.symbol);
    if (!bar) continue;
    let stop = p.stop;
    let reason: string | null = null;
    let exit: number | null = null;
    const r = (bar.c - p.entry) / Math.max(p.entry - p.stop, 1e-9);
    if (sellSymbols && sellSymbols.has(p.symbol)) { reason = "SELL SIGNAL"; exit = bar.c; }
    else if (bar.l <= stop) { reason = "STOP"; exit = stop; }
    else if (bar.h >= p.target2) { reason = "TARGET 2"; exit = p.target2; }
    else if (bar.h >= p.target1) { reason = "TARGET 1"; exit = p.target1; }
    else {
      const atr = Math.max(0.01, (p.entry - p.stop) / 1.5);
      if (r >= 1) stop = Math.max(stop, p.entry);
      if (r >= 1.5) stop = Math.max(stop, bar.h - 1.5 * atr);
      if (stop > p.stop) await runStatement("UPDATE venus_paper SET stop = ?, updated = ? WHERE id = ?", [stop, now, p.id]);
    }
    if (exit == null) continue;
    await runStatement("UPDATE venus_paper SET status='CLOSED', closed=?, exit_price=?, reason=?, updated=? WHERE id=?", [bar.date, exit, reason, now, p.id]);
    closed.push({ ...p, status: "CLOSED", closed: bar.date, exitPrice: exit, reason, updated: now });
  }
  return closed;
}
