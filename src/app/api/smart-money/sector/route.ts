import { queryRows } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const dRows = (await queryRows(`SELECT tradeDate AS d FROM floorsheet_trades GROUP BY tradeDate ORDER BY tradeDate DESC LIMIT 2`, [])) as any[];
    const latestDate = dRows?.[0]?.d ? String(dRows[0].d) : null;
    const prevDate = dRows?.[1]?.d ? String(dRows[1].d) : null;
    if (!latestDate) {
      return Response.json({ s: "unavailable", sectors: [], asOf: null, note: "No floorsheet trades available." });
    }

    // Sector turnover = sum of contractAmount per sector (actual traded value).
    // NOTE: floorsheet_trades records each trade once (stockSymbol, buyerMemberId,
    // sellerMemberId, contractAmount). We CANNOT attribute a trade to "source sector"
    // vs "destination sector" because both sides trade the same stock (same sector).
    // Therefore sector-to-sector capital transfers are NOT computable from this data.
    // We report sector turnover + advancing/declining counts instead.
    const rows = (await queryRows(
      `SELECT s.sector AS sector,
         COALESCE(SUM(f.contractAmount),0) AS turnover,
         COUNT(DISTINCT f.stockSymbol) AS stocks,
         COUNT(*) AS trades
       FROM floorsheet_trades f LEFT JOIN symbols s ON s.symbol = f.stockSymbol
       WHERE f.tradeDate = ? GROUP BY s.sector`,
      [latestDate],
    )) as any[];

    const prevRows = prevDate
      ? ((await queryRows(
          `SELECT s.sector AS sector, COALESCE(SUM(f.contractAmount),0) AS turnover
           FROM floorsheet_trades f LEFT JOIN symbols s ON s.symbol = f.stockSymbol
           WHERE f.tradeDate = ? GROUP BY s.sector`,
          [prevDate],
        )) as any[])
      : [];
    const prevMap = new Map<string, number>();
    for (const r of prevRows) prevMap.set(r.sector ? String(r.sector) : "Unknown", Number(r.turnover ?? 0));

    // Advancing/declining per sector from ohlcv_daily on latest date
    const ohlcvRows = (await queryRows(
      `SELECT sym.sector AS sector, o.close, o.prev_close
       FROM ohlcv_daily o LEFT JOIN symbols sym ON sym.symbol = o.symbol
       WHERE o.trade_date = ?`,
      [latestDate],
    )) as any[];

    const adv = new Map<string, { up: number; down: number; flat: number }>();
    for (const r of ohlcvRows) {
      const sec = r.sector ? String(r.sector) : "Unknown";
      const cur = adv.get(sec) ?? { up: 0, down: 0, flat: 0 };
      const c = Number(r.close ?? 0); const p = Number(r.prev_close ?? 0);
      if (c > p) cur.up++; else if (c < p) cur.down++; else cur.flat++;
      adv.set(sec, cur);
    }

    const sectors = rows.map((r) => {
      const sec = r.sector ? String(r.sector) : "Unknown";
      const a = adv.get(sec) ?? { up: 0, down: 0, flat: 0 };
      const prevTurnover = prevMap.has(sec) ? prevMap.get(sec)! : null;
      const turnover = Number(Number(r.turnover ?? 0).toFixed(2));
      const change = prevTurnover != null ? turnover - prevTurnover : null;
      const changePct = prevTurnover != null && prevTurnover > 0 ? ((turnover - prevTurnover) / prevTurnover) * 100 : null;
      return {
        sector: sec,
        turnover,
        prevTurnover: prevTurnover != null ? Number(prevTurnover.toFixed(2)) : null,
        change: change != null ? Number(change.toFixed(2)) : null,
        changePct: changePct != null ? Number(changePct.toFixed(2)) : null,
        stocks: Number(r.stocks ?? 0),
        trades: Number(r.trades ?? 0),
        advancing: a.up,
        declining: a.down,
        unchanged: a.flat,
        // Estimated pressure: not computed here; labeled separately in UI.
        netActivity: null,
        buyValue: null,
        sellValue: null,
      };
    }).sort((a, b) => b.turnover - a.turnover);

    return Response.json({
      s: "ok",
      asOf: latestDate,
      prevAsOf: prevDate,
      sectors,
      note: "Sector turnover only. Sector-to-sector capital transfers are not computable from available NEPSE data (no buyer/seller sector attribution).",
      sectorTransferAvailable: false,
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}