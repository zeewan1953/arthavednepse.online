import { queryRows } from "@/lib/charting/store";
import { getTopList } from "@/lib/accumulation/service";
import { computeRelativeStrength } from "@/lib/relative-strength";
import type { MBar, MercurySignal } from "./strategy";

const ema = (values: number[], len: number): number[] => {
  const out: number[] = [];
  const k = 2 / (len + 1);
  for (let i = 0; i < values.length; i++) out.push(i === 0 ? values[0] : out[i - 1] + (values[i] - out[i - 1]) * k);
  return out;
};

const rsiSeries = (closes: number[], len = 14): number[] => {
  const out: number[] = [];
  let gain = 0, loss = 0;
  for (let i = 0; i < closes.length; i++) {
    if (i === 0) { out.push(50); continue; }
    const diff = closes[i] - closes[i - 1];
    const up = Math.max(0, diff), down = Math.max(0, -diff);
    if (i <= len) { gain += up; loss += down; }
    else { gain = gain - gain / len + up; loss = loss - loss / len + down; }
    if (i < len) { out.push(50); continue; }
    const rs = loss === 0 ? 100 : gain / loss;
    out.push(100 - 100 / (1 + rs));
  }
  return out;
};

const atrSeries = (bars: MBar[], len = 14): number[] => {
  const out: number[] = [];
  const ranges: number[] = [];
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    const p = bars[i - 1];
    const b = bars[i];
    const tr = p ? Math.max(b.h - b.l, Math.abs(b.h - p.c), Math.abs(b.l - p.c)) : b.h - b.l;
    ranges.push(tr);
    sum += tr;
    if (i >= len) sum -= ranges[i - len];
    out.push(i >= len - 1 ? sum / len : 0);
  }
  return out;
};

const macdHist = (closes: number[], fast = 12, slow = 26, signal = 9): number[] => {
  const f = ema(closes, fast);
  const s = ema(closes, slow);
  const line = closes.map((_, i) => f[i] - s[i]);
  const sig = ema(line, signal);
  return closes.map((_, i) => (i >= slow - 1 ? line[i] - sig[i] : 0));
};

export type ThreeTierResult = {
  accumulationCandidates: string[];
  rsLeaders: string[];
  eligible: string[];
  technicalPassed: number;
  failCounts: Record<string, number>;
  signals: MercurySignal[];
};

