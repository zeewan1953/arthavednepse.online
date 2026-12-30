// ARTHAVED NEPSE multi-timeframe signal engine (research + shadow only).
// Pure functions. No DB, no network, no broker. READY signals never auto-execute.
//
// Daily: regime gate + stock trend + Supertrend + OBV/CMF.
// 1h: pullback entry, confirmation candle, next-bar fill.
// Exits: capped ATR/swing stop, +3% half exit, ATR trail, 7-day time stop.
// Circuit: 15% (no 10% hard-code). Lower-circuit lock defers the sell.

export type HBar = {
  ts: number; date: string; hour: number;
  open: number; high: number; low: number; close: number; volume: number;
};

export type DBar = {
  date: string; open: number; high: number; low: number; close: number; volume: number;
  turnover?: number;
};

export type DailyCtx = {
  sma50: number;
  sma100: number;
  stBull: boolean;
  obvOk5: boolean;
  obvOk20: boolean;
  cmf: number;
  avgTurnover20: number;
  pct: number;
};

export type MtfOptions = {
  liquidityFloor: number;
  rsiMax: number;        // RSI(2) threshold
  downMin: number;       // consecutive down candles
  volDry: number;        // volume <= volDry * avg volume
  stopCapPct: number;    // 0.025 / 0.030 / 0.035 / 0.050
  atrStopMult: number;   // 1.5
  t1Pct: number;         // +3%
  trailAtrMult: number;  // 1.5
  timeStopDays: number;  // 7 trading days
  longDmaN: number;      // 50 or 100
  obvLookback: number;   // 5 or 20
  cmfMin: number;        // 0 or -0.05
  useRsi: boolean;
  useDown: boolean;
  trail: boolean;
  slippagePct: number;
  cgtRate: number;
  riskPct: number;
  initialCapital: number;
};

export const DEFAULT_MTF: MtfOptions = {
  liquidityFloor: 1_000_000,
  rsiMax: 10,
  downMin: 3,
  volDry: 0.8,
  stopCapPct: 0.035,
  atrStopMult: 1.5,
  t1Pct: 0.03,
  trailAtrMult: 1.5,
  timeStopDays: 7,
  longDmaN: 100,
  obvLookback: 20,
  cmfMin: 0,
  useRsi: true,
  useDown: true,
  trail: true,
  slippagePct: 0.001,
  cgtRate: 0.075,
  riskPct: 1,
  initialCapital: 100_000,
};

export type MtfEntry = {
  symbol: string;
  date: string;       // NPT date of the confirmation candle
  entryIdx: number;   // index of the fill bar
  entryPrice: number;
  stop: number;
  atr: number;
  swingLow: number;
};

export type MtfTrade = {
  symbol: string;
  entryDate: string;
  exitDate: string;
  entryPrice: number;
  exitPrice: number;
  stop: number;
  qty: number;
  net: number;
  rMultiple: number;
  exitReason: string;
  holdDays: number;
  atr: number;
  t1Hit?: boolean;
  entryIdx?: number;
  exitIdx?: number;
};

// ---------- resample ----------
export function resample1h(rows: Array<{ ts: number; open: number; high: number; low: number; close: number; volume: number }>): HBar[] {
  const map = new Map<string, HBar>();
  for (const r of rows) {
    // NEPSE is UTC+5:45. Shift epoch seconds, then read UTC parts as NPT wall clock.
    const d = new Date((Number(r.ts) + 5 * 3600 + 45 * 60) * 1000);
    const date = d.toISOString().slice(0, 10);
    const hour = d.getUTCHours();
    if (hour < 11 || hour > 14) continue;
    const key = `${date}|${hour}`;
    const cur = map.get(key);
    if (!cur) {
      map.set(key, { ts: Number(r.ts), date, hour, open: r.open, high: r.high, low: r.low, close: r.close, volume: r.volume });
    } else {
      cur.high = Math.max(cur.high, r.high);
      cur.low = Math.min(cur.low, r.low);
      cur.close = r.close;
      cur.volume += r.volume;
      cur.ts = Number(r.ts);
    }
  }
  return [...map.values()].sort((a, b) => (a.date === b.date ? a.hour - b.hour : a.date < b.date ? -1 : 1));
}

