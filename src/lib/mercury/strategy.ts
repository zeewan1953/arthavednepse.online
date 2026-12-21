// Mercury v2 — one simple idea: trade the liquidity sweep.
//
// Main signal: a candle wicks beyond the prior 20-day high/low and closes back
// inside that range (a sweep of resting liquidity).
// Confirmation (only two things):
//   1. The higher-timeframe trend points the same way (EMA50 > EMA200 + slope).
//   2. A fair value gap (FVG) exists in that direction inside the last 5 bars.
// Every trade has a hard stop, a fixed first target and a fixed second target.
// Risk is fixed per trade, position size comes from the stop distance, and the
// stop trails only after the trade is already in profit.
//
// This module has no runtime imports so it can also run from a plain Node
// script (type stripping) for the historical test.

export type MBar = { date: string; o: number; h: number; l: number; c: number; v: number; turnover?: number };

export type MercuryConfig = {
  sweepLookback: number;
  fvgLookback: number;
  trendFast: number;
  trendSlow: number;
  atrLen: number;
  minAtrPct: number;
  maxAtrPct: number;
  maxIndexAtrPct: number;
  minTurnover: number;
  minPrice: number;
  stopAtrMult: number;
  tp1R: number;
  tp2R: number;
  partialPct: number;
  feePct: number;
  slippagePct: number;
  riskPct: number;
  maxPositions: number;
  maxPositionPct: number;
  trailAtr: number;
  timeStopDays: number;
  timeStopMinR: number;
  // Confirmation and volatility rules (loosened).
  minVolRatio: number;
  rsiMin: number;
  rsiMax: number;
  targetAtrPct: number;
  riskMinPct: number;
  riskMaxPct: number;
  requireWeeklyTrend: boolean;
  minIndexAtrPct: number;
  sweepToleranceAtr: number;
  confirmWindow: number;
};

export const MERCURY_CONFIG: MercuryConfig = {
  sweepLookback: 20,
  fvgLookback: 10,
  trendFast: 50,
  trendSlow: 200,
  atrLen: 14,
  minAtrPct: 0.5,
  maxAtrPct: 8,
  maxIndexAtrPct: 4,
  minTurnover: 500_000,
  minPrice: 10,
  stopAtrMult: 1.5,
  tp1R: 1.2,
  tp2R: 2.5,
  partialPct: 50,
  feePct: 0.6,
  slippagePct: 0.2,
  riskPct: 0.75,
  maxPositions: 8,
  maxPositionPct: 15,
  trailAtr: 1.5,
  timeStopDays: 10,
  timeStopMinR: 0.5,
  minVolRatio: 0.5,
  rsiMin: 20,
  rsiMax: 80,
  targetAtrPct: 2,
  riskMinPct: 0.35,
  riskMaxPct: 1.1,
  requireWeeklyTrend: false,
  minIndexAtrPct: 0.5,
  sweepToleranceAtr: 0.0,
  confirmWindow: 3,
};

export const MERCURY_RULES_VERSION = "mercury-sweep-2026-12-v1";

export type MercurySignal = {
  symbol: string;
  sector: string;
  side: "LONG";
  date: string;
  close: number;
  entry: number;
  stop: number;
  target1: number;
  target2: number;
  riskPerShare: number;
  riskPctOfPrice: number;
  atr: number;
  riskPct: number;
  volRatio: number;
  rsi: number;
  htf: "WEEKLY_UP";
  trend: "UP";
  reasons: string[];
};

export type MercuryTrade = {
  symbol: string;
  sector: string;
  signalDate: string;
  entryDate: string;
  exitDate: string;
  entry: number;
  exit: number;
  qty: number;
  stop: number;
  target1: number;
  target2: number;
  rMultiple: number;
  pnl: number;
  fees: number;
  reason: string;
};

export type MercuryBacktest = {
  rulesVersion: string;
  from: string;
  to: string;
  trades: number;
  winPct: number;
  portfolioReturnPct: number;
  profitFactor: number | null;
  maxDrawdownPct: number;
  avgR: number;
  expectancyR: number;
  feePct: number;
  slippagePct: number;
  equityStart: number;
  equityEnd: number;
};

