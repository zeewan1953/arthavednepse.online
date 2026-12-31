import { NextResponse } from "next/server";
import { buildHistory } from "@/lib/charting/udf";
import { computeIct } from "@/lib/ict-analysis/compute";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = (url.searchParams.get("symbol") ?? "").toUpperCase().trim();
  const tf = url.searchParams.get("tf") ?? "Daily";
  const res = tf === "Weekly" ? "1W" : tf === "Monthly" ? "1M" : "1D";
  if (res === "1M") return NextResponse.json({ s: "ok", levels: [] });
  try {
    const j = await buildHistory(symbol, res, 0, 0, 200);
    if (j.s !== "ok" || !Array.isArray(j.t)) return NextResponse.json({ s: "ok", levels: [] });
    const jj: any = j;
    const bars = (jj.t as number[]).map((t: number, i: number) => ({ t, o: Number(jj.o[i]), h: Number(jj.h[i]), l: Number(jj.l[i]), c: Number(jj.c[i]), v: jj.v?.[i] != null ? Number(jj.v[i]) : null })).filter((b: any) => Number.isFinite(b.c) && b.c > 0);
    const analysis = computeIct(symbol, tf, bars);
    const levels = analysis.levels.map((l) => l.price);
    return NextResponse.json({ s: "ok", levels, supports: [], resistances: [] });
  } catch (e) {
    return NextResponse.json({ s: "error", error: (e as Error)?.message }, { status: 502 });
  }
}