// ---------- indicators ----------
function smaAt(v: number[], i: number, n: number): number {
  if (i < n - 1) return NaN;
  let s = 0;
  for (let k = i - n + 1; k <= i; k++) s += v[k];
  return s / n;
}

function atrAt(bars: Array<{ high: number; low: number; close: number }>, i: number, n = 14): number {
  if (i < 1 || i < n) return NaN;
  let s = 0;
  for (let k = i - n + 1; k <= i; k++) {
    const prev = bars[k - 1].close;
    s += Math.max(bars[k].high - bars[k].low, Math.abs(bars[k].high - prev), Math.abs(bars[k].low - prev));
  }
  return s / n;
}

function rsiAt(closes: number[], i: number, n = 2): number {
  if (i < n) return NaN;
  let gain = 0, loss = 0;
  for (let k = i - n + 1; k <= i; k++) {
    const d = closes[k] - closes[k - 1];
    if (d >= 0) gain += d; else loss -= d;
  }
  if (gain + loss === 0) return 50;
  if (loss === 0) return 100;
  const rs = gain / loss;
  return 100 - 100 / (1 + rs);
}

function downStreak(bars: Array<{ close: number }>, i: number): number {
  let n = 0;
  for (let k = i; k > 0; k--) {
    if (bars[k].close < bars[k - 1].close) n++; else break;
  }
  return n;
}

export function supertrend(bars: DBar[], period = 10, mult = 1.4): boolean[] {
  const out: boolean[] = new Array(bars.length).fill(false);
  if (bars.length < period + 2) return out;
  const atr: number[] = new Array(bars.length).fill(NaN);
  for (let i = 1; i < bars.length; i++) atr[i] = atrAt(bars, i, period);
  let finalUpper = NaN, finalLower = NaN;
  let trend = 1;
  for (let i = period; i < bars.length; i++) {
    if (!isFinite(atr[i])) continue;
    const hl2 = (bars[i].high + bars[i].low) / 2;
    const bu = hl2 + mult * atr[i];
    const bl = hl2 - mult * atr[i];
    if (!isFinite(finalUpper)) { finalUpper = bu; finalLower = bl; }
    else {
      finalUpper = bu < finalUpper || bars[i - 1].close > finalUpper ? bu : finalUpper;
      finalLower = bl > finalLower || bars[i - 1].close < finalLower ? bl : finalLower;
    }
    if (trend === 1 && bars[i].close < finalLower) trend = -1;
    else if (trend === -1 && bars[i].close > finalUpper) trend = 1;
    out[i] = trend === 1;
  }
  return out;
}

function obvOkAt(bars: DBar[], i: number, n = 20): boolean {
  if (i < n) return true;
  let obv = 0;
  const vals: number[] = [];
  for (let k = 1; k <= i; k++) {
    if (bars[k].close > bars[k - 1].close) obv += bars[k].volume;
    else if (bars[k].close < bars[k - 1].close) obv -= bars[k].volume;
    vals.push(obv);
  }
  const ref = vals[vals.length - 1 - n] ?? 0;
  return vals[vals.length - 1] >= ref;
}

function cmfAt(bars: DBar[], i: number, n = 20): number {
  if (i < n) return 0;
  let mfv = 0, vol = 0;
  for (let k = i - n + 1; k <= i; k++) {
    const range = bars[k].high - bars[k].low;
    const m = range > 0 ? ((bars[k].close - bars[k].low) - (bars[k].high - bars[k].close)) / range : 0;
    mfv += m * bars[k].volume;
    vol += bars[k].volume;
  }
  return vol > 0 ? mfv / vol : 0;
}

export function buildDailyCtx(bars: DBar[]): DailyCtx[] {
  const closes = bars.map((b) => b.close);
  const st = supertrend(bars, 10, 1.4);
  return bars.map((b, i) => {
    const longN = Math.min(100, i + 1);
    return {
      sma50: i >= 49 ? smaAt(closes, i, 50) : NaN,
      sma100: i >= 49 ? smaAt(closes, i, longN) : NaN,
      stBull: st[i],
      obvOk5: obvOkAt(bars, i, 5),
      obvOk20: obvOkAt(bars, i, 20),
      cmf: cmfAt(bars, i, 20),
      avgTurnover20: i >= 19 ? smaAt(bars.map((x) => (x.turnover ?? x.close * x.volume)), i, 20) : 0,
      pct: i > 0 && bars[i - 1].close > 0 ? (b.close / bars[i - 1].close) - 1 : 0,
    };
  });
}