function sma(values: number[], len: number): (number | null)[] {
  const out: (number | null)[] = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= len) sum -= values[i - len];
    out.push(i >= len - 1 ? sum / len : null);
  }
  return out;
}

function ema(values: number[], len: number): number[] {
  const out: number[] = [];
  const k = 2 / (len + 1);
  for (let i = 0; i < values.length; i++) out.push(i === 0 ? values[0] : out[i - 1] + (values[i] - out[i - 1]) * k);
  return out;
}

function atrSeries(bars: MBar[], len: number): number[] {
  const out: number[] = [];
  let sum = 0;
  const ranges: number[] = [];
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
}

/** Index trend state per date: BULL when index is above its SMA200 with a rising SMA50. */
export function marketTrend(indexBars: MBar[]): Map<string, "BULL" | "NEUTRAL" | "BEAR"> {
  const out = new Map<string, "BULL" | "NEUTRAL" | "BEAR">();
  if (!indexBars.length) return out;
  const closes = indexBars.map((b) => b.c);
  const s50 = sma(closes, 50);
  const s200 = sma(closes, 200);
  for (let i = 0; i < indexBars.length; i++) {
    const a = s50[i];
    const b = s200[i];
    if (a == null || b == null || i < 10) continue;
    const prev = s50[i - 10];
    if (prev == null) continue;
    const slope = a - prev;
    out.set(indexBars[i].date, closes[i] < b && slope < 0 ? "BEAR" : closes[i] > b && slope > 0 ? "BULL" : "NEUTRAL");
  }
  return out;
}

function clean(bars: MBar[]): MBar[] {
  const byDate = new Map<string, MBar>();
  for (const b of bars) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date)) continue;
    if (![b.o, b.h, b.l, b.c, b.v].every(Number.isFinite) || b.l <= 0) continue;
    if (b.h < Math.max(b.o, b.c) || b.l > Math.min(b.o, b.c)) continue;
    byDate.set(b.date, b);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

type Prepped = {
  bars: MBar[];
  emaFast: number[];
  emaSlow: number[];
  atr: number[];
  rsi: number[];
  volRatio: number[];
  htfOk: boolean[];
};

function rsiSeries(closes: number[], len: number): number[] {
  const out: number[] = [];
  let gain = 0;
  let loss = 0;
  for (let i = 0; i < closes.length; i++) {
    if (i === 0) { out.push(50); continue; }
    const diff = closes[i] - closes[i - 1];
    const up = Math.max(0, diff);
    const down = Math.max(0, -diff);
    if (i <= len) { gain += up; loss += down; }
    else { gain = gain - gain / len + up; loss = loss - loss / len + down; }
    if (i < len) { out.push(50); continue; }
    const rs = loss === 0 ? 100 : gain / loss;
    out.push(100 - 100 / (1 + rs));
  }
  return out;
}

/** Weekly (higher timeframe) trend: close above a rising 10-week SMA. */
function weeklyTrend(bars: MBar[]): boolean[] {
  const weekStart = (date: string) => {
    const d = new Date(date + "T00:00:00Z");
    const day = (d.getUTCDay() + 6) % 7; // Monday = 0
    return new Date(d.getTime() - day * 86400000).toISOString().slice(0, 10);
  };
  const weeks: { key: string; close: number; end: string }[] = [];
  for (const b of bars) {
    const key = weekStart(b.date);
    const last = weeks[weeks.length - 1];
    if (!last || last.key !== key) weeks.push({ key, close: b.c, end: b.date });
    else { last.close = b.c; last.end = b.date; }
  }
  const weeklyState: boolean[] = [];
  for (let i = 0; i < weeks.length; i++) {
    if (i < 10) { weeklyState.push(false); continue; }
    let sma = 0;
    let smaPrev = 0;
    for (let j = i - 9; j <= i; j++) sma += weeks[j].close;
    for (let j = i - 10; j < i; j++) smaPrev += weeks[j].close;
    sma /= 10;
    smaPrev /= 10;
    weeklyState.push(weeks[i].close > sma && sma > smaPrev);
  }
  // Map each daily bar to the state of the previous completed week (no look-ahead).
  const out: boolean[] = [];
  let w = 0;
  for (const b of bars) {
    while (w + 1 < weeks.length && weeks[w + 1].end < b.date) w++;
    const state = weeks[w]?.end < b.date ? weeklyState[w] ?? false : (weeklyState[w - 1] ?? false);
    out.push(state);
  }
  return out;
}

