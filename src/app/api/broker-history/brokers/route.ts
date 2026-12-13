import { listBrokers } from "@/lib/broker_history/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/broker-history/brokers — the public broker directory (read only). */
export async function GET() {
  try {
    const brokers = await listBrokers();
    return Response.json({ count: brokers.length, brokers });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