// ---------- entries ----------
export function findEntries(
  symbol: string,
  hbars: HBar[],
  daily: DBar[],
  ctx: DailyCtx[],
  opts: MtfOptions,
  regimeOk: Set<string>,
  venusBad: Set<string>,
  bookClosure: Set<string>,
  dbg?: Record<string, number>
): MtfEntry[] {
  const out: MtfEntry[] = [];
  const bump = (k: string) => { if (dbg) dbg[k] = (dbg[k] ?? 0) + 1; };
  if (hbars.length < 25 || daily.length < 60) { bump("short"); return out; }
  const closes = hbars.map((b) => b.close);
  const vols = hbars.map((b) => b.volume);
  const dailyDateIdx = new Map<string, number>();
  daily.forEach((d, i) => dailyDateIdx.set(d.date, i));

  for (let i = 21; i < hbars.length - 2; i++) {
    bump("iter");
    const date = hbars[i].date;
    const di = dailyDateIdx.get(date);
    if (di == null) { bump("no_daily_date"); continue; }
    const prev = di - 1; // no same-day daily close (anti-lookahead)
    if (prev < 50) { bump("prev_short"); continue; }
    const c = ctx[prev];
    const longDma = opts.longDmaN === 50 ? c.sma50 : c.sma100;
    if (!isFinite(longDma) || !(daily[prev].close > longDma)) { bump("not_above_long_dma"); continue; }
    if (!c.stBull) { bump("supertrend_bear"); continue; }
    const obvOk = opts.obvLookback === 5 ? c.obvOk5 : c.obvOk20;
    if (!obvOk) { bump("obv_bad"); continue; }
    if (c.cmf < opts.cmfMin) { bump("cmf_bad"); continue; }
    if (!regimeOk.has(daily[prev].date)) { bump("regime_bad"); continue; }
    if (c.avgTurnover20 < opts.liquidityFloor) { bump("illiquid"); continue; }
    if (Math.abs(c.pct) >= 0.13) { bump("near_circuit"); continue; }
    if (venusBad.has(date)) { bump("venus_bad"); continue; }
    if (bookClosure.has(date)) { bump("book_closure"); continue; }

    const rsi = opts.useRsi ? rsiAt(closes, i, 2) : 50;
    const pull = (opts.useRsi && rsi <= opts.rsiMax) || (opts.useDown && downStreak(hbars, i) >= opts.downMin);
    if (!pull) { bump("not_pullback"); continue; }
    const av = smaAt(vols, i, 20);
    if (!(av > 0 && vols[i] <= opts.volDry * av)) { bump("vol_not_dry"); continue; }

    // confirmation candle closes above the pullback high and above its open
    const conf = hbars[i + 1];
    if (!(conf.close > hbars[i].high && conf.close > conf.open && conf.high > conf.low)) { bump("no_confirm"); continue; }
    const fill = hbars[i + 2];
    if (!fill || fill.open <= 0) { bump("no_fill"); continue; }

    const entryPrice = fill.open * (1 + opts.slippagePct);
    const atr = atrAt(hbars, i + 1, 14);
    if (!isFinite(atr) || atr <= 0) { bump("bad_atr"); continue; }
    const swingLow = Math.min(hbars[i].low, hbars[i - 1].low, hbars[i + 1].low, hbars[i + 2].low);
    let dist = Math.max(opts.atrStopMult * atr, entryPrice - swingLow);
    dist = Math.min(dist, opts.stopCapPct * entryPrice);
    if (!(dist > 0 && dist < entryPrice)) { bump("bad_stop"); continue; }
    bump("ENTRY");
    out.push({ symbol, date: fill.date, entryIdx: i + 2, entryPrice, stop: entryPrice - dist, atr, swingLow });
  }
  return out;
}

