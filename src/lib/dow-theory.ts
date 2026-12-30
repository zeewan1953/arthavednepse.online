// Dow Theory – Trend Analysis engine (pure, deterministic).
// Uses confirmed swing pivots only. No mock data.
export type DowTf = "1D" | "1W" | "1M" | "3M" | "1Y";

export type DowCandle = {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
};

export type DowSwing = {
  type: "high" | "low";
  index: number;
  date: string;
  price: number;
  confirmedDate: string;
};

export type DowStructure = "Bullish" | "Bearish" | "Sideways" | "Transition" | "Insufficient Data";

export type DowBreakout = {
  direction: "bullish" | "bearish" | null;
  status: "confirmed" | "potential" | "none";
  level: number | null;
  date: string | null;
  close: number | null;
  bullishLevel: number | null;
  bearishLevel: number | null;
  state: "bullish-confirmed" | "bearish-confirmed" | "bullish-potential" | "bearish-potential" | "range";
  distanceBullishPct: number | null;
  distanceBearishPct: number | null;
};

export type DowComponents = {
  structure: number | null;
  breakout: number | null;
  multiTimeframe: number | null;
  volume: number | null;
  persistence: number | null;
};

export type DowAnalysis = {
  timeframe: DowTf;
  candleCount: number;
  dataStatus: "ok" | "insufficient" | "unavailable";
  swings: { highs: DowSwing[]; lows: DowSwing[] };
  structure: DowStructure;
  hh: boolean | null;
  hl: boolean | null;
  lh: boolean | null;
  ll: boolean | null;
  breakout: DowBreakout;
  volumeRatio: number | null;
  components: DowComponents;
  strength: number | null;
  signedStrength: number | null;
  strengthComplete: boolean;
  swingParams: { left: number; right: number; atrPeriod: number; minSwingAtr: number };
  notes: string[];
};

export const DOW_SWING_PARAMS = { left: 3, right: 3, atrPeriod: 14, minSwingAtr: 1.0 };

function isNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

export function validateCandles(raw: DowCandle[]): { ok: DowCandle[]; issues: string[] } {
  const issues: string[] = [];
  const seen = new Set<string>();
  const out: DowCandle[] = [];
  const sorted = [...raw].sort((a, b) => a.date.localeCompare(b.date));
  for (const c of sorted) {
    if (!c.date || !/^\d{4}-\d{2}-\d{2}$/.test(c.date)) { issues.push(`bad date ${c.date}`); continue; }
    if (seen.has(c.date)) { issues.push(`duplicate ${c.date}`); continue; }
    seen.add(c.date);
    if (!isNum(c.open) || !isNum(c.high) || !isNum(c.low) || !isNum(c.close)) { issues.push(`missing OHLC ${c.date}`); continue; }
    // Some official index feeds store 0 for unavailable open; coerce to close rather than drop the candle.
    let open = c.open, high = c.high, low = c.low;
    if (open <= 0 && c.close > 0) { open = c.close; }
    if (high <= 0 && c.close > 0) { high = c.close; }
    if (low <= 0 && c.close > 0) { low = c.close; }
    if (high < low) { const t = high; high = low; low = t; }
    if (open <= 0 || high <= 0 || low <= 0 || c.close <= 0) { issues.push(`non-positive ${c.date}`); continue; }
    c.open = open; c.high = high; c.low = low;
    if (c.high < c.low || c.high < c.open || c.high < c.close || c.low > c.open || c.low > c.close) { issues.push(`OHLC invalid ${c.date}`); continue; }
    out.push(c);
  }
  return { ok: out, issues };
}

// True Range + Wilder ATR
export function computeATR(candles: DowCandle[], period = 14): (number | null)[] {
  const n = candles.length;
  const tr: number[] = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const h = candles[i].high, l = candles[i].low;
    if (i === 0) { tr[i] = h - l; continue; }
    const pc = candles[i - 1].close;
    tr[i] = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
  }
  const atr: (number | null)[] = new Array(n).fill(null);
  if (n < period) return atr;
  // first ATR = SMA of first `period` TR
  let sum = 0;
  for (let i = 0; i < period; i++) sum += tr[i];
  atr[period - 1] = sum / period;
  for (let i = period; i < n; i++) {
    atr[i] = ((atr[i - 1] as number) * (period - 1) + tr[i]) / period;
  }
  return atr;
}

function mondayOf(dateStr: string): string {
  const d = new Date(dateStr + "T00:00:00Z");
  const day = d.getUTCDay(); // 0 Sun
  const diff = (day === 0 ? -6 : 1 - day);
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}

