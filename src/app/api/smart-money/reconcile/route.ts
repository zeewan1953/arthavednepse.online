import { queryRows } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const dateParam = url.searchParams.get("date");
  try {
    const dRows = (await queryRows(`SELECT MAX(tradeDate) AS d FROM floorsheet_trades`, [])) as any[];
    const latestDate = dRows?.[0]?.d ? String(dRows[0].d) : null;
    const date = dateParam || latestDate;
    if (!date) return Response.json({ s: "unavailable", message: "No trading date available" });

    // Live floorsheet trades for date
    const liveRows = (await queryRows(
      `SELECT COUNT(*) AS cnt, SUM(contractQuantity) AS qty, SUM(contractAmount) AS amt, COUNT(DISTINCT stockSymbol) AS stocks
       FROM floorsheet_trades WHERE tradeDate = ?`,
      [date],
    )) as any[];
    const live = liveRows?.[0] ?? {};

    // Archive snapshot (if table has rows for date)
    let archive: any = null;
    try {
      const aRows = (await queryRows(
        `SELECT COUNT(*) AS cnt FROM data_layer_floorsheet_snapshot WHERE snapshotDate = ? OR tradeDate = ?`,
        [date, date],
      )) as any[];
      archive = { rows: Number(aRows?.[0]?.cnt ?? 0) };
    } catch {
      archive = { rows: 0, note: "archive table unavailable" };
    }

    // Duplicate detection: same (stockSymbol, buyerMemberId, sellerMemberId, contractQuantity, contractAmount, tradeOrder)
    const dupRows = (await queryRows(
      `SELECT COUNT(*) AS dups FROM (
         SELECT stockSymbol, buyerMemberId, sellerMemberId, contractQuantity, contractAmount, tradeOrder, COUNT(*) c
         FROM floorsheet_trades WHERE tradeDate = ? GROUP BY stockSymbol, buyerMemberId, sellerMemberId, contractQuantity, contractAmount, tradeOrder HAVING c > 1
       )`,
      [date],
    )) as any[];
    const duplicates = Number(dupRows?.[0]?.dups ?? 0);

    const liveCount = Number(live.cnt ?? 0);
    const liveQty = Number(live.qty ?? 0);
    const liveAmt = Number(live.amt ?? 0);
    const liveStocks = Number(live.stocks ?? 0);

    const status =
      liveCount === 0 ? "unavailable" :
      duplicates > 0 ? "partial" : "ok";

    return Response.json({
      s: status,
      date,
      live: { trades: liveCount, quantity: liveQty, amount: Number(liveAmt.toFixed(2)), stocks: liveStocks },
      archive,
      duplicates,
      reconciliation: {
        countMatch: archive?.rows ? liveCount === archive.rows : null,
        note: archive?.rows ? (liveCount === archive.rows ? "counts match" : "count mismatch - investigate") : "no archive rows for date",
      },
      asOf: new Date().toISOString(),
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}