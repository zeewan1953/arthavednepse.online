import { clientKey, rateLimit } from "@/lib/charting/rate-limit";
import { getCorporateActions } from "@/lib/charting/store";
import { buildCorporateMarks } from "@/lib/charting/corporate-marks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DAY = 86_400;

/**
 * UDF marks endpoint. The datafeed calls it only for the visible time range,
 * so a long chart does not ship every historical action at once.
 */
export async function GET(req: Request) {
  const limited = rateLimit("udf-marks", clientKey(req), 600, 60_000);
  if (!limited.ok) {
    return Response.json({ s: "error", errmsg: "Too many requests" }, { status: 429 });
  }
  const p = new URL(req.url).searchParams;
  const symbol = (p.get("symbol") ?? "").trim().toUpperCase();
  if (!symbol) return Response.json({ s: "error", errmsg: "Symbol is required." }, { status: 400 });

  const from = parseInt(p.get("from") ?? "0", 10) || 0;
  const to = parseInt(p.get("to") ?? "0", 10) || Math.floor(Date.now() / 1000) + DAY;
  try {
    const actions = await getCorporateActions(symbol);
    const fromDate = from > 0 ? new Date(from * 1000).toISOString().slice(0, 10) : "0000-00-00";
    const toDate = new Date(to * 1000).toISOString().slice(0, 10);
    const marks = buildCorporateMarks(
      symbol,
      actions
        .filter((a) => a.exDate >= fromDate && a.exDate <= toDate)
        .map((a) => ({
          exDate: a.exDate,
          action: a.action,
          ratioPct: a.ratioPct,
          cashPerShare: a.cashPerShare,
          rightPrice: a.rightPrice,
        })),
    );
    return Response.json(marks, {
      headers: {
        "Cache-Control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
      },
    });
  } catch {
    return Response.json([], { status: 200 });
  }
}
