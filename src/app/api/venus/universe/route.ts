import { NextResponse } from "next/server";
import { queryRows } from "@/lib/charting/store";
import { autoFillVenus, listVenusPaper, markVenusPaper, venusScan } from "@/lib/venus/paper";
import { getCached, setCached, clearCached } from "@/lib/scan-cache";
import type { MBar } from "@/lib/mercury/strategy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const cached = getCached<any>("venus:universe");
  if (cached) return NextResponse.json(cached);
  try {
    const scan = await venusScan();
    const signals = scan.buy;
    const sells = scan.sell;
    const ltp = new Map<string, number>();
    // reuse last close per symbol from a single query
    const rows = await queryRows(
      `SELECT i.symbol, i.close FROM intraday_candles i JOIN (SELECT symbol, MAX(ts) maxts FROM intraday_candles GROUP BY symbol) m ON m.symbol = i.symbol AND m.maxts = i.ts`,
    );
    for (const r of rows) ltp.set(String(r.symbol), Number(r.close));
    const paper = await listVenusPaper();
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
      sell: sells.map((s) => ({ ...s, ltp: ltp.get(s.symbol) ?? s.close })),
      tracking,
      closed: paper.filter((p) => p.status === "CLOSED").slice(0, 20),
      note: "Venus: signal engine. Long only.",
    };
    setCached("venus:universe", payload, 300000);
    return NextResponse.json(payload);
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message ?? "venus scan failed" }, { status: 500 });
  }
}

export async function POST() {
  try {
    const scan = await venusScan();
    const signals = scan.buy;
    const sells = scan.sell;
    const sellSymbols = new Set(sells.map((s) => s.symbol));
    const ltpMap = new Map<string, number>();
    const rows = await queryRows(
      `SELECT i.symbol, i.close FROM intraday_candles i JOIN (SELECT symbol, MAX(ts) maxts FROM intraday_candles GROUP BY symbol) m ON m.symbol = i.symbol AND m.maxts = i.ts`,
    );
    for (const r of rows) ltpMap.set(String(r.symbol), Number(r.close));
    const bars = new Map<string, MBar>();
    const lastRows = await queryRows(
      `SELECT i.symbol, i.ts, i.open, i.high, i.low, i.close FROM intraday_candles i JOIN (SELECT symbol, MAX(ts) maxts FROM intraday_candles GROUP BY symbol) m ON m.symbol = i.symbol AND m.maxts = i.ts`,
    );
    for (const r of lastRows) bars.set(String(r.symbol), { date: new Date(Number(r.ts) * 1000).toISOString().slice(0, 10), o: Number(r.open), h: Number(r.high), l: Number(r.low), c: Number(r.close), v: 0 });
    await markVenusPaper(bars, sellSymbols);
    const near = signals.map((s) => ({ ...s, ltp: ltpMap.get(s.symbol) ?? s.close })).filter((s) => Math.abs(s.entry - s.ltp) / Math.max(s.entry, 1e-9) <= 0.03);
    const fill = await autoFillVenus(near);
    const paper = await listVenusPaper();
    clearCached("venus:universe");
    return NextResponse.json({ ok: true, filled: fill.opened.length, paper: paper.slice(0, 60) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message ?? "venus scan failed" }, { status: 500 });
  }
}
