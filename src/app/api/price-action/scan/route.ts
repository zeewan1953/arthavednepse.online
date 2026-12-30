import { listStockSymbols } from "@/lib/charting/store";
import { getDailyBars } from "@/lib/charting/store";
import { isOrdinaryShare } from "@/lib/instrument-filter";
import { compute, type Bar } from "@/lib/price-action/compute";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function aggregate(rows: any[], tf: string): any[] {
  if (tf === "Daily") return rows;
  const groups = new Map<string, any[]>();
  for (const r of rows) {
    const key = tf === "Weekly" ? r.tradeDate.slice(0, 4) + "-W" + w(r.tradeDate) : r.tradeDate.slice(0, 7);
    const arr = groups.get(key) ?? [];
    arr.push(r);
    groups.set(key, arr);
  }
  const out: any[] = [];
  for (const arr of groups.values()) {
    const s = arr.slice().sort((a: any, b: any) => a.tradeDate.localeCompare(b.tradeDate));
    out.push({ tradeDate: s[s.length - 1].tradeDate, open: s[0].open, high: Math.max(...s.map((x: any) => x.high)), low: Math.min(...s.map((x: any) => x.low)), close: s[s.length - 1].close, volume: s.reduce((a: number, x: any) => a + (x.volume ?? 0), 0) });
  }
  return out.sort((a: any, b: any) => a.tradeDate.localeCompare(b.tradeDate));
}
function w(d: string): string {
  const date = new Date(d + "T00:00:00Z");
  const tmp = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dn = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dn);
  const ys = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  return String(Math.ceil(((tmp.getTime() - ys.getTime()) / 86400000 + 1) / 7)).padStart(2, "0");
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const system = url.searchParams.get("system") ?? "overview";
  const tf = url.searchParams.get("tf") ?? "Daily";
  const limit = Math.min(parseInt(url.searchParams.get("limit") ?? "40", 10) || 40, 700);
  const countback = tf === "Monthly" ? 780 : tf === "Weekly" ? 260 : 120;
  const search = (url.searchParams.get("q") ?? "").toUpperCase();

  try {
    const symbols = await listStockSymbols();
    const eligible = symbols.filter(s => isOrdinaryShare(s.symbol));
    const filtered = search ? eligible.filter(s => s.symbol.includes(search)) : eligible;
    const rows: any[] = [];
    let scanned = 0;
    for (const item of filtered) {
      const sym = item.symbol;
      if (rows.length >= limit) break;
      try {
        const raw = await getDailyBars(sym, 0, 0, countback);
        const agg = aggregate(raw, tf);
        if (agg.length < 10) continue;
        scanned++;
        const bars: Bar[] = agg.map((r: any) => ({ tradeDate: r.tradeDate, open: r.open, high: r.high, low: r.low, close: r.close, volume: r.volume }));
        const res = compute(system, bars);
        rows.push({ symbol: sym, ...res.metrics, signal: res.signal, score: res.score });
      } catch {
        // skip
      }
    }
    rows.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    return Response.json({ system, timeframe: tf, scanned, totalEligible: eligible.length, rows });
  } catch (e) {
    return Response.json({ error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}