import path from "node:path";
import { getArchiveStats } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** How many days of real data are already saved in the database. */
export async function GET() {
  try {
    const stats = await getArchiveStats();
    const folder = process.env.VERCEL === "1" ? null : path.join(process.cwd(), "data", "archive");
    return Response.json({ ...stats, folder });
  } catch (e) {
    return Response.json(
      { indexDays: 0, stockDays: 0, lastIndexDate: null, lastStockDate: null, error: (e as Error)?.message },
      { status: 500 },
    );
  }
}
