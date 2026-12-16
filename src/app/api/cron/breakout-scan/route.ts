import { runScan } from "@/lib/level-trading/scanner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET() {
  const start = Date.now();
  try {
    const result = await runScan({ force: true });
    return Response.json({
      ok: true,
      asOf: result.scan_date,
      scanned: result.scanned,
      picks: result.picks?.length ?? 0,
      ms: Date.now() - start,
    });
  } catch (e) {
    return Response.json({ ok: false, error: (e as Error)?.message, ms: Date.now() - start }, { status: 500 });
  }
}