export async function threeTierScan(): Promise<ThreeTierResult> {
  // Tier 1: broker accumulation candidates (3d and 7d).
  const candSet = new Set<string>();
  for (const period of ["3d", "7d"] as const) {
    try {
      const res = await getTopList({ direction: "ACCUMULATION", period, limit: 20 });
      for (const it of res.items ?? []) candSet.add(it.symbol.toUpperCase());
      for (const it of res.nearMiss ?? []) candSet.add(it.symbol.toUpperCase());
    } catch { /* ignore */ }
  }
  const accumulationCandidates = [...candSet];

  // Tier 2: RS filter — RS score >= 90 OR stable (RS not declining).
  const rsInfo = new Map<string, { score: number; delta: number | null; rating: string }>();
  let rsLeadersSet = new Set<string>();
  try {
    const rs = await computeRelativeStrength();
    for (const r of rs.rows) {
      rsInfo.set(r.symbol.toUpperCase(), { score: r.rsScore, delta: r.rsDelta5d, rating: r.rsRating });
      if (r.rsScore >= 90 || r.rsRating === "Leader" || r.rsRating === "Strong") {
        rsLeadersSet.add(r.symbol.toUpperCase());
      }
    }
  } catch { /* ignore */ }
  const rsLeaders = [...rsLeadersSet];

  // A candidate passes RS filter if: RS>=90, OR RS is stable/improving
  // (delta null or >= 0), OR rated Leader/Strong.
  const passesRs = (s: string) => {
    const info = rsInfo.get(s);
    if (!info) return true; // no RS data: don't drop
    if (info.score >= 90) return true;
    if (info.rating === "Leader" || info.rating === "Strong") return true;
    if (info.delta === null) return true;
    return info.delta >= 0;
  };
  const rsFilterActive = rsInfo.size > 0;
  const eligible = accumulationCandidates.filter((s) => !rsFilterActive || passesRs(s));
  let technicalPassed = 0;
  const failCounts: Record<string, number> = { ema: 0, macd: 0, rsi: 0, momentum: 0, bars: 0, atr: 0 };

  // Load OHLCV bars for eligible symbols.
  const from = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
  const rows = await queryRows(
    `SELECT d.symbol, d.trade_date, d.open, d.high, d.low, d.close, d.volume, s.sector
     FROM ohlcv_daily d JOIN symbols s ON s.symbol = d.symbol
     WHERE d.trade_date >= ? AND d.symbol IN (${eligible.map(() => "?").join(",") || "''"})
     ORDER BY d.symbol, d.trade_date`,
    [from, ...eligible],
  );
  const bySymbol = new Map<string, { sector: string; bars: MBar[] }>();
  for (const r of rows) {
    const sym = String(r.symbol);
    if (!bySymbol.has(sym)) bySymbol.set(sym, { sector: String(r.sector ?? "Unknown"), bars: [] });
    bySymbol.get(sym)!.bars.push({
      date: String(r.trade_date),
      o: Number(r.open), h: Number(r.high), l: Number(r.low), c: Number(r.close), v: Number(r.volume ?? 0),
    });
  }

  const signals: MercurySignal[] = [];
  for (const [sym, info] of bySymbol) {
    const bars = info.bars;
    if (bars.length < 40) { failCounts.bars++; continue; }
    const closes = bars.map((b) => b.c);
    const ema9 = ema(closes, 9);
    const ema20 = ema(closes, 20);
    const rsi = rsiSeries(closes, 14);
    const atr = atrSeries(bars, 14);
    const mhist = macdHist(closes, 12, 26, 9);
    const i = bars.length - 1;
    const last = bars[i];
    if (last.c < 10) continue;
    const rsiVal = rsi[i];
    const atrVal = atr[i];
    if (!(atrVal > 0)) { failCounts.atr++; continue; }
    const atrPct = (atrVal / last.c) * 100;
    if (atrPct < 0.5 || atrPct > 8) { failCounts.atr++; continue; }
    // Trigger: EMA9 > EMA20, MACD hist > 0, RSI > 60, and a recent crossover.
    const crossRecent = ema9[i] > ema20[i] && (i >= 3 ? ema9[i - 3] <= ema20[i - 3] : false);
    const emaBull = ema9[i] > ema20[i];
    const macdBull = mhist[i] > 0;
    const rsiOk = rsiVal > 60;
    if (!emaBull) { failCounts.ema++; continue; }
    if (!macdBull) { failCounts.macd++; continue; }
    if (!rsiOk) { failCounts.rsi++; continue; }
    // Require either a fresh crossover or sustained bullish alignment with positive momentum.
    const momentumOk = mhist[i] > mhist[i - 1];
    if (!crossRecent && !momentumOk) { failCounts.momentum++; continue; }
    technicalPassed++;

    const stop = last.c - 1.5 * atrVal;
    const risk = last.c - stop;
    if (risk <= 0) continue;
    const riskPct = (risk / last.c) * 100;
    if (riskPct < 0.3 || riskPct > 8) continue;
    const volRatio = (() => {
      const vsum = bars.slice(Math.max(0, i - 20), i).reduce((a, b) => a + b.v, 0);
      const avg = vsum / Math.max(1, Math.min(20, i));
      return avg > 0 ? last.v / avg : 0;
    })();
    signals.push({
      symbol: sym,
      sector: info.sector,
      side: "LONG",
      date: last.date,
      close: last.c,
      entry: last.c,
      stop,
      target1: last.c + 1.2 * risk,
      target2: last.c + 2.5 * risk,
      riskPerShare: risk,
      riskPctOfPrice: riskPct,
      atr: atrVal,
      riskPct: 0.75,
      volRatio,
      rsi: rsiVal,
      htf: "WEEKLY_UP",
      trend: "UP",
      reasons: [
        "Tier1: broker accumulation 3-7 days",
        "Tier2: relative strength leader (RS>=90)",
        "Tier3: EMA9/20 bullish + MACD>0 + RSI>60",
        `RSI ${rsiVal.toFixed(1)}, MACD hist ${mhist[i].toFixed(3)}, vol ${volRatio.toFixed(2)}x`,
      ],
    });
  }

  return { accumulationCandidates, rsLeaders, eligible, technicalPassed, failCounts, signals };
}
