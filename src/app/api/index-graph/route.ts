import { cached } from "@/lib/nepse";
import { fetchShareHubIndexCandles } from "@/lib/dual-source";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const candles = await cached("index-graph", 15_000, () =>
      fetchShareHubIndexCandles("NEPSE").catch(() => []),
    );
    if (Array.isArray(candles) && candles.length >= 2) {
      const points = candles.map((c) => [c.ts, c.close] as [number, number]);
      return Response.json({ points, source: "sharehub" });
    }
    return Response.json(
      { error: "No NEPSE index data available", source: "none" },
      { status: 404 },
    );
  } catch (e) {
    return Response.json(
      { error: (e as Error)?.message ?? "Failed to load index graph", source: "none" },
      { status: 502 },
    );
  }
}
