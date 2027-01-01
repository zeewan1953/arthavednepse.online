import { getNepse, cached, safeNepseCall } from "@/lib/nepse";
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
    const rows = r.rows.map((row) => ({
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
  try {
    const nepse = getNepse();
    const [indexData, subIndices] = await cached("nepse-index", 10_000, async () => {
      const res = await Promise.all([
        safeNepseCall(() => nepse.getNepseIndex(), "NEPSE Index"),
        safeNepseCall(() => nepse.getNepseSubIndices(), "Sub Indices"),
      ]);
      const ni = Array.isArray(res[0]) ? res[0].find((i: any) => i.index === "NEPSE Index") : res[0];
      const validIndex = ni && typeof ni === "object" && ("close" in ni || "currentValue" in ni);
      const validSubs = Array.isArray(res[1]) && res[1].length > 0;
      // Only cache a complete payload. An incomplete one (missing sub-indices)
      // must not be cached, so the next request retries instead of serving an
      // empty Sub-Indices list.
      if (!validIndex || !validSubs) throw new Error("incomplete indices payload");
      return res;
    });

    const nepseIndex = Array.isArray(indexData)
      ? indexData.find((i) => i.index === "NEPSE Index")
      : indexData;

    const validIndex = nepseIndex && typeof nepseIndex === "object" && ("close" in nepseIndex || "currentValue" in nepseIndex);
    const validSubs = Array.isArray(subIndices) && subIndices.length > 0;

    if (!validIndex) {
      const stored = await storedIndices();
      if (stored) return Response.json({ ...stored, source: "stored" }, { headers: { "Cache-Control": "public, s-maxage=10, stale-while-revalidate=30" } });
      return Response.json({ index: [], subIndices: [], source: "unavailable" }, { status: 503, headers: { "Cache-Control": "public, s-maxage=5, stale-while-revalidate=15" } });
    }

    return Response.json({
      index: [nepseIndex],
      subIndices: validSubs ? subIndices : [],
      source: "nepse",
    }, { headers: { "Cache-Control": "public, s-maxage=10, stale-while-revalidate=30" } });
  } catch (e) {
    const stored = await storedIndices();
    if (stored) return Response.json({ ...stored, source: "stored" }, { headers: { "Cache-Control": "public, s-maxage=10, stale-while-revalidate=30" } });
    return Response.json(
      { index: [], subIndices: [], source: "unavailable", error: (e as Error)?.message ?? "NEPSE unavailable" },
      { status: 503, headers: { "Cache-Control": "public, s-maxage=5, stale-while-revalidate=15" } },
    );
  }
}