function quarterOf(dateStr: string): string {
  const y = dateStr.slice(0, 4);
  const m = Number(dateStr.slice(5, 7));
  const q = Math.floor((m - 1) / 3) + 1;
  return `${y}-Q${q}`;
}

function yearOf(dateStr: string): string {
  return dateStr.slice(0, 4);
}

export function aggregateTimeframe(candles: DowCandle[], tf: DowTf): DowCandle[] {
  if (tf === "1D") return [...candles];
  // 3M and 1Y use a rolling daily window (documented convention). This keeps
  // enough confirmed pivots for structure analysis on short NEPSE histories.
  if (tf === "3M") return candles.slice(Math.max(0, candles.length - 66));
  if (tf === "1Y") return candles.slice(Math.max(0, candles.length - 252));
  const groups = new Map<string, DowCandle[]>();
  for (const c of candles) {
    let key = c.date;
    if (tf === "1W") key = mondayOf(c.date);
    else if (tf === "1M") key = c.date.slice(0, 7);
    else if (tf === "3M") key = quarterOf(c.date);
    else if (tf === "1Y") key = yearOf(c.date);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(c);
  }
  const out: DowCandle[] = [];
  for (const [key, arr] of groups) {
    arr.sort((a, b) => a.date.localeCompare(b.date));
    out.push({
      date: arr[arr.length - 1].date,
      open: arr[0].open,
      high: Math.max(...arr.map((x) => x.high)),
      low: Math.min(...arr.map((x) => x.low)),
      close: arr[arr.length - 1].close,
      volume: arr.reduce((s, x) => s + (x.volume ?? 0), 0) || null,
    });
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

export function findSwings(candles: DowCandle[], params = DOW_SWING_PARAMS): { highs: DowSwing[]; lows: DowSwing[] } {
  const { left, right, atrPeriod, minSwingAtr } = params;
  const atr = computeATR(candles, atrPeriod);
  const highs: DowSwing[] = [];
  const lows: DowSwing[] = [];
  const n = candles.length;
  for (let i = left; i < n - right; i++) {
    const leftH = candles.slice(i - left, i).map((c) => c.high);
    const rightH = candles.slice(i + 1, i + 1 + right).map((c) => c.high);
    const leftL = candles.slice(i - left, i).map((c) => c.low);
    const rightL = candles.slice(i + 1, i + 1 + right).map((c) => c.low);
    const maxLh = Math.max(...leftH), maxRh = Math.max(...rightH);
    const minLl = Math.min(...leftL), minRl = Math.min(...rightL);
    // Swing High. Significance is measured against the opposite pivot
    // (last swing low), not against the previous swing high: a new high in an
    // uptrend is often close to the old high but still a valid HH.
    if (candles[i].high >= maxLh && candles[i].high >= maxRh && (candles[i].high > maxLh || candles[i].high > maxRh)) {
      const a = atr[i] ?? 0;
      const refLow = lows.length ? lows[lows.length - 1].price : Math.min(...leftL);
      const moveOk = a === 0 ? candles[i].high > refLow : candles[i].high - refLow >= minSwingAtr * a;
      const last = highs[highs.length - 1];
      if (last && i - last.index <= left + right) {
        if (candles[i].high > last.price) { last.price = candles[i].high; last.date = candles[i].date; last.index = i; last.confirmedDate = candles[i + right].date; }
      } else if (moveOk) {
        highs.push({ type: "high", index: i, date: candles[i].date, price: candles[i].high, confirmedDate: candles[i + right].date });
      }
    }
    // Swing Low. Significance is measured against the last swing high.
    if (candles[i].low <= minLl && candles[i].low <= minRl && (candles[i].low < minLl || candles[i].low < minRl)) {
      const a = atr[i] ?? 0;
      const refHigh = highs.length ? highs[highs.length - 1].price : Math.max(...leftH);
      const moveOk = a === 0 ? candles[i].low < refHigh : refHigh - candles[i].low >= minSwingAtr * a;
      const last = lows[lows.length - 1];
      if (last && i - last.index <= left + right) {
        if (candles[i].low < last.price) { last.price = candles[i].low; last.date = candles[i].date; last.index = i; last.confirmedDate = candles[i + right].date; }
      } else if (moveOk) {
        lows.push({ type: "low", index: i, date: candles[i].date, price: candles[i].low, confirmedDate: candles[i + right].date });
      }
    }
  }
  return { highs, lows };
}

export function classifyStructure(swings: { highs: DowSwing[]; lows: DowSwing[] }): {
  structure: DowStructure; hh: boolean | null; hl: boolean | null; lh: boolean | null; ll: boolean | null;
} {
  const H = swings.highs, L = swings.lows;
  if (H.length < 2 || L.length < 2) {
    return { structure: "Insufficient Data", hh: null, hl: null, lh: null, ll: null };
  }
  const hLast = H[H.length - 1], hPrev = H[H.length - 2];
  const lLast = L[L.length - 1], lPrev = L[L.length - 2];
  const hh = hLast.price > hPrev.price;
  const hl = lLast.price > lPrev.price;
  const lh = hLast.price < hPrev.price;
  const ll = lLast.price < lPrev.price;
  if (hh && hl) return { structure: "Bullish", hh, hl, lh: false, ll: false };
  if (lh && ll) return { structure: "Bearish", hh: false, hl: false, lh, ll };
  if ((hh && !hl && !ll) || (hl && !hh && !lh)) return { structure: "Transition", hh, hl, lh, ll };
  if (lh && !ll) return { structure: "Transition", hh, hl, lh, ll };
  // range-bound: highs/lows within ~1 ATR of each other
  return { structure: "Sideways", hh, hl, lh, ll };
}

export function detectBreakout(candles: DowCandle[], swings: { highs: DowSwing[]; lows: DowSwing[] }, structure?: DowStructure): DowBreakout {
  const empty: DowBreakout = {
    direction: null, status: "none", level: null, date: null, close: null,
    bullishLevel: null, bearishLevel: null, state: "range",
    distanceBullishPct: null, distanceBearishPct: null,
  };
  if (candles.length === 0) return empty;
  const last = candles[candles.length - 1];
  const lastHigh = swings.highs.length ? swings.highs[swings.highs.length - 1].price : null;
  const lastLow = swings.lows.length ? swings.lows[swings.lows.length - 1].price : null;
  const bullConfirmed = lastHigh != null && last.close > lastHigh;
  const bearConfirmed = lastLow != null && last.close < lastLow;
  const distBull = lastHigh != null && lastHigh > 0 ? ((lastHigh - last.close) / lastHigh) * 100 : null;
  const distBear = lastLow != null && lastLow > 0 ? ((last.close - lastLow) / lastLow) * 100 : null;
  // Only the CURRENT completed close can confirm a break. Old closes that
  // crossed and later reversed must not stay "confirmed" forever.
  if (bullConfirmed) {
    const aligned = structure === "Bullish";
    return { direction: "bullish", status: aligned ? "confirmed" : "potential", level: lastHigh, date: last.date, close: last.close, bullishLevel: lastHigh, bearishLevel: lastLow, state: aligned ? "bullish-confirmed" : "bullish-potential", distanceBullishPct: distBull, distanceBearishPct: distBear };
  }
  if (bearConfirmed) {
    const aligned = structure === "Bearish";
    return { direction: "bearish", status: aligned ? "confirmed" : "potential", level: lastLow, date: last.date, close: last.close, bullishLevel: lastHigh, bearishLevel: lastLow, state: aligned ? "bearish-confirmed" : "bearish-potential", distanceBullishPct: distBull, distanceBearishPct: distBear };
  }
  return { ...empty, bullishLevel: lastHigh, bearishLevel: lastLow, close: last.close, distanceBullishPct: distBull, distanceBearishPct: distBear };
}

export function volumeRatio(candles: DowCandle[], n = 20): number | null {
  if (candles.length < 2) return null;
  const last = candles[candles.length - 1];
  if (last.volume == null) return null;
  const prev = candles.slice(Math.max(0, candles.length - 1 - n), candles.length - 1);
  const vols = prev.map((c) => c.volume).filter((v): v is number => v != null);
  if (!vols.length) return null;
  const avg = vols.reduce((s, v) => s + v, 0) / vols.length;
  if (avg <= 0) return null;
  return last.volume / avg;
}

export function analyzeTimeframe(
  candles: DowCandle[],
  tf: DowTf,
  allTfStructures?: Record<DowTf, DowStructure>,
): DowAnalysis {
  const notes: string[] = [];
  const { ok, issues } = validateCandles(candles);
  if (issues.length) notes.push(...issues.slice(0, 5));
  if (ok.length === 0) {
    return {
      timeframe: tf, candleCount: 0, dataStatus: "unavailable",
      swings: { highs: [], lows: [] }, structure: "Insufficient Data",
      hh: null, hl: null, lh: null, ll: null,
      breakout: { direction: null, status: "none", level: null, date: null, close: null, bullishLevel: null, bearishLevel: null, state: "range", distanceBullishPct: null, distanceBearishPct: null },
      volumeRatio: null, components: { structure: null, breakout: null, multiTimeframe: null, volume: null, persistence: null },
      strength: null, signedStrength: null, strengthComplete: false, swingParams: DOW_SWING_PARAMS, notes,
    };
  }
  const swings = findSwings(ok, DOW_SWING_PARAMS);
  const cls = classifyStructure(swings);
  const brk = detectBreakout(ok, swings, cls.structure);
  const vr = volumeRatio(ok, 20);
  // data status
  let dataStatus: "ok" | "insufficient" | "unavailable" = "ok";
  if (ok.length < 10 || swings.highs.length < 2 || swings.lows.length < 2) dataStatus = "insufficient";

  // components
  const structureScore = (cls.structure === "Bullish" || cls.structure === "Bearish") ? 40 : (cls.structure === "Insufficient Data" ? null : 0);
  // breakout aligned?
  let breakoutScore: number | null = 0;
  if (brk.status === "none") breakoutScore = 0;
  else {
    const aligned = (cls.structure === "Bullish" && brk.direction === "bullish") || (cls.structure === "Bearish" && brk.direction === "bearish");
    breakoutScore = aligned ? 20 : 0;
  }
  if (dataStatus === "insufficient") { breakoutScore = null; }
  // volume score
  let volumeScore: number | null = null;
  if (vr != null) {
    const supports = (cls.structure === "Bullish" && vr >= 1) || (cls.structure === "Bearish" && vr >= 1) || (cls.structure === "Sideways");
    volumeScore = supports ? 10 : 0;
  }
  // persistence: candles since last swing
  let persistenceScore: number | null = null;
  const lastSwingIdx = Math.max(
    swings.highs.length ? swings.highs[swings.highs.length - 1].index : -1,
    swings.lows.length ? swings.lows[swings.lows.length - 1].index : -1,
  );
  if (lastSwingIdx >= 0) {
    const since = ok.length - 1 - lastSwingIdx;
    persistenceScore = Math.min(since / 20, 1) * 10;
  }
  // multi-timeframe
  let mtfScore: number | null = null;
  if (allTfStructures) {
    const valid = Object.values(allTfStructures).filter((s) => s !== "Insufficient Data");
    if (valid.length > 0) {
      const primary = cls.structure;
      const dir = primary === "Bullish" ? "Bullish" : primary === "Bearish" ? "Bearish" : null;
      if (dir) {
        const agreeing = valid.filter((s) => s === dir).length;
        mtfScore = (agreeing / valid.length) * 20;
      } else {
        mtfScore = 0;
      }
    }
  }

  const components: DowComponents = {
    structure: structureScore,
    breakout: breakoutScore,
    multiTimeframe: mtfScore,
    volume: volumeScore,
    persistence: persistenceScore,
  };

  // total
  const vals = [components.structure, components.breakout, components.multiTimeframe, components.volume, components.persistence];
  const available = vals.filter((v): v is number => v != null);
  const anyMissing = vals.some((v) => v == null);
  const strength = available.length ? available.reduce((s, v) => s + v, 0) : null;
  const signedStrength = strength == null ? null : cls.structure === "Bearish" ? -strength : cls.structure === "Bullish" ? strength : 0;
  const strengthComplete = !anyMissing && available.length === 5;

  return {
    timeframe: tf, candleCount: ok.length, dataStatus,
    swings, structure: cls.structure,
    hh: cls.hh, hl: cls.hl, lh: cls.lh, ll: cls.ll,
    breakout: brk, volumeRatio: vr, components,
    strength, signedStrength, strengthComplete, swingParams: DOW_SWING_PARAMS, notes,
  };
}

export function analyzeAllTimeframes(candles1d: DowCandle[]): Record<DowTf, DowAnalysis> {
  const tfs: DowTf[] = ["1D", "1W", "1M", "3M", "1Y"];
  const byTf: Record<DowTf, DowCandle[]> = {} as Record<DowTf, DowCandle[]>;
  for (const tf of tfs) byTf[tf] = aggregateTimeframe(candles1d, tf);
  // first pass structures
  const structs: Record<DowTf, DowStructure> = {} as Record<DowTf, DowStructure>;
  for (const tf of tfs) {
    const s = analyzeTimeframe(byTf[tf], tf);
    structs[tf] = s.structure;
  }
  // second pass with mtf
  const out: Record<DowTf, DowAnalysis> = {} as Record<DowTf, DowAnalysis>;
  for (const tf of tfs) {
    out[tf] = analyzeTimeframe(byTf[tf], tf, structs);
  }
  return out;
}

export function structureLabel(s: DowStructure): string {
  return s;
}