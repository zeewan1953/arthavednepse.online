import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Last stored index session, used when the NEPSE server is slow or down.
 * The values are real (written by the live sync); only their date is old, and
 * the caller labels the source as "stored" so nothing is shown as live.
 */
async function storedIndices(): Promise<{
  index: unknown[];
  subIndices: unknown[];
  tradeDate: string | null;
} | null> {
  try {
    const r = await db.execute(
      `SELECT indexName, tradeDate, open, high, low, close, change, perChange FROM index_daily
        WHERE tradeDate = (SELECT MAX(tradeDate) FROM index_daily)`,
    );
    if (!r.rows.length) return null;
    const rows = r.rows.map((row: any) => ({
      index: String(row.indexName),
      currentValue: Number(row.close),
      close: Number(row.close),
      open: Number(row.open),
      high: Number(row.high),
      low: Number(row.low),
      change: Number(row.change),
      perChange: Number(row.perChange),
    }));
    const main = rows.find((x) => x.index === "NEPSE Index") ?? null;
    const subs = rows.filter((x) => x.index !== "NEPSE Index");
    return {
      index: main ? [main] : [],
      subIndices: subs,
      tradeDate: String(r.rows[0].tradeDate),
    };
  } catch {
    return null;
  }
}

// Only real NEPSE data is returned. When the upstream API is down, the last
// stored session is served as "stored" instead of an empty board.
export async function GET() {
  const stored = await storedIndices();
  if (stored) return Response.json({ ...stored, source: "stored" }, { headers: { "Cache-Control": "public, s-maxage=10, stale-while-revalidate=30" } });
  return Response.json({ index: [], subIndices: [], source: "unavailable" }, { status: 503, headers: { "Cache-Control": "public, s-maxage=5, stale-while-revalidate=15" } });
}
