// SMC / ready-alert pre-signal layer (research + shadow only).
// Pure functions: no DB, no network, no broker. Deterministic and unit-testable.
// READY_ALERT is a pre-signal state. It must never auto-execute an order.
//
// Calibrated model (v2):
//  - Structural alignment (fresh OB + FVG): 40
//  - Liquidity sweep (BSL/SSL, post-sweep only): 30
//  - Volume/momentum deceleration (ATR compression + volume taper): 20
//  - FVG proximity: 10
// Hard cap: a setup is invalid when price overshoots the zone by more than 1.5%.

export type Bar = { date: string; open: number; high: number; low: number; close: number; volume: number };

export type ReadyState = "SCANNING" | "APPROACHING_ZONE" | "READY_ALERT" | "CONFIRMED_SIGNAL" | "INVALIDATED";

export type ZoneKind = "SSL_SWEEP" | "BSL_SWEEP" | "ORDER_BLOCK" | "FVG" | "LIQUIDITY";

export type Zone = {
  kind: ZoneKind;
  low: number;
  high: number;
  createdAt: string;
  invalidation: number;
};

export type FactorScores = {
  structuralAlignment: number; // OB + FVG, 40
  liquiditySweep: number; // 30
  deceleration: number; // 20
  fvgProximity: number; // 10
};

export type ReadyAlertConfig = {
  swingLookback: number;
  atrPeriod: number;
  zoneToleranceAtr: number;
  entryMinPct: number; // 0.005
  entryMaxPct: number; // 0.015 (hard cap)
  momentumDecelBars: number;
  volumeDropPct: number; // 0.15
  gateScore: number; // 75
  drawdownGateScore: number; // 82
  falseAlertWindowBars: number;
};

export const DEFAULT_READY_CONFIG: ReadyAlertConfig = {
  swingLookback: 2,
  atrPeriod: 14,
  zoneToleranceAtr: 0.5,
  entryMinPct: 0.005,
  entryMaxPct: 0.015,
  momentumDecelBars: 3,
  volumeDropPct: 0.15,
  gateScore: 75,
  drawdownGateScore: 82,
  falseAlertWindowBars: 10,
};

export const WEIGHTS = {
  structuralAlignment: 40,
  liquiditySweep: 30,
  deceleration: 20,
  fvgProximity: 10,
} as const;

export const HARD_CAP_PCT = 0.015;

// ---------- indicators ----------

export function atr(bars: Bar[], period: number): number[] {
  const out: number[] = new Array(bars.length).fill(NaN);
  if (bars.length < 2) return out;
  const tr: number[] = [bars[0].high - bars[0].low];
  for (let i = 1; i < bars.length; i++) {
    const h = bars[i].high, l = bars[i].low, pc = bars[i - 1].close;
    tr.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
  }
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    sum += tr[i];
    if (i >= period) sum -= tr[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function avgVolume(bars: Bar[], i: number, n: number): number {
  const start = Math.max(0, i - n + 1);
  let s = 0, c = 0;
  for (let j = start; j <= i; j++) { s += bars[j].volume; c++; }
  return c ? s / c : 0;
}

// ---------- swing detection ----------

export function isSwingLow(bars: Bar[], i: number, n: number): boolean {
  if (i < n || i >= bars.length - n) return false;
  const v = bars[i].low;
  for (let j = i - n; j <= i + n; j++) {
    if (j === i) continue;
    if (bars[j].low <= v) return false;
  }
  return true;
}

export function isSwingHigh(bars: Bar[], i: number, n: number): boolean {
  if (i < n || i >= bars.length - n) return false;
  const v = bars[i].high;
  for (let j = i - n; j <= i + n; j++) {
    if (j === i) continue;
    if (bars[j].high >= v) return false;
  }
  return true;
}

export function swingLows(bars: Bar[], n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < bars.length; i++) if (isSwingLow(bars, i, n)) out.push(i);
  return out;
}

export function swingHighs(bars: Bar[], n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < bars.length; i++) if (isSwingHigh(bars, i, n)) out.push(i);
  return out;
}

// ---------- FVG ----------

export type Fvg = { type: "bull" | "bear"; low: number; high: number; index: number };

