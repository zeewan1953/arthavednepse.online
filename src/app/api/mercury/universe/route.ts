import { NextResponse } from "next/server";
import { queryRows } from "@/lib/charting/store";
import {
  MERCURY_CONFIG,
  detectAt,
  fvgAt,
  marketTrend,
  msbAt,
  prepareSeries,
  sweepAt,
  type MBar,
  type MercurySignal,
} from "@/lib/mercury/strategy";
import { autoFillMercury, listMercuryPaper, markMercuryPaper } from "@/lib/mercury/paper";
import { threeTierScan } from "@/lib/mercury/three-tier";
import { getCached, setCached, clearCached } from "@/lib/scan-cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const SUSPENDED = false;

type UniverseRow = { symbol: string; sector: string; kind: string; bars: MBar[] };

async function loadUniverse(): Promise<{ symbols: UniverseRow[]; index: MBar[]; asOf: string }> {
  const from = new Date(Date.now() - 520 * 86400000).toISOString().slice(0, 10);
  const rows = await queryRows(
    `SELECT d.symbol, d.trade_date, d.open, d.high, d.low, d.close, d.volume, s.sector, s.kind
     FROM ohlcv_daily d JOIN symbols s ON s.symbol = d.symbol
     WHERE d.trade_date >= ? AND s.kind = 'stock'
     ORDER BY d.symbol, d.trade_date`,
    [from],
  );
  // One index series only. Mixing two symbols would corrupt the SMA state.
  let idx = await queryRows(
    `SELECT trade_date, open, high, low, close, volume FROM ohlcv_daily
     WHERE symbol = 'NEPSE INDEX' AND trade_date >= ? ORDER BY trade_date`,
    [from],
  );
  if (idx.length === 0) {
    idx = await queryRows(
      `SELECT trade_date, open, high, low, close, volume FROM ohlcv_daily
       WHERE symbol = 'NEPSE' AND trade_date >= ? ORDER BY trade_date`,
      [from],
    );
  }
  const bySymbol = new Map<string, UniverseRow>();
  for (const r of rows) {
    const symbol = String(r.symbol);
    let g = bySymbol.get(symbol);
    if (!g) {
      g = { symbol, sector: String(r.sector ?? "Unknown"), kind: String(r.kind ?? "stock"), bars: [] };
      bySymbol.set(symbol, g);
    }
    g.bars.push({
      date: String(r.trade_date),
      o: Number(r.open),
      h: Number(r.high),
      l: Number(r.low),
      c: Number(r.close),
      v: Number(r.volume ?? 0),
    });
  }
  const index: MBar[] = idx.map((r) => ({
    date: String(r.trade_date),
    o: Number(r.open),
    h: Number(r.high),
    l: Number(r.low),
    c: Number(r.close),
    v: Number(r.volume ?? 0),
  }));
  const asOf = index.at(-1)?.date ?? "";
  return { symbols: [...bySymbol.values()], index, asOf };
}

type SentView = MercurySignal & { ltp: number; distancePct: number; status: "SENT" };
type UpcomingView = {
  symbol: string;
  sector: string;
  ltp: number;
  low20: number;
  distancePct: number;
  atrPct: number;
  reasons: string[];
};

