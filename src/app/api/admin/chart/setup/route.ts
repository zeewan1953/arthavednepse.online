import { isChartAdmin } from "@/lib/charting/admin";
import { clientKey, rateLimit } from "@/lib/charting/rate-limit";
import { migrate, chartDbTarget } from "@/lib/charting/store";
import { upsertSymbols } from "@/lib/charting/store";
import { buildSymbolRows } from "@/lib/charting/symbol-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/admin/chart/setup
 * 1. Creates the chart tables when missing.
 * 2. Reads the instrument list from the NEPSE source and stores it.
 *
 * Safe to run again: every table uses IF NOT EXISTS and every symbol is an
 * upsert.
 */
export async function POST(req: Request) {
  if (!isChartAdmin(req)) {
    return Response.json({ error: "Not allowed" }, { status: 403 });
  }

  const limited = rateLimit("admin-setup", clientKey(req), 3, 60_000);
  if (!limited.ok) {
    return Response.json(
      { error: "Too many setup runs. Wait and retry.", retryAfter: limited.retryAfter },
      { status: 429, headers: { "retry-after": String(limited.retryAfter) } },
    );
  }

  const steps: Record<string, unknown> = {};
  try {
    const target = chartDbTarget();
    steps.database = target;

    const m = await migrate();
    steps.migrate = m;

    const built = await buildSymbolRows();
    steps.sources = built.sources;
    steps.found = built.rows.length;

    if (built.rows.length === 0) {
      return Response.json(
        { ok: false, error: "The NEPSE source returned no instruments", ...steps },
        { status: 502 },
      );
    }

    const written = await upsertSymbols(built.rows);
    steps.written = written;

    return Response.json({ ok: true, ...steps });
  } catch (e) {
    return Response.json(
      { ok: false, error: (e as Error).message, ...steps },
      { status: 500 },
    );
  }
}
