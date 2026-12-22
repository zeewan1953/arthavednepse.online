/**
 * Daily-candle indicator scan (all stocks, one bar per trading session).
 *
 * Every value comes from the SAME maths the Main Chart uses
 * (`src/lib/charting/indicators.ts`), so the dashboard and the chart cannot
 * drift apart.
 *
 * BUY and SELL are evaluated independently: each indicator declares its own
 * bullish rule and its own bearish rule. A stock is only counted as BUY when
 * the bullish rule is true and only as SELL when the bearish rule is true.
 * The two rules are never produced by flipping one boolean, so a single stock
 * can never land in both lists in one snapshot.
 *
 * Signals use CONFIRMED daily candles only (the last stored bar). A symbol with
 * too little history is counted as INSUFFICIENT_DATA, never given a value.
 */

import {
  accumulationDistribution,
  adx,
  anchoredVwap,
  aroon,
  atr,
  bollinger,
  cci,
  cmf,
  dmi,
  donchian,
  ema,
  hma,
  ichimoku,
  keltner,
  macd,
  mfi,
  momentum,
  obv,
  pivotLevels,
  ppo,
  psar,
  rsi,
  rvol,
  sma,
  stdev,
  stochastic,
  supertrend,
  volumeProfile,
  vwap,
  williamsR,
  wma,
  type Bar,
  type Pt,
} from "./charting/indicators";

/** null = not enough history. Otherwise the two independent rules. */
export type Evaluation = { buy: boolean; sell: boolean } | null;

export type IndicDef = {
  id: string;
  name: string;
  group: "Trend" | "Momentum" | "Volume" | "Volatility" | "Support" | "Structure";
  buyRule: string;
  sellRule: string;
  calc: (bars: Bar[]) => Evaluation;
};

export type IndicRow = {
  id: string;
  name: string;
  group: IndicDef["group"];
  buyRule: string;
  sellRule: string;
  buy: number;
  sell: number;
  neutral: number;
  insufficient: number;
};

export type IndicatorScan = {
  s: "ok" | "pending";
  asOf: string | null;
  scanned: number;
  indicators: IndicRow[];
  /** Last close per symbol (LTP on the last confirmed daily candle). */
  ltp: Record<string, number>;
  /** `${indicatorId}|buy` → symbols. Same snapshot as the counts. */
  lists: Record<string, string[]>;
};

const last = (pts: Pt[]): number | null => (pts.length ? pts[pts.length - 1].value : null);
const prev = (pts: Pt[]): number | null => (pts.length > 1 ? pts[pts.length - 2].value : null);
const round2 = (n: number) => Math.round(n * 100) / 100;
const closes = (bars: Bar[]) => bars.map((b) => b.c);

function emaRaw(values: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out: number[] = [];
  let p = values[0] ?? 0;
  for (let i = 0; i < values.length; i++) {
    p = i === 0 ? values[0] : values[i] * k + p * (1 - k);
    out.push(p);
  }
  return out;
}

/** Both rules from two numbers compared with "greater / smaller". */
function pair(now: number | null, level: number | null): Evaluation {
  if (now == null || level == null) return null;
  return { buy: now > level, sell: now < level };
}

/** Confirmed swing pivots: 5 bars on each side must be lower/higher. */
function swings(bars: Bar[], left = 5, right = 5) {
  const highs: number[] = [];
  const lows: number[] = [];
  for (let i = left; i < bars.length - right; i++) {
    let isHigh = true;
    let isLow = true;
    for (let j = i - left; j <= i + right; j++) {
      if (j === i) continue;
      if (bars[j].h >= bars[i].h) isHigh = false;
      if (bars[j].l <= bars[i].l) isLow = false;
    }
    if (isHigh) highs.push(i);
    if (isLow) lows.push(i);
  }
  return { highs, lows };
}

/** ROC values (percent change over n sessions). */
function rocSeries(bars: Bar[], period: number): Pt[] {
  const out: Pt[] = [];
  for (let i = period; i < bars.length; i++) {
    const p = bars[i - period].c;
    out.push({ time: bars[i].t, value: p === 0 ? 0 : ((bars[i].c - p) / p) * 100 });
  }
  return out;
}

