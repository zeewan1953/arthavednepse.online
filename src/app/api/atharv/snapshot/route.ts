import { NextResponse } from "next/server";
import {
  fetchAtharvMarketData,
  ingestNepseSummary,
  buildSnapshot,
  atharvContext,
} from "@/lib/atharv";
import { execute } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let cache: { data: any; ts: number } | null = null;
const TTL = 30_000;

export async function GET() {
  if (cache && Date.now() - cache.ts < TTL) {
    return NextResponse.json(cache.data);
  }
  try {
    const { stocks, index } = await fetchAtharvMarketData();
    const indices = index ? [index] : [];
    const snapshot = buildSnapshot(stocks, indices, index);

    // Persist (best-effort, never block response)
    try {
      await execute(
        `INSERT INTO atharv_market_snapshot(generatedAt, nepseClose, nepseChange, nepseChangePct, stockCount, indexCount, qualityJson, warnings, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          snapshot.generatedAt,
          index?.close ?? null,
          index?.change ?? null,
          index?.changePct ?? null,
          stocks.length,
          indices.length,
          JSON.stringify(snapshot.quality),
          JSON.stringify(snapshot.warnings),
          stocks.length > 0 ? "merolagani" : "unknown",
        ],
      );
    } catch {
      // ignore persistence errors
    }

    atharvContext.set(snapshot);
    cache = { data: snapshot, ts: Date.now() };
    return NextResponse.json(snapshot);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "atharv snapshot failed" },
      { status: 500 },
    );
  }
}
