import { NextResponse } from "next/server";
import { buildHistory } from "@/lib/charting/udf";
import { computeIct } from "@/lib/ict-analysis/compute";
import type { IctBar } from "@/lib/ict-analysis/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TF_MAP: Record<string, string> = {
  "15m": "15",
  "1H": "60",
  "1D": "1D",
  "1W": "1W",
};

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = (url.searchParams.get("symbol") ?? "").toUpperCase().trim();
  const tf = url.searchParams.get("tf") ?? "1D";
  if (!symbol) return NextResponse.json({ error: "symbol required" }, { status: 400 });
  try {
    let res = TF_MAP[tf];
    if (tf === "4H") res = "60";
    if (!res) return NextResponse.json({ error: "bad timeframe" }, { status: 400 });
    const j = await buildHistory(symbol, res, 0, 0, tf === "4H" ? 2000 : 300);
    if (j.s !== "ok" || !Array.isArray(j.t)) {
      return NextResponse.json({ error: j.errmsg || "No data", symbol, timeframe: tf }, { status: 404 });
    }
    const jj: any = j;
    let bars: IctBar[] = (jj.t as number[]).map((t: number, i: number) => ({
      t,
      o: Number(jj.o[i]),
      h: Number(jj.h[i]),
      l: Number(jj.l[i]),
      c: Number(jj.c[i]),
      v: jj.v?.[i] != null ? Number(jj.v[i]) : null,
    })).filter((b) => Number.isFinite(b.c) && b.c > 0);

    if (tf === "4H" && bars.length) {
      const groups = new Map<string, IctBar[]>();
      for (const b of bars) {
        const key = new Date((b.t + 5 * 3600 + 45 * 60) * 1000).toISOString().slice(0, 10);
        const arr = groups.get(key) ?? [];
        arr.push(b);
        groups.set(key, arr);
      }
      bars = [...groups.values()].map((arr) => {
        const s = arr.slice().sort((a, b) => a.t - b.t);
        return {
          t: s[s.length - 1].t,
          o: s[0].o,
          h: Math.max(...s.map((x) => x.h)),
          l: Math.min(...s.map((x) => x.l)),
          c: s[s.length - 1].c,
          v: s.reduce((a, x) => a + (x.v ?? 0), 0) || null,
        };
      }).sort((a, b) => a.t - b.t);
    }
    const analysis = computeIct(symbol, tf, bars);
    return NextResponse.json({ success: true, ...analysis });
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message ?? "Failed", symbol, timeframe: tf }, { status: 500 });
  }
}