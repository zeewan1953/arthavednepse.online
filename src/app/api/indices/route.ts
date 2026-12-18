import { getNepse, cached, safeNepseCall } from "@/lib/nepse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Only real NEPSE data is returned. When the upstream API is down the response is
// empty, and the UI shows "—" instead of made-up values.
export async function GET() {
  try {
    const nepse = getNepse();
    const [indexData, subIndices] = await cached("nepse-index", 30_000, async () => {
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
      return Response.json({ index: [], subIndices: [], source: "unavailable" }, { status: 503 });
    }

    return Response.json({
      index: [nepseIndex],
      subIndices: validSubs ? subIndices : [],
      source: "nepse",
    });
  } catch (e) {
    return Response.json(
      { index: [], subIndices: [], source: "unavailable", error: (e as Error)?.message ?? "NEPSE unavailable" },
      { status: 503 },
    );
  }
}
