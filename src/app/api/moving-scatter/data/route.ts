import { NextRequest, NextResponse } from "next/server";
import { execute } from "@/lib/db";

export const dynamic = "force-dynamic";

type Dot = { name: string; label?: string; perf: number; relative: number; sector?: string };

function dailyPct(close: number, prev: number): number {
  if (!prev) return 0;
  return Math.round(((close - prev) / prev) * 10000) / 100;
}

export async function GET(req: NextRequest) {
  const mode = (req.nextUrl.searchParams.get("mode") || "sector").toLowerCase();
  try {
    const datesRes = await execute(
      `SELECT DISTINCT tradeDate FROM stock_daily_ohlcv ORDER BY tradeDate DESC LIMIT 2`,
    );
    const dates = (datesRes.rows as any[]).map((r) => String(r.tradeDate).replace(/ .*$/, ""));
    const curDate = dates[0];
    const prevDate = dates[1];

    // Indices (daily %) for current & previous session
    const idxRes = await execute(
      `SELECT a.indexName, a.close AS close, b.close AS prevClose
       FROM index_daily a LEFT JOIN index_daily b
         ON a.indexName = b.indexName AND b.tradeDate = ?
       WHERE a.tradeDate = ?`,
      [prevDate, curDate],
    );
    const idxRows = idxRes.rows as any[];
    const nepseRow = idxRows.find((r) => String(r.indexName) === "NEPSE Index");
    const nepsePerf = nepseRow ? dailyPct(Number(nepseRow.close), Number(nepseRow.prevClose)) : 0;

    let dots: Dot[] = [];

    if (mode === "sector") {
      const rows = await execute(
        `SELECT a.symbol, m.sector, a.close AS close, b.close AS prevClose, a.value AS value
         FROM stock_daily_ohlcv a
         LEFT JOIN stock_daily_ohlcv b ON a.symbol = b.symbol AND b.tradeDate = ?
         JOIN stock_sector_mapping m ON a.symbol = m.symbol
         WHERE a.tradeDate = ? AND a.open > 0`,
        [prevDate, curDate],
      );
      const bySector = new Map<string, { num: number; den: number }>();
      for (const r of rows.rows as any[]) {
        const p = dailyPct(Number(r.close), Number(r.prevClose));
        const v = Number(r.value) || 0;
        const s = String(r.sector);
        const cur = bySector.get(s) ?? { num: 0, den: 0 };
        cur.num += p * v;
        cur.den += v;
        bySector.set(s, cur);
      }
      dots = [...bySector.entries()].map(([sector, agg]) => {
        const perf = agg.den ? Math.round((agg.num / agg.den) * 100) / 100 : 0;
        return { name: sector, perf, relative: Math.round((perf - nepsePerf) * 100) / 100 };
      });
    } else if (mode === "stocks") {
      const sectorFilter = req.nextUrl.searchParams.get("sector");
      const q = req.nextUrl.searchParams.get("q");
      const rows = await execute(
        `SELECT a.symbol, st.name, m.sector, a.close AS close, b.close AS prevClose
         FROM stock_daily_ohlcv a
         LEFT JOIN stock_daily_ohlcv b ON a.symbol = b.symbol AND b.tradeDate = ?
         LEFT JOIN stocks st ON st.symbol = a.symbol
         LEFT JOIN stock_sector_mapping m ON m.symbol = a.symbol
         WHERE a.tradeDate = ? AND a.open > 0`,
        [prevDate, curDate],
      );
      let list = (rows.rows as any[]).map((r) => {
        const p = dailyPct(Number(r.close), Number(r.prevClose));
        return {
          name: String(r.symbol),
          label: String(r.name ?? r.symbol),
          perf: p,
          relative: Math.round((p - nepsePerf) * 100) / 100,
          sector: r.sector ? String(r.sector) : undefined,
        };
      });
      if (sectorFilter) list = list.filter((d) => d.sector === sectorFilter);
      if (q) {
        const ql = q.toLowerCase();
        list = list.filter((d) => d.name.toLowerCase().includes(ql) || (d.label ?? "").toLowerCase().includes(ql));
      }
      dots = list;
    } else if (mode === "indices") {
      dots = idxRows.map((r) => {
        const p = dailyPct(Number(r.close), Number(r.prevClose));
        return {
          name: String(r.indexName),
          perf: p,
          relative: Math.round((p - nepsePerf) * 100) / 100,
        };
      });
    } else if (mode === "nepse") {
      dots = [{ name: "NEPSE Index", perf: nepsePerf, relative: 0 }];
    } else {
      return NextResponse.json({ error: "Unknown mode" }, { status: 400 });
    }

    const sectorListRes = await execute(`SELECT DISTINCT sector FROM stock_sector_mapping ORDER BY sector`);
    const allSectors = sectorListRes.rows.map((r: any) => String(r.sector));

    return NextResponse.json({
      mode,
      nepsePerf,
      asOf: curDate,
      dots,
      sectors: mode === "stocks" ? allSectors : [],
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message ?? "Failed" }, { status: 500 });
  }
}