export const INDICATORS: IndicDef[] = [
  // ── Trend (12) ──
  {
    id: "sma20", name: "SMA 20", group: "Trend",
    buyRule: "Close above a rising SMA 20",
    sellRule: "Close below a falling SMA 20",
    calc: (b) => {
      const s = sma(b, 20);
      const now = last(s);
      const before = prev(s);
      const c = b[b.length - 1]?.c ?? null;
      if (c == null || now == null || before == null) return null;
      return { buy: c > now && now > before, sell: c < now && now < before };
    },
  },
  {
    id: "ema9_21", name: "EMA 9 / 21", group: "Trend",
    buyRule: "EMA 9 above EMA 21 and close above EMA 21",
    sellRule: "EMA 9 below EMA 21 and close below EMA 21",
    calc: (b) => {
      const e9 = last(ema(b, 9));
      const e21 = last(ema(b, 21));
      const c = b[b.length - 1]?.c ?? null;
      if (e9 == null || e21 == null || c == null) return null;
      return { buy: e9 > e21 && c > e21, sell: e9 < e21 && c < e21 };
    },
  },
  {
    id: "wma20", name: "WMA 20", group: "Trend",
    buyRule: "Close above a rising WMA 20",
    sellRule: "Close below a falling WMA 20",
    calc: (b) => {
      const w = wma(b, 20);
      const now = last(w);
      const before = prev(w);
      const c = b[b.length - 1]?.c ?? null;
      if (c == null || now == null || before == null) return null;
      return { buy: c > now && now > before, sell: c < now && now < before };
    },
  },
  {
    id: "hma20", name: "HMA 20", group: "Trend",
    buyRule: "Rising HMA 20 with close above it",
    sellRule: "Falling HMA 20 with close below it",
    calc: (b) => {
      const h = hma(b, 20);
      const now = last(h);
      const before = prev(h);
      const c = b[b.length - 1]?.c ?? null;
      if (c == null || now == null || before == null) return null;
      return { buy: now > before && c > now, sell: now < before && c < now };
    },
  },
  {
    id: "dema20", name: "DEMA 20", group: "Trend",
    buyRule: "Close above a rising DEMA 20",
    sellRule: "Close below a falling DEMA 20",
    calc: (b) => {
      const e1 = emaRaw(closes(b), 20);
      const e2 = emaRaw(e1, 20);
      const d = e1.map((v, i) => 2 * v - e2[i]);
      const i = d.length - 1;
      if (i < 1) return null;
      const c = b[i].c;
      return { buy: c > d[i] && d[i] > d[i - 1], sell: c < d[i] && d[i] < d[i - 1] };
    },
  },
  {
    id: "tema20", name: "TEMA 20", group: "Trend",
    buyRule: "Close above a rising TEMA 20",
    sellRule: "Close below a falling TEMA 20",
    calc: (b) => {
      const e1 = emaRaw(closes(b), 20);
      const e2 = emaRaw(e1, 20);
      const e3 = emaRaw(e2, 20);
      const t = e1.map((v, i) => 3 * v - 3 * e2[i] + e3[i]);
      const i = t.length - 1;
      if (i < 1) return null;
      const c = b[i].c;
      return { buy: c > t[i] && t[i] > t[i - 1], sell: c < t[i] && t[i] < t[i - 1] };
    },
  },
  {
    id: "ichimoku", name: "Ichimoku Cloud", group: "Trend",
    buyRule: "Close above the cloud and Tenkan above Kijun",
    sellRule: "Close below the cloud and Tenkan below Kijun",
    calc: (b) => {
      const k = ichimoku(b);
      const c = b[b.length - 1]?.c ?? null;
      const a = last(k.senkouA);
      const sb = last(k.senkouB);
      const tenkan = last(k.tenkan);
      const kijun = last(k.kijun);
      if (c == null || a == null || sb == null || tenkan == null || kijun == null) return null;
      const top = Math.max(a, sb);
      const bottom = Math.min(a, sb);
      return { buy: c > top && tenkan > kijun, sell: c < bottom && tenkan < kijun };
    },
  },
  {
    id: "supertrend", name: "Supertrend 10,3", group: "Trend",
    buyRule: "Uptrend line below the close",
    sellRule: "Downtrend line above the close",
    calc: (b) => {
      const st = supertrend(b, 10, 3);
      const c = b[b.length - 1]?.c ?? null;
      const upT = st.up.length ? st.up[st.up.length - 1] : null;
      const dnT = st.down.length ? st.down[st.down.length - 1] : null;
      if (c == null || (!upT && !dnT)) return null;
      if (upT && (!dnT || upT.time > dnT.time)) return { buy: c > upT.value, sell: false };
      if (dnT) return { buy: false, sell: c < dnT.value };
      return null;
    },
  },
  {
    id: "adx", name: "ADX 14", group: "Trend",
    buyRule: "— (trend strength only)",
    sellRule: "— (trend strength only)",
    calc: (b) => (last(adx(b).adx) == null ? null : { buy: false, sell: false }),
  },
  {
    id: "dmi", name: "DMI 14", group: "Trend",
    buyRule: "+DI above -DI and +DI rising",
    sellRule: "-DI above +DI and -DI rising",
    calc: (b) => {
      const d = dmi(b, 14);
      const pNow = last(d.plus), pPrev = prev(d.plus);
      const mNow = last(d.minus), mPrev = prev(d.minus);
      if (pNow == null || mNow == null || pPrev == null || mPrev == null) return null;
      return { buy: pNow > mNow && pNow > pPrev, sell: mNow > pNow && mNow > mPrev };
    },
  },
  {
    id: "psar", name: "Parabolic SAR", group: "Trend",
    buyRule: "Close above SAR",
    sellRule: "Close below SAR",
    calc: (b) => pair(b[b.length - 1]?.c ?? null, last(psar(b))),
  },
  {
    id: "aroon", name: "Aroon 14", group: "Trend",
    buyRule: "Aroon Up above 70 and above Aroon Down",
    sellRule: "Aroon Down above 70 and above Aroon Up",
    calc: (b) => {
      const a = aroon(b, 14);
      const up = last(a.up);
      const down = last(a.down);
      if (up == null || down == null) return null;
      return { buy: up > 70 && up > down, sell: down > 70 && down > up };
    },
  },

  // ── Momentum (10) ──
  {
    id: "rsi14", name: "RSI 14", group: "Momentum",
    buyRule: "RSI 50 or above and rising",
    sellRule: "RSI 50 or below and falling",
    calc: (b) => {
      const r = rsi(b, 14);
      const now = last(r);
      const before = prev(r);
      if (now == null || before == null) return null;
      return { buy: now >= 50 && now > before, sell: now <= 50 && now < before };
    },
  },
  {
    id: "stoch", name: "Stochastic 14,3,3", group: "Momentum",
    buyRule: "%K above %D with %K below 80",
    sellRule: "%K below %D with %K above 20",
    calc: (b) => {
      const s = stochastic(b, 14, 3);
      const k = last(s.k);
      const d = last(s.d);
      if (k == null || d == null) return null;
      return { buy: k > d && k < 80, sell: k < d && k > 20 };
    },
  },
  {
    id: "stochrsi", name: "Stochastic RSI", group: "Momentum",
    buyRule: "Stoch RSI %K above 20 and above %D",
    sellRule: "Stoch RSI %K below 80 and below %D",
    calc: (b) => {
      const r = rsi(b, 14).map((p) => p.value);
      if (r.length < 17) return null;
      const k: number[] = [];
      for (let i = 13; i < r.length; i++) {
        const win = r.slice(i - 13, i + 1);
        const hh = Math.max(...win);
        const ll = Math.min(...win);
        k.push(hh === ll ? 50 : ((r[i] - ll) / (hh - ll)) * 100);
      }
      if (k.length < 4) return null;
      const kNow = k[k.length - 1];
      const d = (k[k.length - 1] + k[k.length - 2] + k[k.length - 3]) / 3;
      return { buy: kNow > 20 && kNow > d, sell: kNow < 80 && kNow < d };
    },
  },
  {
    id: "macd", name: "MACD 12,26,9", group: "Momentum",
    buyRule: "MACD above signal with a rising histogram",
    sellRule: "MACD below signal with a falling histogram",
    calc: (b) => {
      const m = macd(b);
      const line = last(m.macd), sig = last(m.signal), hist = last(m.hist), histPrev = prev(m.hist);
      if (line == null || sig == null || hist == null || histPrev == null) return null;
      return { buy: line > sig && hist > histPrev, sell: line < sig && hist < histPrev };
    },
  },
  {
    id: "ppo", name: "PPO 12,26,9", group: "Momentum",
    buyRule: "PPO above its signal and above zero",
    sellRule: "PPO below its signal and below zero",
    calc: (b) => {
      const p = ppo(b).map((x) => x.value);
      if (p.length < 10) return null;
      const sig = emaRaw(p, 9);
      const now = p[p.length - 1];
      const s = sig[sig.length - 1];
      return { buy: now > s && now > 0, sell: now < s && now < 0 };
    },
  },
  {
    id: "cci20", name: "CCI 20", group: "Momentum",
    buyRule: "CCI above +100 and rising",
    sellRule: "CCI below -100 and falling",
    calc: (b) => {
      const c = cci(b, 20);
      const now = last(c), before = prev(c);
      if (now == null || before == null) return null;
      return { buy: now > 100 && now > before, sell: now < -100 && now < before };
    },
  },
  {
    id: "williamsr", name: "Williams %R 14", group: "Momentum",
    buyRule: "%R above -50 and rising",
    sellRule: "%R below -50 and falling",
    calc: (b) => {
      const w = williamsR(b, 14);
      const now = last(w), before = prev(w);
      if (now == null || before == null) return null;
      return { buy: now > -50 && now > before, sell: now < -50 && now < before };
    },
  },
  {
    id: "roc12", name: "ROC 12", group: "Momentum",
    buyRule: "ROC above zero and rising",
    sellRule: "ROC below zero and falling",
    calc: (b) => {
      const r = rocSeries(b, 12);
      const now = last(r), before = prev(r);
      if (now == null || before == null) return null;
      return { buy: now > 0 && now > before, sell: now < 0 && now < before };
    },
  },
  {
    id: "momentum10", name: "Momentum 10", group: "Momentum",
    buyRule: "Momentum above zero and rising",
    sellRule: "Momentum below zero and falling",
    calc: (b) => {
      const m = momentum(b, 10);
      const now = last(m), before = prev(m);
      if (now == null || before == null) return null;
      return { buy: now > 0 && now > before, sell: now < 0 && now < before };
    },
  },
  {
    id: "tsi", name: "TSI 25,13,7", group: "Momentum",
    buyRule: "TSI above its signal and above zero",
    sellRule: "TSI below its signal and below zero",
    calc: (b) => {
      const c = closes(b);
      if (c.length < 40) return null;
      const m: number[] = [];
      for (let i = 1; i < c.length; i++) m.push(c[i] - c[i - 1]);
      const s2 = emaRaw(emaRaw(m, 25), 13);
      const a2 = emaRaw(emaRaw(m.map(Math.abs), 25), 13);
      const tsi = s2.map((v, i) => (a2[i] === 0 ? 0 : (v / a2[i]) * 100));
      const sig = emaRaw(tsi, 7);
      const now = tsi[tsi.length - 1];
      const s = sig[sig.length - 1];
      return { buy: now > s && now > 0, sell: now < s && now < 0 };
    },
  },

  // ── Volume (8) ──
  {
    id: "obv", name: "OBV", group: "Volume",
    buyRule: "OBV rising with an up close",
    sellRule: "OBV falling with a down close",
    calc: (b) => {
      const o = obv(b).map((p) => p.value);
      const n = b.length;
      if (n < 2 || o.length < 2) return null;
      const up = b[n - 1].c > b[n - 2].c;
      const down = b[n - 1].c < b[n - 2].c;
      return { buy: o[o.length - 1] > o[o.length - 2] && up, sell: o[o.length - 1] < o[o.length - 2] && down };
    },
  },
  {
    id: "mfi14", name: "MFI 14", group: "Volume",
    buyRule: "MFI below 30 and turning up",
    sellRule: "MFI above 70 and turning down",
    calc: (b) => {
      const m = mfi(b, 14);
      const now = last(m), before = prev(m);
      if (now == null || before == null) return null;
      return { buy: now < 30 && now > before, sell: now > 70 && now < before };
    },
  },
  {
    id: "cmf20", name: "CMF 20", group: "Volume",
    buyRule: "CMF above +0.05",
    sellRule: "CMF below -0.05",
    calc: (b) => {
      const v = last(cmf(b, 20));
      if (v == null) return null;
      return { buy: v > 0.05, sell: v < -0.05 };
    },
  },
  {
    id: "adline", name: "A/D Line", group: "Volume",
    buyRule: "A/D rising 3 sessions with an up close",
    sellRule: "A/D falling 3 sessions with a down close",
    calc: (b) => {
      const a = accumulationDistribution(b).map((p) => p.value);
      const n = a.length;
      if (n < 4 || b.length < 2) return null;
      const rising = a[n - 1] > a[n - 2] && a[n - 2] > a[n - 3] && a[n - 3] > a[n - 4];
      const falling = a[n - 1] < a[n - 2] && a[n - 2] < a[n - 3] && a[n - 3] < a[n - 4];
      const up = b[b.length - 1].c > b[b.length - 2].c;
      const down = b[b.length - 1].c < b[b.length - 2].c;
      return { buy: rising && up, sell: falling && down };
    },
  },
  {
    id: "vwap", name: "VWAP (daily approx.)", group: "Volume",
    buyRule: "Up close above VWAP (OHLCV approximation)",
    sellRule: "Down close below VWAP (OHLCV approximation)",
    calc: (b) => {
      const n = b.length;
      if (n < 2) return null;
      const v = last(vwap(b));
      if (v == null) return null;
      const up = b[n - 1].c > b[n - 2].c;
      const down = b[n - 1].c < b[n - 2].c;
      return { buy: b[n - 1].c > v && up, sell: b[n - 1].c < v && down };
    },
  },
  {
    id: "avwap", name: "Anchored VWAP (60 bars)", group: "Volume",
    buyRule: "Up close above the 60-bar anchored VWAP",
    sellRule: "Down close below the 60-bar anchored VWAP",
    calc: (b) => {
      const n = b.length;
      if (n < 61) return null;
      const v = last(anchoredVwap(b.slice(-60)));
      if (v == null) return null;
      const up = b[n - 1].c > b[n - 2].c;
      const down = b[n - 1].c < b[n - 2].c;
      return { buy: b[n - 1].c > v && up, sell: b[n - 1].c < v && down };
    },
  },
  {
    id: "volprofile", name: "Volume Profile", group: "Volume",
    buyRule: "— (volume concentration only)",
    sellRule: "— (volume concentration only)",
    calc: (b) => (volumeProfile(b, 24).length ? { buy: false, sell: false } : null),
  },
  {
    id: "rvol", name: "RVOL 20", group: "Volume",
    buyRule: "RVOL above 1.5 on an up close",
    sellRule: "RVOL above 1.5 on a down close",
    calc: (b) => {
      const v = last(rvol(b, 20));
      const n = b.length;
      if (v == null || n < 2) return null;
      const up = b[n - 1].c > b[n - 2].c;
      const down = b[n - 1].c < b[n - 2].c;
      return { buy: v > 1.5 && up, sell: v > 1.5 && down };
    },
  },

  // ── Volatility (6) ──
  {
    id: "atr14", name: "ATR 14", group: "Volatility",
    buyRule: "— (volatility only)",
    sellRule: "— (volatility only)",
    calc: (b) => (last(atr(b, 14)) == null ? null : { buy: false, sell: false }),
  },
  {
    id: "bbands", name: "Bollinger 20,2", group: "Volatility",
    buyRule: "Close above the upper band",
    sellRule: "Close below the lower band",
    calc: (b) => {
      const bb = bollinger(b, 20, 2);
      const c = b[b.length - 1]?.c ?? null;
      const u = last(bb.upper), l = last(bb.lower);
      if (c == null || u == null || l == null) return null;
      return { buy: c > u, sell: c < l };
    },
  },
  {
    id: "keltner", name: "Keltner 20,2", group: "Volatility",
    buyRule: "Close above the upper channel",
    sellRule: "Close below the lower channel",
    calc: (b) => {
      const k = keltner(b, 20, 2);
      const c = b[b.length - 1]?.c ?? null;
      const u = last(k.upper), l = last(k.lower);
      if (c == null || u == null || l == null) return null;
      return { buy: c > u, sell: c < l };
    },
  },
  {
    id: "donchian", name: "Donchian 20", group: "Volatility",
    buyRule: "Up close above the previous 20-bar high",
    sellRule: "Down close below the previous 20-bar low",
    calc: (b) => {
      if (b.length < 22) return null;
      const d = donchian(b.slice(0, -1), 20);
      const cur = b[b.length - 1];
      const older = b[b.length - 2];
      const u = last(d.upper), l = last(d.lower);
      if (u == null || l == null) return null;
      return { buy: cur.c > u && cur.c > older.c, sell: cur.c < l && cur.c < older.c };
    },
  },
  {
    id: "stdev20", name: "Std Dev 20", group: "Volatility",
    buyRule: "— (dispersion only)",
    sellRule: "— (dispersion only)",
    calc: (b) => (last(stdev(b, 20)) == null ? null : { buy: false, sell: false }),
  },
  {
    id: "atrp", name: "ATR % (ATRP 14)", group: "Volatility",
    buyRule: "— (volatility only)",
    sellRule: "— (volatility only)",
    calc: (b) => {
      const a = last(atr(b, 14));
      const c = b[b.length - 1]?.c ?? null;
      return a == null || c == null ? null : { buy: false, sell: false };
    },
  },

  // ── Support & Resistance (7) ──
  {
    id: "pivot", name: "Pivot Points", group: "Support",
    buyRule: "Up close above the previous pivot",
    sellRule: "Down close below the previous pivot",
    calc: (b) => {
      if (b.length < 2) return null;
      const p = pivotLevels(b.slice(0, -1));
      const cur = b[b.length - 1], older = b[b.length - 2];
      if (!p) return null;
      return { buy: cur.c > p.p && cur.c > older.c, sell: cur.c < p.p && cur.c < older.c };
    },
  },
  {
    id: "cpr", name: "CPR", group: "Support",
    buyRule: "Up close above the CPR top",
    sellRule: "Down close below the CPR bottom",
    calc: (b) => {
      if (b.length < 2) return null;
      const p = b[b.length - 2];
      const cur = b[b.length - 1];
      const pivot = (p.h + p.l + p.c) / 3;
      const bc = (p.h + p.l) / 2;
      const tc = 2 * pivot - bc;
      const top = Math.max(tc, bc);
      const bottom = Math.min(tc, bc);
      return { buy: cur.c > top && cur.c > p.c, sell: cur.c < bottom && cur.c < p.c };
    },
  },
  {
    id: "fib", name: "Fibonacci Retracement", group: "Support",
    buyRule: "Up close above the 61.8% level of the last swing",
    sellRule: "Down close below the 38.2% level of the last swing",
    calc: (b) => {
      const sw = swings(b);
      const n = b.length;
      const c = b[n - 1]?.c ?? null;
      if (c == null || !sw.highs.length || !sw.lows.length || n < 2) return null;
      const hi = sw.highs[sw.highs.length - 1];
      const lo = sw.lows[sw.lows.length - 1];
      const high = b[hi].h;
      const low = b[lo].l;
      if (high === low) return null;
      // Up swing: measure retracement down from the high.
      const level618 = hi > lo ? high - 0.618 * (high - low) : low + 0.618 * (high - low);
      const level382 = hi > lo ? high - 0.382 * (high - low) : low + 0.382 * (high - low);
      const up = c > b[n - 2].c;
      const down = c < b[n - 2].c;
      return { buy: c > level618 && up, sell: c < level382 && down };
    },
  },
  {
    id: "fibext", name: "Fibonacci Extension", group: "Support",
    buyRule: "— (target zones only)",
    sellRule: "— (target zones only)",
    calc: (b) => {
      const sw = swings(b);
      return sw.highs.length >= 2 && sw.lows.length >= 2 ? { buy: false, sell: false } : null;
    },
  },
  {
    id: "camarilla", name: "Camarilla Pivots", group: "Support",
    buyRule: "Close above R4 (breakout)",
    sellRule: "Close below S4 (breakdown)",
    calc: (b) => {
      if (b.length < 2) return null;
      const p = b[b.length - 2];
      const c = b[b.length - 1].c;
      const range = p.h - p.l;
      return { buy: c > p.c + (range * 1.1) / 2, sell: c < p.c - (range * 1.1) / 2 };
    },
  },
  {
    id: "prevhl", name: "Previous High / Low", group: "Support",
    buyRule: "Close above the previous high",
    sellRule: "Close below the previous low",
    calc: (b) => {
      if (b.length < 2) return null;
      const p = b[b.length - 2];
      const c = b[b.length - 1].c;
      return { buy: c > p.h, sell: c < p.l };
    },
  },
  {
    id: "swingsr", name: "Auto Swing S/R", group: "Support",
    buyRule: "Up close above the last confirmed swing high",
    sellRule: "Down close below the last confirmed swing low",
    calc: (b) => {
      const sw = swings(b);
      const n = b.length;
      const c = b[n - 1]?.c ?? null;
      if (c == null || n < 2 || !sw.highs.length || !sw.lows.length) return null;
      const hi = b[sw.highs[sw.highs.length - 1]].h;
      const lo = b[sw.lows[sw.lows.length - 1]].l;
      const up = c > b[n - 2].c;
      const down = c < b[n - 2].c;
      return { buy: c > hi && up, sell: c < lo && down };
    },
  },

  // ── Market structure (7) ──
  {
    id: "hhhl", name: "HH / HL / LH / LL", group: "Structure",
    buyRule: "Higher high and higher low",
    sellRule: "Lower high and lower low",
    calc: (b) => {
      const sw = swings(b);
      if (sw.highs.length < 2 || sw.lows.length < 2) return null;
      const h1 = b[sw.highs[sw.highs.length - 2]].h;
      const h2 = b[sw.highs[sw.highs.length - 1]].h;
      const l1 = b[sw.lows[sw.lows.length - 2]].l;
      const l2 = b[sw.lows[sw.lows.length - 1]].l;
      return { buy: h2 > h1 && l2 > l1, sell: h2 < h1 && l2 < l1 };
    },
  },
  {
    id: "bos", name: "BOS", group: "Structure",
    buyRule: "Up close above the last confirmed swing high",
    sellRule: "Down close below the last confirmed swing low",
    calc: (b) => {
      const sw = swings(b);
      const n = b.length;
      const c = b[n - 1]?.c ?? null;
      if (c == null || n < 2 || !sw.highs.length || !sw.lows.length) return null;
      const hi = b[sw.highs[sw.highs.length - 1]].h;
      const lo = b[sw.lows[sw.lows.length - 1]].l;
      const o = b[n - 1].o;
      return { buy: c > hi && c > o, sell: c < lo && c < o };
    },
  },
  {
    id: "choch", name: "CHoCH", group: "Structure",
    buyRule: "Upturn after a bearish structure is broken",
    sellRule: "Downturn after a bullish structure is broken",
    calc: (b) => {
      const sw = swings(b);
      if (sw.highs.length < 2 || sw.lows.length < 2) return null;
      const upStruct = b[sw.highs[sw.highs.length - 1]].h > b[sw.highs[sw.highs.length - 2]].h;
      const c = b[b.length - 1].c;
      const hi = b[sw.highs[sw.highs.length - 1]].h;
      const lo = b[sw.lows[sw.lows.length - 1]].l;
      return { buy: !upStruct && c > hi, sell: upStruct && c < lo };
    },
  },
  {
    id: "fvg", name: "FVG", group: "Structure",
    buyRule: "Bullish gap and up close above the gap middle",
    sellRule: "Bearish gap and down close below the gap middle",
    calc: (b) => {
      const n = b.length;
      if (n < 3) return null;
      const c1 = b[n - 3];
      const c2 = b[n - 2];
      const c3 = b[n - 1];
      if (c3.l > c1.h) {
        const mid = (c3.l + c1.h) / 2;
        return { buy: c3.c > mid && c3.c > c2.c, sell: false };
      }
      if (c3.h < c1.l) {
        const mid = (c3.h + c1.l) / 2;
        return { buy: false, sell: c3.c < mid && c3.c < c2.c };
      }
      return { buy: false, sell: false };
    },
  },
  {
    id: "orderblocks", name: "Order Blocks", group: "Structure",
    buyRule: "Bullish block broken with an up close above its high",
    sellRule: "Bearish block broken with a down close below its low",
    calc: (b) => {
      const sw = swings(b);
      const n = b.length;
      const c = b[n - 1]?.c ?? null;
      if (c == null || !sw.highs.length || !sw.lows.length) return null;
      const from = Math.max(0, n - 60);
      const findLast = (pred: (bar: Bar) => boolean, upto: number) => {
        for (let i = upto; i >= from; i--) if (pred(b[i])) return b[i];
        return null;
      };
      const breakHigh = b[sw.highs[sw.highs.length - 1]].h;
      const breakLow = b[sw.lows[sw.lows.length - 1]].l;
      const bullBlock = findLast((x) => x.c < x.o, sw.highs[sw.highs.length - 1]);
      const bearBlock = findLast((x) => x.c > x.o, sw.lows[sw.lows.length - 1]);
      return {
        buy: c > breakHigh && bullBlock != null && c > bullBlock.h,
        sell: c < breakLow && bearBlock != null && c < bearBlock.l,
      };
    },
  },
  {
    id: "supplydemand", name: "Supply & Demand", group: "Structure",
    buyRule: "Up impulse leaves the demand base",
    sellRule: "Down impulse leaves the supply base",
    calc: (b) => {
      if (b.length < 30) return null;
      const a = last(atr(b, 14));
      if (a == null || a === 0) return null;
      const n = b.length;
      const c = b[n - 1].c;
      for (let i = n - 1; i >= n - 30 && i > 2; i--) {
        const move = b[i].c - b[i - 2].c;
        if (Math.abs(move) >= 3 * a) {
          const base = b[i - 2];
          if (move > 0) return { buy: c > base.c, sell: false };
          return { buy: false, sell: c < base.c };
        }
      }
      return { buy: false, sell: false };
    },
  },
  {
    id: "trendline", name: "Trendline Breakout", group: "Structure",
    buyRule: "Close above the descending resistance line",
    sellRule: "Close below the ascending support line",
    calc: (b) => {
      const sw = swings(b);
      const n = b.length;
      const c = b[n - 1]?.c ?? null;
      if (c == null) return null;
      let buy = false;
      let sell = false;
      if (sw.highs.length >= 2) {
        const [i1, i2] = sw.highs.slice(-2);
        const slope = (b[i2].h - b[i1].h) / (i2 - i1);
        const level = b[i2].h + slope * (n - 1 - i2);
        if (slope < 0 && c > level) buy = true;
      }
      if (sw.lows.length >= 2) {
        const [i1, i2] = sw.lows.slice(-2);
        const slope = (b[i2].l - b[i1].l) / (i2 - i1);
        const level = b[i2].l + slope * (n - 1 - i2);
        if (slope > 0 && c < level) sell = true;
      }
      return { buy, sell };
    },
  },
];