// ---------- costs (same rules as the main engine) ----------
function fees(side: "BUY" | "SELL", value: number): number {
  const sebon = value * 0.00015;
  const brok = Math.max(50, value * (value >= 500_000 ? 0.0015 : 0.003));
  const dp = side === "SELL" ? 25 : 0;
  return sebon + brok + dp;
}

// ---------- exit simulation ----------
export function simulateMtf(
  symbol: string,
  hbars: HBar[],
  daily: DBar[],
  dailyDateIdx: Map<string, number>,
  e: MtfEntry,
  opts: MtfOptions
): MtfTrade | null {
  const qty = Math.floor((opts.initialCapital * (opts.riskPct / 100)) / (e.entryPrice - e.stop));
  if (qty < 1) return null;
  if (qty * e.entryPrice < 5000) return null;

  const entryDaily = dailyDateIdx.get(e.date);
  if (entryDaily == null) return null;
  const stopDate = daily[Math.min(entryDaily + opts.timeStopDays, daily.length - 1)]?.date;
  if (!stopDate) return null;

  let stop = e.stop;
  let remaining = 1;
  let t1Done = false;
  let realized = 0;
  let exit = 0;
  let exitIdx = -1;
  let reason = "TIME";
  let halfQty = 0;

  for (let j = e.entryIdx; j < hbars.length; j++) {
    const b = hbars[j];
    if (b.date > stopDate) break;
    // locked lower circuit (no range, price at the floor): cannot sell
    const lockedLower = b.high === b.low && j > 0 && b.close < hbars[j - 1].close * 0.86;
    if (lockedLower) continue;

    if (!t1Done && b.high >= e.entryPrice * (1 + opts.t1Pct)) {
      const t1Price = b.open >= e.entryPrice * (1 + opts.t1Pct) ? b.open : e.entryPrice * (1 + opts.t1Pct);
      halfQty = Math.floor(qty / 2);
      if (halfQty > 0) {
        realized += halfQty * t1Price * (1 - opts.slippagePct);
        remaining = (qty - halfQty) / qty;
        stop = Math.max(stop, e.entryPrice * 1.005);
        t1Done = true;
      }
    }

    // gap or intra-bar stop
    if (b.open <= stop) { exit = b.open * (1 - opts.slippagePct); exitIdx = j; reason = "GAP_STOP"; break; }
    if (b.low <= stop) { exit = stop * (1 - opts.slippagePct); exitIdx = j; reason = "STOP"; break; }

    if (opts.trail && t1Done) {
      const a = atrAt(hbars, j, 14);
      if (isFinite(a) && a > 0) stop = Math.max(stop, b.high - opts.trailAtrMult * a);
    }
    exit = b.close * (1 - opts.slippagePct);
    exitIdx = j;
  }

  if (exitIdx < 0) {
    const last = hbars[hbars.length - 1];
    exit = last.close * (1 - opts.slippagePct);
    exitIdx = hbars.length - 1;
    reason = "OPEN";
  }

  const finalQty = qty - halfQty;
  const gross = realized + finalQty * exit - qty * e.entryPrice;
  const buyFee = fees("BUY", qty * e.entryPrice);
  const sellValue = realized + finalQty * exit;
  const sellFee = fees("SELL", sellValue);
  const beforeTax = gross - buyFee - sellFee;
  const cgt = beforeTax > 0 ? beforeTax * opts.cgtRate : 0;
  const net = beforeTax - cgt;
  const riskPerShare = e.entryPrice - e.stop;

  return {
    symbol,
    entryDate: e.date,
    exitDate: hbars[exitIdx].date,
    entryPrice: Number(e.entryPrice.toFixed(4)),
    exitPrice: Number(exit.toFixed(4)),
    stop: Number(e.stop.toFixed(4)),
    qty,
    net: Number(net.toFixed(2)),
    rMultiple: Number((net / Math.max(0.01, riskPerShare * qty)).toFixed(4)),
    exitReason: reason,
    holdDays: Math.max(0, (dailyDateIdx.get(hbars[exitIdx].date) ?? entryDaily) - entryDaily),
    atr: Number(e.atr.toFixed(4)),
    t1Hit: t1Done,
    entryIdx: e.entryIdx,
    exitIdx: exitIdx,
  };
}