export function detectFvg(bars: Bar[]): Fvg[] {
  const out: Fvg[] = [];
  for (let i = 2; i < bars.length; i++) {
    const a = bars[i - 2], c = bars[i];
    if (a.high < c.low) out.push({ type: "bull", low: a.high, high: c.low, index: i });
    if (a.low > c.high) out.push({ type: "bear", low: c.high, high: a.low, index: i });
  }
  return out;
}

// A fresh, unmitigated FVG: no later bar traded back through it.
export function isFreshFvg(bars: Bar[], f: Fvg, i: number): boolean {
  for (let j = f.index + 1; j <= i; j++) {
    if (f.type === "bull" && bars[j].low <= f.low) return false;
    if (f.type === "bear" && bars[j].high >= f.high) return false;
  }
  return true;
}

// ---------- liquidity sweep ----------

export function liquiditySweep(bars: Bar[], i: number, swingIdx: number, side: "low" | "high"): boolean {
  if (i <= swingIdx) return false;
  const sw = side === "low" ? bars[swingIdx].low : bars[swingIdx].high;
  const b = bars[i];
  if (side === "low") return b.low < sw && b.close > sw;
  return b.high > sw && b.close < sw;
}

// ---------- deceleration gates ----------

export function atrCompression(atrArr: number[], i: number): boolean {
  if (i < 2 || !isFinite(atrArr[i]) || !isFinite(atrArr[i - 1])) return false;
  return atrArr[i] < atrArr[i - 1];
}

export function volumeTaper(bars: Bar[], i: number, dropPct: number): boolean {
  if (i < 3) return false;
  const prev3 = (bars[i - 1].volume + bars[i - 2].volume + bars[i - 3].volume) / 3;
  if (prev3 <= 0) return false;
  return bars[i].volume <= prev3 * (1 - dropPct);
}

// Mandatory pre-entry gate: at least one ATR-compression bar AND >15% volume taper.
export function decelerationGate(bars: Bar[], atrArr: number[], i: number, cfg: ReadyAlertConfig): boolean {
  return atrCompression(atrArr, i) && volumeTaper(bars, i, cfg.volumeDropPct);
}

export function momentumDecelerating(bars: Bar[], i: number, n: number): boolean {
  if (i < n) return false;
  const bodies: number[] = [];
  for (let j = i - n + 1; j <= i; j++) bodies.push(Math.abs(bars[j].close - bars[j].open));
  for (let k = 1; k < bodies.length; k++) if (bodies[k] > bodies[k - 1] * 1.05) return false;
  return true;
}

// ---------- zone building ----------

export function buildZones(bars: Bar[], cfg: ReadyAlertConfig): Zone[] {
  const zones: Zone[] = [];
  const at = atr(bars, cfg.atrPeriod);
  const lows = swingLows(bars, cfg.swingLookback);
  const highs = swingHighs(bars, cfg.swingLookback);
  const fvgs = detectFvg(bars);
  for (const idx of lows) {
    const a = at[idx] || (bars[idx].high - bars[idx].low);
    const tol = a * cfg.zoneToleranceAtr;
    zones.push({ kind: "SSL_SWEEP", low: bars[idx].low - tol, high: bars[idx].low + tol, createdAt: bars[idx].date, invalidation: bars[idx].low - a });
  }
  for (const idx of highs) {
    const a = at[idx] || (bars[idx].high - bars[idx].low);
    const tol = a * cfg.zoneToleranceAtr;

    zones.push({ kind: "BSL_SWEEP", low: bars[idx].high - tol, high: bars[idx].high + tol, createdAt: bars[idx].date, invalidation: bars[idx].high + a });
  }
  for (const f of fvgs) {
    const width = Math.abs(f.high - f.low);
    zones.push({
      kind: "FVG", low: f.low, high: f.high, createdAt: bars[f.index].date,
      invalidation: f.type === "bull" ? f.low - width : f.high + width,
    });
  }
  return zones;
}

export function distanceToZone(price: number, zone: Zone): number {
  if (price >= zone.low && price <= zone.high) return 0;
  const d = price < zone.low ? zone.low - price : price - zone.high;
  return d / Math.max(price, 1e-9);
}

