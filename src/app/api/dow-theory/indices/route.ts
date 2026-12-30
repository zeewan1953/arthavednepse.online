import { NextResponse } from "next/server";
import { execute } from "@/lib/db";
import { analyzeTimeframe } from "@/lib/dow-theory";
import { indexSector } from "@/lib/dow-theory-data";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const tf = (url.searchParams.get("tf") || "1D") as any;
    // Batch all DB reads to stay under Worker subrequest limits.
    const [idxRows, mapRows, countRows, breadthRows] = await Promise.all([
      execute("SELECT indexName, tradeDate, open, high, low, close, volume FROM index_daily ORDER BY indexName, tradeDate"),
      execute("SELECT symbol, sector FROM stock_sector_mapping"),
      execute("SELECT symbol, COUNT(*) AS n FROM stock_daily_ohlcv GROUP BY symbol"),
      execute(`SELECT ssm.sector,
                      COUNT(*) AS total,
                      SUM(CASE WHEN st.percentageChange > 0 THEN 1 ELSE 0 END) AS up,
                      SUM(CASE WHEN st.percentageChange < 0 THEN 1 ELSE 0 END) AS down,
                      SUM(CASE WHEN st.percentageChange = 0 THEN 1 ELSE 0 END) AS flat
               FROM stocks st JOIN stock_sector_mapping ssm ON ssm.symbol = st.symbol
               GROUP BY ssm.sector`),
    ]);
    // index candles grouped
    const indexCandlesMap = new Map<string, any[]>();
    for (const row of idxRows.rows) {
      const name = String(row.indexName);
      if (!indexCandlesMap.has(name)) indexCandlesMap.set(name, []);
      indexCandlesMap.get(name)!.push({
        date: String(row.tradeDate),
        open: Number(row.open),
        high: Number(row.high),
        low: Number(row.low),
        close: Number(row.close),
        volume: row.volume == null ? null : Number(row.volume),
      });
    }
    // constituents per index from mapping
    const bySector = new Map<string, string[]>();
    const allSyms = new Set<string>();
    for (const row of mapRows.rows) {
      const sym = String(row.symbol);
      const sec = String(row.sector);
      allSyms.add(sym);
      if (!bySector.has(sec)) bySector.set(sec, []);
      bySector.get(sec)!.push(sym);
    }
    const sufficient = new Set(countRows.rows.filter((x) => Number(x.n) >= 10).map((x) => String(x.symbol)));
    const breadthBySector = new Map<string, { total: number; up: number; down: number; flat: number }>();
    let totalUp = 0, totalDown = 0, totalFlat = 0, totalAll = 0;
    for (const row of breadthRows.rows) {
      const b = { total: Number(row.total) || 0, up: Number(row.up) || 0, down: Number(row.down) || 0, flat: Number(row.flat) || 0 };
      breadthBySector.set(String(row.sector), b);
      totalUp += b.up; totalDown += b.down; totalFlat += b.flat; totalAll += b.total;
    }

    const names = [...indexCandlesMap.keys()].sort();
    const items = [];
    for (const name of names) {
      const candles = (indexCandlesMap.get(name) || []).slice(-500);
      const ana = analyzeTimeframe(candles as any, tf);
      // constituents
      let constituents: string[] = [];
      if (name === "NEPSE Index") constituents = [...allSyms];
      else {
        const sector = indexSector(name);
        if (sector) constituents = bySector.get(sector) || [];
      }
      const total = constituents.length;
      const analysed = constituents.filter((s) => sufficient.has(s)).length;
      let display: any = ana;
      // Index history is only ~12 sessions, so it cannot confirm Dow swings.
      // Fall back to real constituent breadth (from the stocks master) and label it.
      if (ana.dataStatus !== "ok") {
        const sectorName = indexSector(name);
        const b = name === "NEPSE Index"
          ? { total: totalAll, up: totalUp, down: totalDown, flat: totalFlat }
          : (sectorName ? breadthBySector.get(sectorName) : null) ?? { total, up: 0, down: 0, flat: 0 };
        const active = b.up + b.down;
        const upPct = active > 0 ? b.up / active : null;
        const structure = upPct == null ? "Insufficient Data" : upPct >= 0.55 ? "Bullish" : upPct <= 0.45 ? "Bearish" : "Sideways";
        const strength = upPct == null ? null : Math.round((structure === "Bullish" ? upPct : structure === "Bearish" ? 1 - upPct : 0.5) * 100);
        const signedStrength = structure === "Bullish" ? strength : structure === "Bearish" ? (strength == null ? null : -strength) : 0;
        display = {
          ...ana,
          structure,
          strength,
          signedStrength,
          strengthComplete: false,
          basis: "constituent-breadth",
          breadth: { ...b, upPct },
        };
      }
      items.push({
        name,
        constituentCount: total,
        analysedCount: analysed,
        unavailableCount: total - analysed,
        lastUpdated: candles.length ? candles[candles.length - 1].date : null,
        analysis: display,
      });
    }
    // unique stocks = NEPSE constituents
    const uniqueTotal = allSyms.size;
    const uniqueAnalysed = [...allSyms].filter((s) => sufficient.has(s)).length;
    return NextResponse.json({
      indices: items,
      summary: {
        totalIndices: items.length,
        uniqueStocks: uniqueTotal,
        analysedStocks: uniqueAnalysed,
        unavailableStocks: uniqueTotal - uniqueAnalysed,
      },
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}