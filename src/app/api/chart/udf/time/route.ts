export const runtime = "nodejs";

/** GET /api/chart/udf/time — server time in UNIX seconds. */
export function GET() {
  return Response.json({ time: Math.floor(Date.now() / 1000) });
}