export function nearestZone(price: number, zones: Zone[]): { zone: Zone; dist: number } | null {
  if (!zones.length) return null;
  let best: { zone: Zone; dist: number } | null = null;
  for (const z of zones) {
    const d = distanceToZone(price, z);
    if (!best || d < best.dist) best = { zone: z, dist: d };
  }
  return best;
}

// Hard cap: price moved past the far edge of the zone by more than 1.5%.
export function overshootPct(price: number, zone: Zone): number {
  if (zone.kind.startsWith("SSL") && price < zone.low) return (zone.low - price) / price;
  if (zone.kind.startsWith("BSL") && price > zone.high) return (price - zone.high) / price;
  if (zone.kind === "FVG") {
    if (price < zone.low) return (zone.low - price) / price;
    if (price > zone.high) return (price - zone.high) / price;
  }
  return 0;
}

// ---------- state machine ----------

export function classifyState(
  price: number, zone: Zone | null, dist: number, bars: Bar[], i: number,
  cfg: ReadyAlertConfig, score = 0, atrArr?: number[], drawdownBreaker = false,
): ReadyState {
  if (!zone) return "SCANNING";
  if (overshootPct(price, zone) > HARD_CAP_PCT) return "INVALIDATED";
  if (zone.kind.startsWith("SSL") && price < zone.invalidation) return "INVALIDATED";
  if (zone.kind.startsWith("BSL") && price > zone.invalidation) return "INVALIDATED";
  // Entry only inside the 0.5%..1.5% band of the zone boundary.
  if (dist >= cfg.entryMinPct && dist <= cfg.entryMaxPct) {
    const decelOk = atrArr ? decelerationGate(bars, atrArr, i, cfg) : false;
    if (decelOk && momentumDecelerating(bars, i, cfg.momentumDecelBars) && score >= gateThreshold(cfg, drawdownBreaker)) {
      return "READY_ALERT";
    }
    return "APPROACHING_ZONE";
  }
  if (dist < cfg.entryMinPct) return "APPROACHING_ZONE";
  return "SCANNING";
}

// ---------- scoring ----------

export function computeScore(f: FactorScores): number {
  return Math.round(
    f.structuralAlignment * WEIGHTS.structuralAlignment +
    f.liquiditySweep * WEIGHTS.liquiditySweep +
    f.deceleration * WEIGHTS.deceleration +
    f.fvgProximity * WEIGHTS.fvgProximity
  );
}

export function gateThreshold(cfg: ReadyAlertConfig, drawdownBreaker: boolean): number {
  return drawdownBreaker ? cfg.drawdownGateScore : cfg.gateScore;
}

// ---------- factor helpers (0..1) ----------

export function volumeSurgeScore(bars: Bar[], i: number): number {
  const avg = avgVolume(bars, Math.max(0, i - 20), 20);
  if (avg <= 0) return 0;
  const ratio = bars[i].volume / avg;
  return Math.max(0, Math.min(1, ratio - 1));
}

export function priceActionScore(bars: Bar[], i: number): number {
  const b = bars[i];
  const body = Math.abs(b.close - b.open);
  const lowerWick = Math.min(b.open, b.close) - b.low;
  const upperWick = b.high - Math.max(b.open, b.close);
  const maxWick = Math.max(lowerWick, upperWick);
  if (body <= 0) return maxWick > 0 ? 1 : 0;
  return Math.max(0, Math.min(1, maxWick / body - 1));
}

export function smcOrderBlockScore(bars: Bar[], i: number): number {
  if (i < 5) return 0;
  let avgBody = 0;
  for (let j = i - 5; j < i; j++) avgBody += Math.abs(bars[j].close - bars[j].open);
  avgBody /= 5;
  const last = Math.abs(bars[i].close - bars[i].open);
  if (avgBody <= 0) return 0;
  return Math.max(0, Math.min(1, last / avgBody - 1));
}

