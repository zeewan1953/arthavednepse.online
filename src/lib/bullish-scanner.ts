"use server";

import { listStockSymbols, queryRows } from "@/lib/charting/store";

export type BullishRow = {
  symbol: string;
  name: string;
  sector: string | null;
  close: number;
  asOf: string;
  moneyFlow: number;
  moneyFlowPct: number;
  momentum: number;
  momentumPct: number;
  relVolume: number;
  trendStrength: number;
  trendPct: number;
  score: number;
  color: "green" | "blue" | "orange" | "red";
  label: "Strong Bullish" | "Bullish" | "Early Pickup" | "Bearish / Weak";
  reason: string;
  entryLow: number;
  entryHigh: number;
  stopLoss: number;
  target: number;
  riskReward: number;
};

export type BullishResult = {
  rows: BullishRow[];
  asOf: string | null;
  universe: number;
  excludedCount: number;
  notes: string[];
};

type Bar = { d: string; o: number; h: number; l: number; c: number; v: number };

const isExcluded = (name: string, symbol: string): boolean => {
  const n = (name || "").toLowerCase();
  if (n.includes("promoter") || n.includes("promotor")) return true;
  if (n.includes("mutual fund") || n.includes("right share") || n.includes("rights issue")) return true;
  if (/debenture/i.test(n)) return true;
  if (/PO$/.test(symbol)) return true;
  return false;
};

function sma(vals: number[], n: number): number | null {
  if (vals.length < n) return null;
  const s = vals.slice(vals.length - n);
  return s.reduce((a, b) => a + b, 0) / s.length;
}

function atr(bars: Bar[], n = 14): number {
  if (bars.length < 2) return 0;
  const trs: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const h = bars[i].h, l = bars[i].l, pc = bars[i - 1].c;
    trs.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
  }
  const slice = trs.slice(-n);
  if (!slice.length) return 0;
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

function percentileRank(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  return values.map((v) => {
    if (n <= 1) return 50;
    let below = 0, ties = 0;
    for (const s of sorted) {
      if (s < v) below++;
      else if (s === v) ties++;
    }
    return Math.round(((below + ties / 2) / n) * 1000) / 10;
  });
}

