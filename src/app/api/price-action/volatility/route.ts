import { getDailyBars } from "@/lib/charting/store";
import { atr } from "@/lib/charting/indicators";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function aggregate(rows: any[], tf: string): any[] {
  if (tf === "Daily") return rows;
  const groups = new Map<string, any[]>();
  for (const r of rows) {
    const key = tf === "Weekly" ? r.tradeDate.slice(0, 4) + "-W" + weekNum(r.tradeDate) : r.tradeDate.slice(0, 7);
    const arr = groups.get(key) ?? [];
    arr.push(r);
    groups.set(key, arr);
  }
  const out: any[] = [];
  for (const arr of groups.values()) {
    const sorted = arr.slice().sort((a: any, b: any) => a.tradeDate.localeCompare(b.tradeDate));
    out.push({
      tradeDate: sorted[sorted.length - 1].tradeDate,
      open: sorted[0].open,
      high: Math.max(...sorted.map((x: any) => x.high)),
      low: Math.min(...sorted.map((x: any) => x.low)),
      close: sorted[sorted.length - 1].close,
      volume: sorted.reduce((s: number, x: any) => s + (x.volume ?? 0), 0),
    });
  }
  return out.sort((a: any, b: any) => a.tradeDate.localeCompare(b.tradeDate));
}
function weekNum(d: string): string {
  const date = new Date(d + "T00:00:00Z");
  const tmp = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return String(weekNo).padStart(2, "0");
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = (url.searchParams.get("symbol") ?? "NABIL").toUpperCase();
  const tf = url.searchParams.get("tf") ?? "Daily";
  try {
    const rows = await getDailyBars(symbol, 0, 0, 500);
    const agg = aggregate(rows, tf);
    const bars = agg.filter((r: any) => r.close != null && r.high != null && r.low != null).map((r: any) => ({ t: 0, o: r.open, h: r.high, l: r.low, c: r.close, v: r.volume ?? 0 }));
    const atr14 = bars.length ? atr(bars as any, 14) : [];
    const atr50 = bars.length ? atr(bars as any, 50) : [];
    const lastAtr = atr14.length ? atr14[atr14.length - 1].value : null;
    const lastAtr50 = atr50.length ? atr50[atr50.length - 1].value : null;
    const lastBar = bars.length ? bars[bars.length - 1] : null;
    const lastClose = lastBar?.c ?? null;
    const atrPct = lastAtr != null && lastClose ? (lastAtr / lastClose) * 100 : null;
    const ranges = bars.map((b: any) => b.h - b.l);
    const lastRange = ranges.length ? ranges[ranges.length - 1] : null;
    const prev4 = ranges.slice(-5, -1);
    const prev7 = ranges.slice(-8, -1);
    const nr4 = prev4.length === 4 && lastRange != null ? lastRange < Math.min(...prev4) : false;
    const nr7 = prev7.length === 7 && lastRange != null ? lastRange < Math.min(...prev7) : false;
    const compression = lastAtr != null && lastAtr50 ? lastAtr / lastAtr50 < 0.7 : false;
    const lastTR = lastBar ? lastBar.h - lastBar.l : null;
    const expansion = lastTR != null && lastAtr ? lastTR / lastAtr >= 1.5 : false;
    return Response.json({
      s: bars.length ? "ok" : "pending",
      symbol, timeframe: tf, bars: bars.length,
      atr14: lastAtr, atrPct, atr50: lastAtr50, lastRange,
      nr4, nr7, compression, expansion,
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}