export function structuralAlignmentScore(bars: Bar[], i: number, fvgs: Fvg[]): number {
  // OB body strength OR a fresh, unmitigated FVG. Take the stronger signal.
  const ob = smcOrderBlockScore(bars, i);
  let freshFvg = 0;
  for (const f of fvgs) {
    if (f.index >= i - 10 && f.index <= i && isFreshFvg(bars, f, i)) {
      const price = bars[i].close;
      if (price >= f.low && price <= f.high) freshFvg = Math.max(freshFvg, 1);
    }
  }
  return Math.max(ob, freshFvg);
}

export function fvgProximityScore(bars: Bar[], i: number, fvgs: Fvg[]): number {
  const price = bars[i].close;
  let best = 0;
  for (const f of fvgs) {
    if (f.index > i || f.index < i - 10) continue;
    const dist = distanceToZone(price, { kind: "FVG", low: f.low, high: f.high, createdAt: "", invalidation: 0 });
    if (dist <= HARD_CAP_PCT) best = Math.max(best, 1 - dist / HARD_CAP_PCT);
  }
  return best;
}

export function liquiditySweepScore(bars: Bar[], i: number, swingIdxs: number[], side: "low" | "high"): number {
  for (const si of swingIdxs) if (liquiditySweep(bars, i, si, side)) return 1;
  return 0;
}

// ---------- ready alert scan ----------

export type ReadyAlertEvent = {
  index: number;
  date: string;
  state: ReadyState;
  price: number;
  zone: Zone | null;
  distancePct: number;
  score: number;
  factors: FactorScores;
  invalidated: boolean;
};

export function scanReadyAlerts(bars: Bar[], cfg: ReadyAlertConfig = DEFAULT_READY_CONFIG): ReadyAlertEvent[] {
  const zones = buildZones(bars, cfg);
  const fvgs = detectFvg(bars);
  const at = atr(bars, cfg.atrPeriod);
  const lows = swingLows(bars, cfg.swingLookback);
  const highs = swingHighs(bars, cfg.swingLookback);
  const out: ReadyAlertEvent[] = [];
  for (let i = cfg.swingLookback + 1; i < bars.length; i++) {
    const price = bars[i].close;
    const nz = nearestZone(price, zones.filter((z) => z.createdAt <= bars[i].date));
    const zone = nz?.zone ?? null;
    const dist = nz?.dist ?? 1;
    const factors: FactorScores = {
      structuralAlignment: structuralAlignmentScore(bars, i, fvgs),
      liquiditySweep: Math.max(liquiditySweepScore(bars, i, lows, "low"), liquiditySweepScore(bars, i, highs, "high")),
      deceleration: decelerationGate(bars, at, i, cfg) ? 1 : 0,
      fvgProximity: fvgProximityScore(bars, i, fvgs),
    };
    const score = computeScore(factors);
    const state = classifyState(price, zone, dist, bars, i, cfg, score, at, false);
    const invalidated = state === "INVALIDATED";
    if (state === "READY_ALERT" || state === "APPROACHING_ZONE" || state === "INVALIDATED") {
      out.push({ index: i, date: bars[i].date, state, price, zone, distancePct: dist * 100, score, factors, invalidated });
    }
  }
  return out;
}

// ---------- lead time / false alert ----------

export type LeadTimeStats = {
  readyAlerts: number;
  confirmedWithinWindow: number;
  falseAlerts: number;
  falseAlertRate: number;
  avgLeadBars: number | null;
};

export function leadTimeStats(alerts: ReadyAlertEvent[], confirmedIndices: number[], cfg: ReadyAlertConfig): LeadTimeStats {
  let confirmed = 0, leadSum = 0, leadCount = 0;
  for (const a of alerts) {
    if (a.state !== "READY_ALERT") continue;
    let found = -1;
    for (const ci of confirmedIndices) {
      if (ci > a.index && ci - a.index <= cfg.falseAlertWindowBars) { found = ci; break; }
    }
    if (found >= 0) { confirmed++; leadSum += found - a.index; leadCount++; }
  }
  const readyCount = alerts.filter((a) => a.state === "READY_ALERT").length;
  const falseAlerts = readyCount - confirmed;
  return {
    readyAlerts: readyCount, confirmedWithinWindow: confirmed, falseAlerts,
    falseAlertRate: readyCount ? falseAlerts / readyCount : 0,
    avgLeadBars: leadCount ? leadSum / leadCount : null,
  };
}
