import { NextResponse } from "next/server";
import { execute } from "@/lib/db";

export const dynamic = "force-dynamic";

// Fast full-universe search over the existing stocks master (no upstream sync).
export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim();
  if (!q) return NextResponse.json({ results: [] });
  const pattern = `%${q.toLowerCase()}%`;
  try {
    const r = await execute(
      `SELECT st.symbol, st.name, st.lastTradedPrice, st.percentageChange, ssm.sector
       FROM stocks st
       LEFT JOIN stock_sector_mapping ssm ON ssm.symbol = st.symbol
       WHERE LOWER(st.symbol) LIKE ? OR LOWER(st.name) LIKE ?
       ORDER BY CASE WHEN LOWER(st.symbol) = ? THEN 0 WHEN LOWER(st.symbol) LIKE ? THEN 1 ELSE 2 END, st.symbol
       LIMIT 25`,
      [pattern, pattern, q.toLowerCase(), `${q.toLowerCase()}%`],
    );
    const results = r.rows.map((row) => ({
      symbol: String(row.symbol),
      name: String(row.name ?? row.symbol),
      ltp: row.lastTradedPrice == null ? null : Number(row.lastTradedPrice),
      pct: row.percentageChange == null ? null : Number(row.percentageChange),
      sector: row.sector == null ? null : String(row.sector),
    }));
    return NextResponse.json({ results, count: results.length });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message, results: [] }, { status: 500 });
  }
}