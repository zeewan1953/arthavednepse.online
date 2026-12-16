import { getDailyBars, listStockSymbols } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let cache: { at: number; data: any } | null = null;
const CACHE_MS = 10 * 60 * 1000;

function ret(bars: any[], n: number): number | null {
  if (bars.length < n + 1) return null;
  const last = bars[bars.length - 1];
  const prev = bars[bars.length - 1 - n];
  const lc = Number(last.close ?? 0);
  const pc = Number(prev.close ?? 0);
  if (!pc) return null;
  return ((lc - pc) / pc) * 100;
}

export async function GET() {
  if (cache && Date.now() - cache.at < CACHE_MS) {
    return Response.json(cache.data);
  }
  const idxBars = await getDailyBars("NEPSE INDEX", 0, 0, 400).catch(() => []);
  const symbols = await listStockSymbols().catch(() => []);

  const items: any[] = [];
  for (const s of symbols) {
    try {
      const bars = await getDailyBars(s.symbol, 0, 0, 400).catch(() => []);
      if (!bars || bars.length < 64) continue;
      const r3 = ret(bars, 63);
      const r6 = ret(bars, 126);
      const ir3 = ret(idxBars, 63);
      const ir6 = ret(idxBars, 126);
      const beat3 = r3 !== null && ir3 !== null ? r3 - ir3 : null;
      const beat6 = r6 !== null && ir6 !== null ? r6 - ir6 : null;
      if (beat3 === null && beat6 === null) continue;
      const avg = (beat3 !== null && beat6 !== null) ? (beat3 + beat6) / 2 : (beat3 ?? beat6);
      items.push({
        symbol: s.symbol,
        name: s.name,
        sector: s.sector,
        ret3: r3,
        ret6: r6,
        idxRet3: ir3,
        idxRet6: ir6,
        beat3,
        beat6,
        avgBeat: avg,
      });
    } catch {
      // skip
    }
  }

  // percentile rank of avgBeat
  const sorted = [...items].sort((a, b) => a.avgBeat - b.avgBeat);
  for (const it of items) {
    const rank = sorted.findIndex((x) => x.symbol === it.symbol);
    const pct = sorted.length > 1 ? (rank / (sorted.length - 1)) * 100 : 50;
    it.rsScore = Math.round(pct);
  }

  const leaders = items.filter((i) => i.rsScore >= 90).length;
  const payload = {
    indexClose: idxBars.length ? Number(idxBars[idxBars.length - 1].close) : null,
    indexDate: idxBars.length ? idxBars[idxBars.length - 1].tradeDate : null,
    count: items.length,
    leaders,
    rows: items.sort((a, b) => b.rsScore - a.rsScore),
  };
  cache = { at: Date.now(), data: payload };
  return Response.json(payload);
}
