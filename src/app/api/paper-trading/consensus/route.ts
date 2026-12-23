import { NextResponse } from "next/server";
import { listStockSymbols, queryRows } from "@/lib/charting/store";
import { buildStrategyScan, type ScanInput } from "@/lib/strategy-scan";
import type { Bar } from "@/lib/charting/indicators";
import { consensusFromScan, CONSENSUS_THRESHOLD, agreementConsensus, TRADE_AGREEMENT } from "@/lib/paper-trading/consensus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HISTORY_DAYS = 250;

export async function GET() {
  try {
    const symbols = await listStockSymbols();
    const meta = new Map(symbols.map((s) => [s.symbol, s] as const));
    const symList = symbols.map((s) => s.symbol);

    const maxRows = await queryRows("SELECT MAX(trade_date) AS d FROM ohlcv_daily", []).catch(() => [] as any[]);
    const maxDate = String((maxRows as any[])?.[0]?.d ?? "");
    const fromDate = maxDate
      ? new Date(Date.parse(maxDate + "T00:00:00Z") - HISTORY_DAYS * 86400000).toISOString().slice(0, 10)
      : "";

    const rows = symList.length && maxDate
      ? await queryRows(
          `SELECT symbol, trade_date, open, high, low, close, volume FROM ohlcv_daily
            WHERE trade_date >= ? AND trade_date <= ? ORDER BY symbol, trade_date`,
          [fromDate, maxDate],
        ).catch(() => [] as any[])
      : [];

    const bySymbol = new Map<string, Bar[]>();
    for (const r of rows as any[]) {
      const sym = String(r.symbol ?? "");
      if (!meta.has(sym)) continue;
      const o = Number(r.open); const h = Number(r.high); const l = Number(r.low); const c = Number(r.close);
      if (![o, h, l, c].every(Number.isFinite)) continue;
      const t = Date.parse(String(r.trade_date ?? "") + "T00:00:00Z") / 1000;
      if (!Number.isFinite(t)) continue;
      const arr = bySymbol.get(sym) ?? [];
      arr.push({ t, o, h, l, c, v: Number(r.volume) || 0 });
      bySymbol.set(sym, arr);
    }

    const inputs: ScanInput[] = [...bySymbol.entries()].map(([symbol, bars]) => ({
      symbol,
      name: meta.get(symbol)?.name ?? null,
      bars,
    }));

    const scan = buildStrategyScan(inputs);
    const consensus = consensusFromScan(scan as any);
    // Trade gate: EMA Momentum and Volume Zone Master must agree.
    const qualified = agreementConsensus(scan as any);

    return NextResponse.json({
      s: "ok",
      asOf: scan.asOf,
      scanned: scan.scanned,
      threshold: CONSENSUS_THRESHOLD,
      agreement: TRADE_AGREEMENT,
      total: consensus.length,
      qualified: qualified.length,
      buy: qualified.filter((c) => c.direction === "BUY").length,
      sell: qualified.filter((c) => c.direction === "SELL").length,
      consensus: qualified,
    });
  } catch (e) {
    return NextResponse.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}