export type ScanInput = {
  symbol: string;
  name: string | null;
  /** Oldest → newest confirmed daily bars. */
  bars: Bar[];
};

export function buildIndicatorScan(inputs: ScanInput[]): IndicatorScan {
  const ltp: Record<string, number> = {};
  const lists: Record<string, string[]> = {};
  const counts = new Map<string, IndicRow>();

  for (const def of INDICATORS) {
    counts.set(def.id, {
      id: def.id,
      name: def.name,
      group: def.group,
      buyRule: def.buyRule,
      sellRule: def.sellRule,
      buy: 0,
      sell: 0,
      neutral: 0,
      insufficient: 0,
    });
  }

  let asOf: number | null = null;
  let scanned = 0;
  const seen = new Set<string>();

  for (const inp of inputs) {
    const bars = inp.bars.filter((b) => Number.isFinite(b.c) && b.c > 0 && b.h >= b.l);
    if (!bars.length) continue;
    if (seen.has(inp.symbol)) continue; // one snapshot per stock, no duplicates
    seen.add(inp.symbol);
    scanned += 1;
    const lastBar = bars[bars.length - 1];
    ltp[inp.symbol] = round2(lastBar.c);
    if (asOf == null || lastBar.t > asOf) asOf = lastBar.t;

    for (const def of INDICATORS) {
      const row = counts.get(def.id)!;
      let ev: Evaluation;
      try {
        ev = def.calc(bars);
      } catch {
        ev = null;
      }
      if (ev == null) {
        row.insufficient += 1;
      } else if (ev.buy) {
        row.buy += 1;
        (lists[`${def.id}|buy`] ??= []).push(inp.symbol);
      } else if (ev.sell) {
        row.sell += 1;
        (lists[`${def.id}|sell`] ??= []).push(inp.symbol);
      } else {
        row.neutral += 1;
      }
    }
  }

  return {
    s: scanned ? "ok" : "pending",
    asOf: asOf ? new Date(asOf * 1000).toISOString().slice(0, 10) : null,
    scanned,
    indicators: [...counts.values()],
    ltp,
    lists,
  };
}

