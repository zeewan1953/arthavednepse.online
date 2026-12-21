import "server-only";
import { queryRows, runStatement } from "../charting/store";
import { cleanBars, marketStates, marketAsOf } from "../scanner2/entry";
import { indicatorPoints, evaluateVenus } from "../venus/indicator";
import { MERCURY_CONFIG, detectSignal, marketTrend, prepareSeries } from "../mercury/strategy";
import type { Bar } from "../scanner2/types";
import type { MBar } from "../mercury/strategy";

export type EarthPaperRow = {
  id: string; symbol: string; side: "LONG"; entry: number; stop: number; target1: number; target2: number;
  qty: number; status: "OPEN" | "CLOSED"; opened: string; closed: string | null; exitPrice: number | null;
  reason: string | null; updated: string;
};

const START_EQUITY = 1_000_000;
let ready = false;

async function ensure() {
  if (ready) return;
  await runStatement(
    `CREATE TABLE IF NOT EXISTS earth_paper (
       id TEXT PRIMARY KEY, symbol TEXT NOT NULL, side TEXT NOT NULL,
       entry REAL NOT NULL, stop REAL NOT NULL, target1 REAL NOT NULL, target2 REAL NOT NULL,
       qty INTEGER NOT NULL, status TEXT NOT NULL, opened TEXT NOT NULL, closed TEXT,
       exit_price REAL, reason TEXT, updated TEXT NOT NULL)`,
  );
  ready = true;
}

export async function listEarthPaper(): Promise<EarthPaperRow[]> {
  await ensure();
  const rows = await queryRows("SELECT * FROM earth_paper ORDER BY opened DESC");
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
  const rows = await listEarthPaper();
  const today = new Date().toISOString().slice(0, 10);
  let pnl = 0;
  for (const r of rows) {
    if (r.status !== "CLOSED" || !r.closed || !r.closed.startsWith(today) || r.exitPrice == null) continue;
    pnl += (r.exitPrice - r.entry) * r.qty;
  }
  return (pnl / START_EQUITY) * 100;
}

export type EarthSignal = {
  symbol: string; sector: string; date: string; close: number; entry: number; stop: number;
  target1: number; target2: number; atr: number; riskPct: number; reasons: string[];
};

export async function earthSignals(): Promise<EarthSignal[]> {
  const from = new Date(Date.now() - 520 * 86400000).toISOString().slice(0, 10);
  const rows = await queryRows(
    `SELECT d.symbol, d.trade_date, d.open, d.high, d.low, d.close, d.volume, s.sector
     FROM ohlcv_daily d JOIN symbols s ON s.symbol = d.symbol
     WHERE d.trade_date >= ? AND s.kind = 'stock' ORDER BY d.symbol, d.trade_date`,
    [from],
  );
  const idx = await queryRows(
    `SELECT trade_date, open, high, low, close, volume FROM ohlcv_daily
     WHERE symbol = 'NEPSE INDEX' AND trade_date >= ? ORDER BY trade_date`,
    [from],
  );
  const bySymbol = new Map<string, { sector: string; bars: Bar[] }>();
  const mBarsBySymbol = new Map<string, MBar[]>();
  for (const r of rows) {
    const symbol = String(r.symbol);
    let g = bySymbol.get(symbol);
    if (!g) { g = { sector: String(r.sector ?? "Unknown"), bars: [] }; bySymbol.set(symbol, g); }
    g.bars.push({ date: String(r.trade_date), o: Number(r.open), h: Number(r.high), l: Number(r.low), c: Number(r.close), v: Number(r.volume ?? 0) });
    let m = mBarsBySymbol.get(symbol);
    if (!m) { m = []; mBarsBySymbol.set(symbol, m); }
    m.push({ date: String(r.trade_date), o: Number(r.open), h: Number(r.high), l: Number(r.low), c: Number(r.close), v: Number(r.volume ?? 0) });
  }
  const indexBars = idx.map((r) => ({ date: String(r.trade_date), o: Number(r.open), h: Number(r.high), l: Number(r.low), c: Number(r.close), v: Number(r.volume ?? 0) }));
  const market = marketTrend(indexBars);
  const marketState = marketStates(indexBars as Bar[]);
  const out: EarthSignal[] = [];
  for (const [symbol, g] of bySymbol) {
    const bars = cleanBars(g.bars).slice(-320);
    if (bars.length < 220) continue;
    const mBars = (mBarsBySymbol.get(symbol) ?? []).slice(-320);
    const mercury = detectSignal(symbol, g.sector, mBars, market, MERCURY_CONFIG);
    if (!mercury) continue;
    const points = indicatorPoints(bars);
    const last = bars.at(-1)!;
    const ms = marketAsOf(marketState, last.date);
    const venus = evaluateVenus(bars, points, bars.length - 1, ms);
    if (!venus) continue;
    out.push({
      symbol, sector: g.sector, date: mercury.date, close: mercury.close,
      entry: mercury.entry, stop: mercury.stop, target1: mercury.target1, target2: mercury.target2,
      atr: mercury.atr, riskPct: mercury.riskPct,
      reasons: [
        "Hybrid: Mercury liquidity sweep + Venus SMC confirmation",
        ...mercury.reasons.filter((r) => !r.startsWith("Risk")),
        "Venus: " + venus.reasons.join("; "),
        `Risk ${mercury.riskPct.toFixed(2)}% of equity`,
      ],
    });
  }
  return out.sort((a, b) => a.symbol.localeCompare(b.symbol));
}