function recentSignals(symbols: UniverseRow[], market: ReturnType<typeof marketTrend>, days: number): MercurySignal[] {
  const out: MercurySignal[] = [];
  for (const s of symbols) {
    const p = prepareSeries(s.bars, MERCURY_CONFIG);
    const start = Math.max(MERCURY_CONFIG.trendSlow + 20, p.bars.length - days);
    for (let i = start; i < p.bars.length; i++) {
      const sig = detectAt(p, i, s.symbol, s.sector, market, MERCURY_CONFIG);
      if (sig) out.push(sig);
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.symbol.localeCompare(b.symbol));
}

function upcoming(symbols: UniverseRow[], market: ReturnType<typeof marketTrend>): UpcomingView[] {
  const out: UpcomingView[] = [];
  for (const s of symbols) {
    const p = prepareSeries(s.bars, MERCURY_CONFIG);
    const i = p.bars.length - 1;
    if (i < MERCURY_CONFIG.trendSlow + 20) continue;
    const b = p.bars[i];
    const state = market.get(b.date);
    if (!state || state === "BEAR") continue;
    if (b.c < MERCURY_CONFIG.minPrice) continue;
    const atr = p.atr[i];
    if (!(atr > 0)) continue;
    const atrPct = (atr / b.c) * 100;
    if (atrPct < MERCURY_CONFIG.minAtrPct || atrPct > MERCURY_CONFIG.maxAtrPct) continue;
    if ((b.turnover ?? b.c * b.v) < MERCURY_CONFIG.minTurnover) continue;
    const slope = p.emaFast[i] - p.emaFast[i - 10];
    if (!(b.c > p.emaFast[i] && p.emaFast[i] > p.emaSlow[i] && slope > 0)) continue;
    if (!fvgAt(p, i, MERCURY_CONFIG) && !msbAt(p, i, MERCURY_CONFIG)) continue;
    if (sweepAt(p, i, MERCURY_CONFIG)) continue; // already a signal
    let low20 = Infinity;
    for (let j = i - MERCURY_CONFIG.sweepLookback; j < i; j++) low20 = Math.min(low20, p.bars[j].l);
    if (!Number.isFinite(low20) || low20 <= 0) continue;
    const distancePct = ((b.c - low20) / low20) * 100;
    if (distancePct > 3) continue;
    out.push({
      symbol: s.symbol,
      sector: s.sector,
      ltp: b.c,
      low20,
      distancePct,
      atrPct,
      reasons: [
        "Trend up: close above EMA50 above EMA200, rising slope",
        "Fair value gap open in the trend direction",
        `Price is ${distancePct.toFixed(2)}% above the 20-day low (sweep zone)`,
      ],
    });
  }
  return out.sort((a, b) => a.distancePct - b.distancePct).slice(0, 40);
}

export async function POST() {
  if (SUSPENDED) return NextResponse.json({ ok: true, suspended: true, filled: 0, paper: [] });
  try {
    const { symbols, index, asOf } = await loadUniverse();
    const market = marketTrend(index);
    const ltp = new Map(symbols.map((s) => [s.symbol, s.bars.at(-1)?.c ?? 0]));
    const barsBySymbol = new Map(symbols.map((s) => [s.symbol, s.bars.at(-1)!]));

    // Trailing / stop / target on open paper trades, then fill new ones.
    await markMercuryPaper(barsBySymbol);
    const three = await threeTierScan().catch(() => ({ signals: [] as any[] }));
    const near = (three.signals ?? []).map((sig: any) => ({ ...sig, ltp: ltp.get(sig.symbol) ?? sig.close }));
    const fill = await autoFillMercury(near);

    const paper = await listMercuryPaper();
    clearCached("mercury:universe");
    return NextResponse.json({
      ok: true,
      asOf,
      universe: symbols.length,
      filled: fill.opened.length,
      paper: paper.slice(0, 60),
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error)?.message ?? "universe scan failed" }, { status: 500 });
  }
}

export async function GET() {
  if (SUSPENDED) return NextResponse.json({ asOf: null, universe: 0, sent: [], tracking: [], closed: [], upcoming: [], longOnly: true, note: "Mercury engine suspended." });
  const cached = getCached<any>("mercury:universe");
  if (cached) return NextResponse.json(cached);
  try {
    const { symbols, index, asOf } = await loadUniverse();
    const market = marketTrend(index);
    const ltp = new Map(symbols.map((s) => [s.symbol, s.bars.at(-1)?.c ?? 0]));

    const three = await threeTierScan().catch(() => ({ signals: [] as any[] }));
    const sent: SentView[] = (three.signals ?? []).map((sig: any) => {
      const last = ltp.get(sig.symbol) ?? sig.close;
      return { ...sig, ltp: last, distancePct: ((last - sig.entry) / Math.max(sig.entry, 1e-9)) * 100, status: "SENT" as const };
    });

    const paper = await listMercuryPaper();
    const open = paper.filter((p) => p.status === "OPEN");
    const closed = paper.filter((p) => p.status === "CLOSED").slice(0, 20);
    const tracking = open.map((p) => {
      const last = ltp.get(p.symbol) ?? p.entry;
      const risk = p.entry - p.stop;
      return { ...p, ltp: last, pnlPct: ((last - p.entry) / p.entry) * 100, rMultiple: risk > 0 ? (last - p.entry) / risk : 0 };
    });

    const payload = {
      asOf,
      universe: symbols.length,
      sent,
      tracking,
      closed,
      upcoming: [],
      longOnly: true,
      note: "Long only: NEPSE has no short selling. Signals more than 3% above LTP are not filled.",
    };
    setCached("mercury:universe", payload, 300000);
    return NextResponse.json(payload);
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message ?? "universe scan failed" }, { status: 500 });
  }
}
