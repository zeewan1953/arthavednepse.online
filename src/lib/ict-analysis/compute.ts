import type { IctAnalysis, IctBar, IctLevel } from "./types";

function swings(bars: IctBar[], left = 2, right = 2): { highs: number[]; lows: number[]; highIdx: number[]; lowIdx: number[] } {
  const highs: number[] = [];
  const lows: number[] = [];
  const highIdx: number[] = [];
  const lowIdx: number[] = [];
  for (let i = left; i < bars.length - right; i++) {
    let isH = true;
    let isL = true;
    for (let j = i - left; j <= i + right; j++) {
      if (j === i) continue;
      if (bars[j].h >= bars[i].h) isH = false;
      if (bars[j].l <= bars[i].l) isL = false;
    }
    if (isH) { highs.push(bars[i].h); highIdx.push(i); }
    if (isL) { lows.push(bars[i].l); lowIdx.push(i); }
  }
  return { highs, lows, highIdx, lowIdx };
}

function eqLevels(vals: number[], tolPct = 0.002): number[] {
  const out: number[] = [];
  const sorted = [...vals].sort((a, b) => a - b);
  for (let i = 0; i < sorted.length; i++) {
    const cluster = [sorted[i]];
    for (let j = i + 1; j < sorted.length; j++) {
      if (Math.abs(sorted[j] - sorted[i]) / Math.max(sorted[i], 1) <= tolPct) cluster.push(sorted[j]);
      else break;
    }
    if (cluster.length >= 2) {
      const avg = cluster.reduce((a, b) => a + b, 0) / cluster.length;
      if (!out.some((x) => Math.abs(x - avg) / Math.max(avg, 1) <= tolPct)) out.push(+avg.toFixed(2));
    }
  }
  return out;
}

