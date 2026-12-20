import { NextResponse } from "next/server";
import { scanMercury } from "@/lib/mercury/scanner";
import { getCandlesFromDb } from "@/lib/db";
import { createClient } from "@libsql/client";
import path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  // read symbol list + sector from chart.db (read-only)
  let symbols: { symbol: string; sector: string }[] = [];
  try {
    const db = createClient({ url: `file:${path.join(process.cwd(), "data", "chart.db").replace(/\\/g, "/")}` });
    const rows = await db.execute(
      "SELECT symbol, sector FROM symbols WHERE instrument_type = 'Equity' OR instrument_type IS NULL ORDER BY symbol"
    );
    symbols = rows.rows.map((r: any) => ({ symbol: String(r.symbol), sector: r.sector ? String(r.sector) : "UNKNOWN" }));
    await db.close();
  } catch {
    symbols = [];
  }
  if (!symbols.length) return NextResponse.json({ error: "no symbols" }, { status: 500 });

  const results = await Promise.allSettled(
    symbols.map(async ({ symbol, sector }) => {
      const candles = (await getCandlesFromDb(symbol, 60).catch(() => [])) as any[];
      const events = scanMercury(symbol, candles as any, "1D");
      const detected = events.filter((e) => e.status === "DETECTED");
      const total = events.length;
      const last = candles.length ? candles[candles.length - 1] : null;
      const prev = candles.length > 1 ? candles[candles.length - 2] : null;
      const changePct = last && prev && prev.close ? ((last.close - prev.close) / prev.close) * 100 : null;
      const readiness = total ? Math.round((detected.length / total) * 100) : 0;
      const insufficient = candles.length < 2;
      return {
        symbol, sector,
        ltp: last?.close ?? null,
        changePct: changePct == null ? null : Number(changePct.toFixed(2)),
        detected: detected.length,
        total,
        activeSignals: detected.map((e) => e.type),
        readiness,
        gate: readiness >= 75 ? "READY_ALERT" : "SHADOW_ONLY",
        noData: insufficient,
        status: insufficient ? "NO_DATA" : "OK",
        events,
      };
    })
  );

  const ok = results.filter((r) => r.status === "fulfilled").map((r) => (r as PromiseFulfilledResult<any>).value);
  const failed = results.filter((r) => r.status === "rejected").length;
  return NextResponse.json({ scannedAt: Date.now(), count: ok.length, failed, rows: ok });
}
