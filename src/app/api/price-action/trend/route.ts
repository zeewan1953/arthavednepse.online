import { getDailyBars } from "@/lib/charting/store";
import { ema, rsi, macd, adx, roc, atr } from "@/lib/charting/indicators";
import type { Bar } from "@/lib/charting/indicators";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RES_MAP: Record<string, number> = { Daily: 1, Weekly: 1, Monthly: 1 };

function toBars(rows: { tradeDate: string; open: number | null; high: number | null; low: number | null; close: number | null; volume: number | null }[]): Bar[] {
  return rows
    .filter((r) => r.close != null && r.high != null && r.low != null && r.open != null)
    .map((r, i) => ({ t: i, o: r.open as number, h: r.high as number, l: r.low as number, c: r.close as number, v: r.volume ?? 0 }));
}

function aggregate(rows: any[], tf: string): any[] {
  if (tf === "Daily") return rows;
  const groups = new Map<string, any[]>();
  for (const r of rows) {
    const key = tf === "Weekly" ? r.tradeDate.slice(0, 4) + "-W" + getWeek(r.tradeDate) : r.tradeDate.slice(0, 7);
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

function getWeek(d: string): string {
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
    const bars = toBars(agg);
    const last = (arr: { value: number }[]) => (arr.length ? arr[arr.length - 1].value : null);
    const e20 = bars.length ? last(ema(bars, 20)) : null;
    const e50 = bars.length ? last(ema(bars, 50)) : null;
    const e200 = bars.length ? last(ema(bars, 200)) : null;
    const rsiV = bars.length ? last(rsi(bars, 14)) : null;
    const macdRes = bars.length ? macd(bars, 12, 26, 9) : { macd: [], signal: [], hist: [] };
    const adxRes = bars.length ? adx(bars, 14) : { adx: [], plusDi: [], minusDi: [] };
    const rocV = bars.length ? last(roc(bars, 12)) : null;
    const atrV = bars.length ? last(atr(bars, 14)) : null;
    const curClose = bars.length ? bars[bars.length - 1].c : null;
    const trendBias = e20 != null && e50 != null && e200 != null
      ? (e20 > e50 && e50 > e200 ? "Bullish" : e20 < e50 && e50 < e200 ? "Bearish" : "Mixed")
      : "—";
    return Response.json({
      s: bars.length ? "ok" : "pending",
      symbol, timeframe: tf, bars: bars.length,
      close: curClose, ema20: e20, ema50: e50, ema200: e200,
      rsi: rsiV,
      macd: last(macdRes.macd), macdSignal: last(macdRes.signal), macdHist: last(macdRes.hist),
      adx: last(adxRes.adx), plusDi: last(adxRes.plusDi), minusDi: last(adxRes.minusDi),
      roc: rocV, atr: atrV, trendBias,
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}