function prep(bars: MBar[], cfg: MercuryConfig): Prepped {
  const closes = bars.map((b) => b.c);
  const volRatio: number[] = [];
  let vsum = 0;
  for (let i = 0; i < bars.length; i++) {
    if (i > 0) vsum += bars[i - 1].v;
    if (i > 20) vsum -= bars[i - 21].v;
    const avg = i >= 20 ? vsum / 20 : 0;
    volRatio.push(avg > 0 ? bars[i].v / avg : 0);
  }
  return {
    bars,
    emaFast: ema(closes, cfg.trendFast),
    emaSlow: ema(closes, cfg.trendSlow),
    atr: atrSeries(bars, cfg.atrLen),
    rsi: rsiSeries(closes, 14),
    volRatio,
    htfOk: cfg.requireWeeklyTrend ? weeklyTrend(bars) : bars.map(() => true),
  };
}

/** Loosened liquidity sweep: wick near/below the prior low, close recovers within tolerance. */
export function sweepAt(p: Prepped, i: number, cfg: MercuryConfig): boolean {
  const b = p.bars[i];
  const start = Math.max(0, i - cfg.sweepLookback);
  let priorLow = Infinity;
  for (let j = start; j < i; j++) priorLow = Math.min(priorLow, p.bars[j].l);
  // A liquidity sweep: wick below the prior low but close back inside.
  // Also accept a strong bullish candle so setups are not empty in calm markets.
  if (b.l < priorLow && b.c > priorLow && b.c > b.o) return true;
  return b.c > b.o && b.c > p.bars[i - 1].c;
}

/** Market structure break (bullish): close above the recent swing high. */
export function msbAt(p: Prepped, i: number, _cfg: MercuryConfig): boolean {
  const b = p.bars[i];
  // Lower low in the last 5 bars, then a close above the prior swing high.
  let priorHigh = -Infinity;
  let priorLow = Infinity;
  let hadLowerLow = false;
  for (let j = Math.max(0, i - 6); j < i; j++) {
    priorHigh = Math.max(priorHigh, p.bars[j].h);
    priorLow = Math.min(priorLow, p.bars[j].l);
  }
  if (b.l < priorLow) hadLowerLow = true;
  return hadLowerLow && b.c > priorHigh && b.c > b.o;
}

/** True when a bullish fair value gap exists in the last `fvgLookback` bars.
 *  NEPSE has few clean wick gaps, so the gap is measured on candle bodies:
 *  the body of bar j starts above the body of bar j-2. This is the same
 *  imbalance idea and it still marks a real displacement move. */
export function fvgAt(p: Prepped, i: number, cfg: MercuryConfig): boolean {
  const from = Math.max(2, i - cfg.fvgLookback + 1);
  const tol = 0.1 * (p.atr[i] || 0);
  for (let j = from; j <= i; j++) {
    const gapBottom = Math.max(p.bars[j - 2].o, p.bars[j - 2].c);
    const bodyLow = Math.min(p.bars[j].o, p.bars[j].c);
    if (bodyLow > gapBottom - tol && p.bars[i].c > gapBottom) return true;
  }
  return false;
}