export async function computeBullishScanner(): Promise<BullishResult> {
  const notes: string[] = [];
  const all = await listStockSymbols();
  const stockList = all.filter((s) => !isExcluded(s.name ?? "", s.symbol));
  const excludedCount = all.length - stockList.length;
  const symbols = stockList.map((s) => s.symbol);
  const meta = new Map(stockList.map((s) => [s.symbol, s]));

  if (!symbols.length) {
    return { rows: [], asOf: null, universe: 0, excludedCount, notes: ["No stocks found."] };
  }

  const ph = symbols.map(() => "?").join(",");
  const rows = (await queryRows(
    "SELECT symbol, trade_date, open, high, low, close, volume FROM ( SELECT symbol, trade_date, open, high, low, close, volume, ROW_NUMBER() OVER (PARTITION BY symbol ORDER BY trade_date DESC) AS rn FROM ohlcv_daily WHERE symbol IN (" + ph + ") AND close IS NOT NULL AND close > 0 ) WHERE rn <= 60 ORDER BY symbol, trade_date ASC",
    symbols,
  )) as any[];

  const barsBySymbol = new Map<string, Bar[]>();
  for (const r of rows) {
    const sym = String(r.symbol);
    if (!barsBySymbol.has(sym)) barsBySymbol.set(sym, []);
    barsBySymbol.get(sym)!.push({
      d: String(r.trade_date),
      o: Number(r.open),
      h: Number(r.high),
      l: Number(r.low),
      c: Number(r.close),
      v: Number(r.volume ?? 0),
    });
  }

  type Work = {
    symbol: string;
    bars: Bar[];
    close: number;
    asOf: string;
    mf: number;
    mom: number;
    relVol: number;
    trend: number;
    atr: number;
  };
  const work: Work[] = [];

  for (const sym of symbols) {
    const bars = barsBySymbol.get(sym);
    if (!bars || bars.length < 21) continue;
    const last = bars[bars.length - 1];
    if (!(last.c > 0)) continue;

    const n = Math.min(20, bars.length);
    const slice = bars.slice(bars.length - n);
    let mfvSum = 0, volSum = 0;
    for (const b of slice) {
      const range = b.h - b.l;
      const mfm = range > 0 ? ((b.c - b.l) - (b.h - b.c)) / range : 0;
      mfvSum += mfm * (b.v || 0);
      volSum += b.v || 0;
    }
    const mf = volSum > 0 ? mfvSum / volSum : 0;

    const baseIdx = bars.length - 1 - 20;
    const mom = baseIdx >= 0 && bars[baseIdx].c > 0
      ? ((last.c - bars[baseIdx].c) / bars[baseIdx].c) * 100
      : 0;

    const prevVols = bars.slice(Math.max(0, bars.length - 21), bars.length - 1).map((b) => b.v || 0);
    const avgV = prevVols.length ? prevVols.reduce((a, b) => a + b, 0) / prevVols.length : 0;
    const relVol = avgV > 0 ? (last.v || 0) / avgV : (last.v > 0 ? 1 : 0);

    const closes = bars.map((b) => b.c);
    const s5 = sma(closes, 5);
    const s20 = sma(closes, 20);
    const trend = s20 && s20 > 0 && s5 != null ? ((s5 - s20) / s20) * 100 : 0;

    work.push({
      symbol: sym,
      bars,
      close: last.c,
      asOf: last.d,
      mf,
      mom,
      relVol,
      trend,
      atr: atr(bars, 14),
    });
  }

  if (!work.length) {
    notes.push("Not enough stored bars to score any stock.");
    return { rows: [], asOf: null, universe: symbols.length, excludedCount, notes };
  }

  const mfPcts = percentileRank(work.map((w) => w.mf));
  const momPcts = percentileRank(work.map((w) => w.mom));
  const trendPcts = percentileRank(work.map((w) => w.trend));
  const relVolScores = work.map((w) => Math.max(0, Math.min(100, (Math.min(w.relVol, 3) / 3) * 100)));

  const asOf = work.reduce((m, w) => (w.asOf > m ? w.asOf : m), work[0].asOf);

  const rowsOut: BullishRow[] = work.map((w, i) => {
    const mfPct = mfPcts[i];
    const momPct = momPcts[i];
    const trendPct = trendPcts[i];
    const rvScore = relVolScores[i];
    const score = Math.round(0.4 * mfPct + 0.3 * momPct + 0.15 * rvScore + 0.15 * trendPct);

    let color: BullishRow["color"] = "red";
    let label: BullishRow["label"] = "Bearish / Weak";
    let reason = "Weak money flow and momentum; no confirmation.";
    const volConfirm = w.relVol >= 1.2;
    const trendConfirm = trendPct >= 55;
    const strongMF = mfPct >= 70;
    const strongMom = momPct >= 70;
    const earlyAcc = mfPct >= 60 && momPct < 60 && (volConfirm || w.relVol >= 1.1);

    if (strongMF && strongMom && volConfirm && trendConfirm) {
      color = "green"; label = "Strong Bullish";
      reason = "Strong money flow + momentum, confirmed by relative volume and trend.";
    } else if (mfPct >= 55 && momPct >= 55 && (volConfirm || trendConfirm)) {
      color = "blue"; label = "Bullish";
      reason = "Positive money flow and momentum with volume/trend support.";
    } else if (earlyAcc) {
      color = "orange"; label = "Early Pickup";
      reason = "Money flow rising ahead of price; early accumulation, watch for confirmation.";
    } else if (mfPct >= 45 && w.relVol >= 1.3 && momPct < 60) {
      color = "orange"; label = "Early Pickup";
      reason = "Volume spike with improving flow; potential early pickup.";
    } else {
      color = "red"; label = "Bearish / Weak";
      reason = mfPct < 40 ? "Weak money flow; selling pressure dominates." : "Momentum not confirmed; avoid bullish bias.";
    }

    const a = w.atr > 0 ? w.atr : w.close * 0.02;
    const stopLoss = Math.round((w.close - 1.5 * a) * 100) / 100;
    const target = Math.round((w.close + 3 * a) * 100) / 100;
    const entryLow = Math.round(w.close * 0.98 * 100) / 100;
    const entryHigh = Math.round(w.close * 1.01 * 100) / 100;
    const risk = w.close - stopLoss;
    const reward = target - w.close;
    const rr = risk > 0 ? Math.round((reward / risk) * 100) / 100 : 0;

    const m = meta.get(w.symbol);
    return {
      symbol: w.symbol,
      name: m?.name ?? w.symbol,
      sector: m?.sector ?? null,
      close: w.close,
      asOf: w.asOf,
      moneyFlow: Math.round(w.mf * 1000) / 1000,
      moneyFlowPct: mfPct,
      momentum: Math.round(w.mom * 100) / 100,
      momentumPct: momPct,
      relVolume: Math.round(w.relVol * 100) / 100,
      trendStrength: Math.round(w.trend * 100) / 100,
      trendPct: trendPct,
      score,
      color,
      label,
      reason,
      entryLow,
      entryHigh,
      stopLoss,
      target,
      riskReward: rr,
    };
  });

  rowsOut.sort((a, b) => b.score - a.score || b.moneyFlowPct - a.moneyFlowPct);

  return {
    rows: rowsOut,
    asOf,
    universe: symbols.length,
    excludedCount,
    notes,
  };
}
