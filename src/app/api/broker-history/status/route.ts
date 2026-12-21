import { brokerHistoryStatus } from "@/lib/broker_history/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/broker-history/status — counts and blocked endpoints (read only). */
export async function GET() {
  try {
    return Response.json(await brokerHistoryStatus());
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