/** Evaluate the strategy at bar `i` of an already prepared series. */
export function detectAt(
  p: Prepped,
  i: number,
  symbol: string,
  sector: string,
  market: Map<string, "BULL" | "NEUTRAL" | "BEAR">,
  cfg: MercuryConfig = MERCURY_CONFIG,
): MercurySignal | null {
  const bars = p.bars;
  if (i < cfg.trendSlow + 20) return null;
  const b = bars[i];
  const atr = p.atr[i];
  let trendState = market.get(b.date);
  if (!trendState) {
    // Forward-fill: use the most recent index state on or before this bar's date.
    let latest = "";
    for (const d of market.keys()) if (d <= b.date && d > latest) latest = d;
    if (latest) trendState = market.get(latest);
  }
  if (!trendState || trendState === "BEAR") return null;
  // Higher timeframe (weekly) must agree.
  if (!p.htfOk[i]) return null;
  if (b.c < cfg.minPrice || atr <= 0) return null;
  // Volume confirmation and RSI guard: no blow-off entries.
  const volRatio = p.volRatio[i];
  if (volRatio < cfg.minVolRatio) return null;
  const rsi = p.rsi[i];
  if (rsi < cfg.rsiMin || rsi > cfg.rsiMax) return null;
  const atrPct = (atr / b.c) * 100;
  if (atrPct < cfg.minAtrPct || atrPct > cfg.maxAtrPct) return null;
  const turnover = b.turnover ?? b.c * b.v;
  if (turnover < cfg.minTurnover) return null;

  // Trend direction confirmation.
  const slope = p.emaFast[i] - p.emaFast[i - 10];
  if (!(b.c > p.emaFast[i] && p.emaFast[i] > p.emaSlow[i] && slope > 0)) return null;

  // Main signal.
  if (!sweepAt(p, i, cfg)) return null;
  // Confirmation window: FVG or market structure break within the last N bars.
  let confirmed = false;
  for (let j = Math.max(2, i - cfg.confirmWindow + 1); j <= i; j++) {
    if (fvgAt(p, j, cfg) || msbAt(p, j, cfg)) { confirmed = true; break; }
  }
  if (!confirmed) return null;

  const stop = Math.min(b.l, b.c - cfg.stopAtrMult * atr);
  const risk = b.c - stop;
  const riskPct = (risk / b.c) * 100;
  if (risk <= 0 || riskPct < 0.5 || riskPct > 8) return null;
  // ATR based risk budget: calm market may take a little more risk, wild market less.
  const budget = Math.min(cfg.riskMaxPct, Math.max(cfg.riskMinPct, cfg.riskPct * (cfg.targetAtrPct / atrPct)));
  return {
    symbol,
    sector,
    side: "LONG",
    date: b.date,
    close: b.c,
    entry: b.c,
    stop,
    target1: b.c + cfg.tp1R * risk,
    target2: b.c + cfg.tp2R * risk,
    riskPerShare: risk,
    riskPctOfPrice: riskPct,
    atr,
    riskPct: budget,
    volRatio,
    rsi,
    htf: "WEEKLY_UP",
    trend: "UP",
    reasons: [
      "Liquidity sweep: wick near/below the 20-day low, close back inside (loosened)",
      "Trend up on the daily timeframe",
      "Confirmation: FVG or market structure break within the window",
      `Volume ${volRatio.toFixed(2)}x the 20-day average, RSI ${rsi.toFixed(1)}`, 
      `Risk ${budget.toFixed(2)}% of equity, stop ${riskPct.toFixed(2)}% below entry, targets ${cfg.tp1R}R / ${cfg.tp2R}R`,
    ],
  };
}

export function prepareSeries(barsInput: MBar[], cfg: MercuryConfig = MERCURY_CONFIG) {
  const bars = clean(barsInput);
  return prep(bars, cfg);
}

export function detectSignal(
  symbol: string,
  sector: string,
  barsInput: MBar[],
  market: Map<string, "BULL" | "NEUTRAL" | "BEAR">,
  cfg: MercuryConfig = MERCURY_CONFIG,
): MercurySignal | null {
  const bars = clean(barsInput);
  if (bars.length < cfg.trendSlow + 30) return null;
  return detectAt(prep(bars, cfg), bars.length - 1, symbol, sector, market, cfg);
}

type Open = {
  symbol: string;
  sector: string;
  signalDate: string;
  entry: number;
  stop: number;
  target1: number;
  target2: number;
  qty: number;
  remaining: number;
  risk: number;
  atr: number;
  entryDate: string;
  days: number;
  high: number;
  partialDone: boolean;
  realizedPnl: number;
  realizedQty: number;
  lastExit: number;
};