export async function autoFillEarth(signals: Array<EarthSignal & { ltp: number }>): Promise<{ opened: EarthPaperRow[]; skipped: Array<{ symbol: string; reason: string }> }> {
  await ensure();
  const open = (await listEarthPaper()).filter((p) => p.status === "OPEN");
  const held = new Set(open.map((p) => p.symbol));
  const opened: EarthPaperRow[] = [];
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
    const riskAmount = START_EQUITY * (sig.riskPct / 100);
    const capAmount = START_EQUITY * (15 / 100);
    const qty = Math.max(0, Math.floor(Math.min(riskAmount / risk, capAmount / sig.entry)));
    if (qty <= 0) { skipped.push({ symbol: sig.symbol, reason: "position size is zero" }); continue; }
    const now = new Date().toISOString();
    const row: EarthPaperRow = {
      id: `ep-${sig.symbol}-${Date.now()}`, symbol: sig.symbol, side: "LONG", entry: sig.entry, stop: sig.stop,
      target1: sig.target1, target2: sig.target2, qty, status: "OPEN", opened: sig.date, closed: null,
      exitPrice: null, reason: null, updated: now,
    };
    await runStatement(
      `INSERT INTO earth_paper (id, symbol, side, entry, stop, target1, target2, qty, status, opened, closed, exit_price, reason, updated)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, NULL, NULL, NULL, ?)`,
      [row.id, row.symbol, row.side, row.entry, row.stop, row.target1, row.target2, row.qty, row.opened, now],
    );
    opened.push(row);
    held.add(sig.symbol);
  }
  return { opened, skipped };
}

export async function markEarthPaper(bars: Map<string, MBar>): Promise<EarthPaperRow[]> {
  await ensure();
  const open = (await listEarthPaper()).filter((p) => p.status === "OPEN");
  const closed: EarthPaperRow[] = [];
  const now = new Date().toISOString();
  for (const p of open) {
    const bar = bars.get(p.symbol);
    if (!bar) continue;
    let stop = p.stop;
    let reason: string | null = null;
    let exit: number | null = null;
    const r = (bar.c - p.entry) / Math.max(p.entry - p.stop, 1e-9);
    if (bar.l <= stop) { reason = "STOP"; exit = stop; }
    else if (bar.h >= p.target2) { reason = "TARGET 2"; exit = p.target2; }
    else if (bar.h >= p.target1) { reason = "TARGET 1"; exit = p.target1; }
    else {
      const atr = Math.max(0.01, (p.entry - p.stop) / 1.5);
      if (r >= 1) stop = Math.max(stop, p.entry);
      if (r >= 1.5) stop = Math.max(stop, bar.h - 1.5 * atr);
      if (stop > p.stop) await runStatement("UPDATE earth_paper SET stop = ?, updated = ? WHERE id = ?", [stop, now, p.id]);
    }
    if (exit == null) continue;
    await runStatement("UPDATE earth_paper SET status='CLOSED', closed=?, exit_price=?, reason=?, updated=? WHERE id=?", [bar.date, exit, reason, now, p.id]);
    closed.push({ ...p, status: "CLOSED", closed: bar.date, exitPrice: exit, reason, updated: now });
  }
  return closed;
}