export function computeIct(symbol: string, timeframe: string, bars: IctBar[]): IctAnalysis {
  const n = bars.length;
  const empty: IctAnalysis = {
    symbol, timeframe, bars: n, structure: "Ranging", bos: [], choch: [], mss: false,
    bullishOB: [], bearishOB: [], fvg: [], liquidityPools: [], bsl: null, ssl: null,
    sweeps: [], equalHighs: [], equalLows: [], dealingRange: null, equilibrium: null,
    premium: "—", discount: "—", ote: null, prevDayHL: null, prevWeekHL: null,
    killZones: [], direction: "Neutral", mainSignal: "Insufficient data", levels: [],
  };
  if (n < 10) return empty;

  const { highs, lows, highIdx, lowIdx } = swings(bars);
  // structure
  let structure: IctAnalysis["structure"] = "Ranging";
  if (highs.length >= 2 && lows.length >= 2) {
    const hh = highs[highs.length - 1] > highs[highs.length - 2];
    const hl = lows[lows.length - 1] > lows[lows.length - 2];
    const lh = highs[highs.length - 1] < highs[highs.length - 2];
    const ll = lows[lows.length - 1] < lows[lows.length - 2];
    if (hh && hl) structure = "Bullish";
    else if (lh && ll) structure = "Bearish";
  }

  // BOS / CHoCH
  const bos: string[] = [];
  const choch: string[] = [];
  let mss = false;
  const lastClose = bars[n - 1].c;
  if (highs.length && lastClose > highs[highs.length - 1]) {
    if (structure === "Bearish") { choch.push("Bullish CHoCH above " + highs[highs.length - 1].toFixed(2)); mss = true; }
    else bos.push("Bullish BOS above " + highs[highs.length - 1].toFixed(2));
  }
  if (lows.length && lastClose < lows[lows.length - 1]) {
    if (structure === "Bullish") { choch.push("Bearish CHoCH below " + lows[lows.length - 1].toFixed(2)); mss = true; }
    else bos.push("Bearish BOS below " + lows[lows.length - 1].toFixed(2));
  }

  // Order blocks: last opposite candle before a break
  const bullishOB: IctLevel[] = [];
  const bearishOB: IctLevel[] = [];
  for (let i = Math.max(1, n - 30); i < n - 1; i++) {
    const impulsiveUp = bars[i + 1].c > bars[i].h && bars[i + 1].c - bars[i + 1].o > (bars[i + 1].h - bars[i + 1].l) * 0.6;
    const impulsiveDown = bars[i + 1].c < bars[i].l && bars[i + 1].o - bars[i + 1].c > (bars[i + 1].h - bars[i + 1].l) * 0.6;
    if (impulsiveUp && bars[i].c < bars[i].o) bullishOB.push({ name: "Bullish OB", price: +((bars[i].h + bars[i].l) / 2).toFixed(2), kind: "bull" });
    if (impulsiveDown && bars[i].c > bars[i].o) bearishOB.push({ name: "Bearish OB", price: +((bars[i].h + bars[i].l) / 2).toFixed(2), kind: "bear" });
  }
  // dedupe keep last 3
  const dedupe = (arr: IctLevel[]) => arr.slice(-3);

  // FVG
  const fvg: IctLevel[] = [];
  for (let i = 1; i < n - 1; i++) {
    const prev = bars[i - 1], cur = bars[i], next = bars[i + 1];
    if (prev.h < next.l) fvg.push({ name: "Bullish FVG", price: +((prev.h + next.l) / 2).toFixed(2), kind: "bull" });
    if (prev.l > next.h) fvg.push({ name: "Bearish FVG", price: +((prev.l + next.h) / 2).toFixed(2), kind: "bear" });
  }
  const fvgLast = fvg.slice(-6);

  // Equal highs/lows
  const equalHighs = eqLevels(highs);
  const equalLows = eqLevels(lows);

  // Liquidity pools: swing highs/lows clustered
  const liquidityPools: IctLevel[] = [];
  for (const h of equalHighs) liquidityPools.push({ name: "BSL (Equal Highs)", price: h, kind: "bull" });
  for (const l of equalLows) liquidityPools.push({ name: "SSL (Equal Lows)", price: l, kind: "bear" });

  // BSL/SSL
  const recent = bars.slice(-20);
  const bsl = recent.length ? Math.max(...recent.map((b) => b.h)) : null;
  const ssl = recent.length ? Math.min(...recent.map((b) => b.l)) : null;

  // Sweeps
  const sweeps: string[] = [];
  const prevHigh = highs.length ? highs[highs.length - 1] : null;
  const prevLow = lows.length ? lows[lows.length - 1] : null;
  const last = bars[n - 1];
  if (prevHigh != null && last.h > prevHigh && last.c < prevHigh) sweeps.push("Sell-side sweep above " + prevHigh.toFixed(2));
  if (prevLow != null && last.l < prevLow && last.c > prevLow) sweeps.push("Buy-side sweep below " + prevLow.toFixed(2));

  // Dealing range
  const window = bars.slice(-50);
  const drHigh = Math.max(...window.map((b) => b.h));
  const drLow = Math.min(...window.map((b) => b.l));
  const dealingRange = { high: +drHigh.toFixed(2), low: +drLow.toFixed(2) };
  const equilibrium = +((drHigh + drLow) / 2).toFixed(2);
  const range = drHigh - drLow;
  const premium = range > 0 ? ((lastClose - equilibrium) / (range / 2) * 100).toFixed(1) + "% above equilibrium" : "—";
  const discount = range > 0 ? ((equilibrium - lastClose) / (range / 2) * 100).toFixed(1) + "% below equilibrium" : "—";

  // OTE: 61.8-78.6 retracement of dealing range (bullish: from low up)
  const ote = {
    low: +(drLow + range * 0.618).toFixed(2),
    high: +(drLow + range * 0.786).toFixed(2),
  };

  // Prev day/week high/low
  function groupHL(bars: IctBar[], keyFn: (b: IctBar) => string): { high: number; low: number } | null {
    const groups = new Map<string, IctBar[]>();
    for (const b of bars) {
      const k = keyFn(b);
      const arr = groups.get(k) ?? [];
      arr.push(b);
      groups.set(k, arr);
    }
    const keys = [...groups.keys()].sort();
    if (keys.length < 2) return null;
    const prev = groups.get(keys[keys.length - 2])!;
    return { high: Math.max(...prev.map((b) => b.h)), low: Math.min(...prev.map((b) => b.l)) };
  }
  const prevDayHL = groupHL(bars, (b) => new Date(b.t * 1000).toISOString().slice(0, 10));
  const prevWeekHL = groupHL(bars, (b) => {
    const d = new Date(b.t * 1000);
    const tmp = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const dn = tmp.getUTCDay() || 7;
    tmp.setUTCDate(tmp.getUTCDate() + 4 - dn);
    const ys = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
    const week = Math.ceil(((tmp.getTime() - ys.getTime()) / 86400000 + 1) / 7);
    return `${tmp.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
  });

  // Kill zones / session timing
  const killZones: string[] = [];
  const hour = new Date().getUTCHours();
  // NEPSE session 11:00-15:00 NPT (05:15-09:15 UTC)
  const nptHour = (hour + 5 + (new Date().getUTCMinutes() >= 45 ? 1 : 0)) % 24; // rough
  if (nptHour >= 11 && nptHour < 15) killZones.push("NEPSE Session (11:00-15:00 NPT)");
  else killZones.push("Outside NEPSE session (last verified data)");

  // Direction
  let direction: IctAnalysis["direction"] = "Neutral";
  if (structure === "Bullish" && (bos.length || choch.length)) direction = "Bullish";
  else if (structure === "Bearish" && (bos.length || choch.length)) direction = "Bearish";

  const mainSignal =
    direction === "Bullish" ? (choch.length ? "Bullish CHoCH/MSS" : "Bullish BOS") :
    direction === "Bearish" ? (choch.length ? "Bearish CHoCH/MSS" : "Bearish BOS") :
    "Ranging / Neutral";

  const levels: IctLevel[] = [];
  if (bsl != null) levels.push({ name: "BSL", price: bsl, kind: "bull" });
  if (ssl != null) levels.push({ name: "SSL", price: ssl, kind: "bear" });
  if (prevDayHL) { levels.push({ name: "Prev Day High", price: +prevDayHL.high.toFixed(2), kind: "neutral" }); levels.push({ name: "Prev Day Low", price: +prevDayHL.low.toFixed(2), kind: "neutral" }); }
  if (prevWeekHL) { levels.push({ name: "Prev Week High", price: +prevWeekHL.high.toFixed(2), kind: "neutral" }); levels.push({ name: "Prev Week Low", price: +prevWeekHL.low.toFixed(2), kind: "neutral" }); }
  for (const o of dedupe(bullishOB)) levels.push(o);
  for (const o of dedupe(bearishOB)) levels.push(o);
  for (const f of fvgLast) levels.push(f);

  return {
    symbol, timeframe, bars: n, structure, bos, choch, mss,
    bullishOB: dedupe(bullishOB), bearishOB: dedupe(bearishOB), fvg: fvgLast,
    liquidityPools, bsl, ssl, sweeps, equalHighs, equalLows, dealingRange,
    equilibrium, premium, discount, ote, prevDayHL, prevWeekHL, killZones,
    direction, mainSignal, levels,
  };
}