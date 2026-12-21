import { NextResponse } from "next/server";
import { queryRows } from "@/lib/charting/store";
import { autoFillEarth, earthSignals, listEarthPaper, markEarthPaper } from "@/lib/earth/paper";
import { getCached, setCached, clearCached } from "@/lib/scan-cache";
import type { MBar } from "@/lib/mercury/strategy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const cached = getCached<any>("earth:universe");
  if (cached) return NextResponse.json(cached);
  try {
    const signals = await earthSignals();
    const rows = await queryRows(
      `SELECT d.symbol, d.close FROM ohlcv_daily d JOIN (SELECT symbol, MAX(trade_date) md FROM ohlcv_daily GROUP BY symbol) m ON m.symbol = d.symbol AND m.md = d.trade_date`,
    );
    const ltp = new Map<string, number>();
    for (const r of rows) ltp.set(String(r.symbol), Number(r.close));
    const paper = await listEarthPaper();
    const open = paper.filter((p) => p.status === "OPEN");
    const tracking = open.map((p) => {
      const last = ltp.get(p.symbol) ?? p.entry;
      const risk = Math.max(1e-9, p.entry - p.stop);
      return { ...p, ltp: last, pnlPct: ((last - p.entry) / p.entry) * 100, rMultiple: (last - p.entry) / risk };
    });
    const sent = signals.map((s) => {
      const last = ltp.get(s.symbol) ?? s.close;
      return { ...s, ltp: last, distancePct: ((last - s.entry) / Math.max(s.entry, 1e-9)) * 100 };
    });
    const payload = {
      asOf: signals[0]?.date ?? null,
      universe: signals.length,
      sent,
      tracking,
      closed: paper.filter((p) => p.status === "CLOSED").slice(0, 20),
      note: "Earth hybrid: Mercury sweep + Venus SMC confirmation. Long only.",
    };
    setCached("earth:universe", payload, 300000);
    return NextResponse.json(payload);
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message ?? "earth scan failed" }, { status: 500 });
  }
}

export async function POST() {
  try {
    const signals = await earthSignals();
    const rows = await queryRows(
      `SELECT d.symbol, d.close, d.trade_date, d.open, d.high, d.low FROM ohlcv_daily d JOIN (SELECT symbol, MAX(trade_date) md FROM ohlcv_daily GROUP BY symbol) m ON m.symbol = d.symbol AND m.md = d.trade_date`,
    );
    const ltpMap = new Map<string, number>();
    const bars = new Map<string, MBar>();
    for (const r of rows) {
      ltpMap.set(String(r.symbol), Number(r.close));
      bars.set(String(r.symbol), { date: String(r.trade_date), o: Number(r.open), h: Number(r.high), l: Number(r.low), c: Number(r.close), v: 0 });
    }
    await markEarthPaper(bars);
    const near = signals.map((s) => ({ ...s, ltp: ltpMap.get(s.symbol) ?? s.close })).filter((s) => Math.abs(s.entry - s.ltp) / Math.max(s.entry, 1e-9) <= 0.03);
    const fill = await autoFillEarth(near);
    const paper = await listEarthPaper();
    clearCached("earth:universe");
    return NextResponse.json({ ok: true, filled: fill.opened.length, paper: paper.slice(0, 60) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message ?? "earth scan failed" }, { status: 500 });
  }
}