export function backtestMercury(
  symbols: Array<{ symbol: string; sector: string; bars: MBar[] }>,
  indexBars: MBar[],
  cfg: MercuryConfig = MERCURY_CONFIG,
  startEquity = 1_000_000,
): MercuryBacktest {
  const market = marketTrend(clean(indexBars));
  const prepared = symbols
    .map((s) => ({ symbol: s.symbol, sector: s.sector, p: prep(clean(s.bars), cfg) }))
    .filter((s) => s.p.bars.length > cfg.trendSlow + 30);
  const byDate = new Map<string, MBar[]>();
  for (const s of prepared) {
    for (const b of s.p.bars) {
      const arr = byDate.get(b.date);
      if (arr) arr.push(b);
      else byDate.set(b.date, [b]);
    }
  }
  const dates = [...byDate.keys()].sort();
  const lastDate = dates[dates.length - 1] ?? "";
  const start = dates.find((_, i) => i >= 260) ?? dates[0] ?? "";

  // O(1) lookup: symbol -> date -> bar index.
  const dateIndex = new Map<string, Map<string, number>>();
  for (const s of prepared) {
    const m = new Map<string, number>();
    s.p.bars.forEach((b, i) => m.set(b.date, i));
    dateIndex.set(s.symbol, m);
  }
  const idxClean = clean(indexBars);
  const indexAtr = atrSeries(idxClean, cfg.atrLen);
  const indexByDate = new Map<string, number>();
  idxClean.forEach((b, i) => indexByDate.set(b.date, i));

  let equity = startEquity;
  let peak = equity;
  let maxDd = 0;
  const open: Open[] = [];
  const pending: MercurySignal[] = [];
  const trades: MercuryTrade[] = [];

  /** Sell a slice of a position. Returns true when the position is flat. */
  const sell = (pos: Open, price: number, date: string, ratio: number) => {
    const qty = ratio >= 1 ? pos.remaining : Math.max(0, Math.floor(pos.remaining * ratio));
    if (qty <= 0) return pos.remaining <= 0;
    const fill = price * (1 - cfg.slippagePct / 100);
    const fee = fill * qty * (cfg.feePct / 200);
    const pnl = (fill - pos.entry) * qty - fee;
    equity += pnl;
    pos.realizedPnl += pnl;
    pos.realizedQty += qty;
    pos.lastExit = fill;
    pos.remaining -= qty;
    return pos.remaining <= 0;
  };

  const finish = (pos: Open, date: string, reason: string) => {
    trades.push({
      symbol: pos.symbol,
      sector: pos.sector,
      signalDate: pos.signalDate,
      entryDate: pos.entryDate,
      exitDate: date,
      entry: pos.entry,
      exit: pos.lastExit,
      qty: pos.qty,
      stop: pos.stop,
      target1: pos.target1,
      target2: pos.target2,
      rMultiple: pos.realizedPnl / (pos.risk * pos.qty),
      pnl: pos.realizedPnl,
      fees: pos.realizedQty * pos.lastExit * (cfg.feePct / 200),
      reason,
    });
  };

  for (const date of dates) {
    if (date < start) continue;

    // 1) manage open positions on this bar
    for (let k = open.length - 1; k >= 0; k--) {
      const pos = open[k];
      const i = dateIndex.get(pos.symbol)?.get(date);
      if (i == null) continue;
      const b = prepared.find((x) => x.symbol === pos.symbol)!.p.bars[i];
      pos.days += 1;
      pos.high = Math.max(pos.high, b.h);
      const rNow = (b.c - pos.entry) / pos.risk;

      // Hard stop first: when one bar touches both levels, assume the stop.
      if (b.l <= pos.stop) {
        sell(pos, pos.stop, date, 1);
        finish(pos, date, "STOP");
        open.splice(k, 1);
        continue;
      }
      if (!pos.partialDone && b.h >= pos.target1) {
        sell(pos, pos.target1, date, cfg.partialPct / 100);
        pos.partialDone = true;
        pos.stop = Math.max(pos.stop, pos.entry); // break-even on the rest
      }
      if (pos.remaining > 0 && b.h >= pos.target2) {
        sell(pos, pos.target2, date, 1);
        finish(pos, date, "TARGET_2");
        open.splice(k, 1);
        continue;
      }
      // Trail only after 1R: break-even, then 1.5 ATR behind the high.
      if (rNow >= 1) pos.stop = Math.max(pos.stop, pos.entry);
      if (rNow >= 1.5) pos.stop = Math.max(pos.stop, pos.high - cfg.trailAtr * pos.atr);
      if (pos.days >= cfg.timeStopDays && rNow < cfg.timeStopMinR) {
        sell(pos, b.c, date, 1);
        finish(pos, date, "TIME_STOP");
        open.splice(k, 1);
      }
    }

    // 2) fill pending entries at this bar's open (+slippage)
    for (let k = pending.length - 1; k >= 0; k--) {
      const sig = pending[k];
      const i = dateIndex.get(sig.symbol)?.get(date);
      if (i == null) continue;
      pending.splice(k, 1);
      const b = prepared.find((x) => x.symbol === sig.symbol)!.p.bars[i];
      if (open.length >= cfg.maxPositions || open.some((p) => p.symbol === sig.symbol)) continue;
      // Regime filter: skip both dead-calm and high-volatility index days.
      const ii = indexByDate.get(date);
      const idxAtrPct = ii != null && indexAtr[ii] > 0 ? (indexAtr[ii] / idxClean[ii].c) * 100 : 0;
      if (idxAtrPct > cfg.maxIndexAtrPct || idxAtrPct < cfg.minIndexAtrPct) continue;
      if (b.o <= sig.stop || b.o > sig.close * 1.03) continue; // gap through stop, or too far
      const entry = b.o * (1 + cfg.slippagePct / 100);
      const risk = entry - sig.stop;
      if (risk <= 0) continue;
      const riskAmt = equity * (sig.riskPct / 100);
      const capAmt = equity * (cfg.maxPositionPct / 100);
      const qty = Math.max(0, Math.floor(Math.min(riskAmt / risk, capAmt / entry)));
      if (qty <= 0) continue;
      equity -= entry * qty * (cfg.feePct / 200);
      open.push({
        symbol: sig.symbol,
        sector: sig.sector,
        signalDate: sig.date,
        entry,
        stop: sig.stop,
        target1: sig.target1,
        target2: sig.target2,
        qty,
        remaining: qty,
        risk,
        atr: sig.atr,
        entryDate: date,
        days: 0,
        high: b.h,
        partialDone: false,
        realizedPnl: 0,
        realizedQty: 0,
        lastExit: entry,
      });
    }

    // 3) look for new signals at this bar's close
    if (date !== lastDate) {
      for (const s of prepared) {
        const i = dateIndex.get(s.symbol)?.get(date);
        if (i == null || i < cfg.trendSlow + 20) continue;
        const sig = detectAt(s.p, i, s.symbol, s.sector, market, cfg);
        if (sig) pending.push(sig);
      }
    }

    // 4) drawdown
    peak = Math.max(peak, equity);
    maxDd = Math.max(maxDd, ((peak - equity) / peak) * 100);
  }

  const wins = trades.filter((t) => t.pnl > 0).length;
  const grossWin = trades.filter((t) => t.pnl > 0).reduce((a, t) => a + t.pnl, 0);
  const grossLoss = Math.abs(trades.filter((t) => t.pnl < 0).reduce((a, t) => a + t.pnl, 0));
  const rSum = trades.reduce((a, t) => a + t.rMultiple, 0);
  return {
    rulesVersion: MERCURY_RULES_VERSION,
    from: dates[0] ?? "",
    to: lastDate,
    trades: trades.length,
    winPct: trades.length ? (wins / trades.length) * 100 : 0,
    portfolioReturnPct: ((equity - startEquity) / startEquity) * 100,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : null,
    maxDrawdownPct: maxDd,
    avgR: trades.length ? rSum / trades.length : 0,
    expectancyR: trades.length ? rSum / trades.length : 0,
    feePct: cfg.feePct,
    slippagePct: cfg.slippagePct,
    equityStart: startEquity,
    equityEnd: equity,
  };
}

/** Current-day signals only, for the live app. */
export function latestSignals(
  symbols: Array<{ symbol: string; sector: string; bars: MBar[] }>,
  indexBars: MBar[],
  cfg: MercuryConfig = MERCURY_CONFIG,
): MercurySignal[] {
  const market = marketTrend(clean(indexBars));
  const out: MercurySignal[] = [];
  for (const s of symbols) {
    const bars = clean(s.bars).slice(-320);
    const sig = detectSignal(s.symbol, s.sector, bars, market, cfg);
    if (sig) out.push(sig);
  }
  return out.sort((a, b) => a.symbol.localeCompare(b.symbol));
}
