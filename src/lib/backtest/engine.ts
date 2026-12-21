import { execute } from "@/lib/db";
import { computeMaxDrawdown } from "./drawdown";
import { walkExit } from "./exit";
import { getCandlesFromDb } from "@/lib/db";
import { scanMercury } from "@/lib/mercury/scanner";
import { analyzeVenus } from "@/lib/venus/smc";
import { classifyRegime } from "@/lib/regime";
import { buildTradePlan } from "@/lib/risk/trade";
import { calcFees } from "@/lib/paper-trading/matcher";

export type SignalSource = "mercury_only" | "venus_only" | "combined";
export type FillTiming = "next_open" | "signal_close";

export type BacktestFilters = {
  /** A: higher-timeframe trend gate. Daily series only in this build (MTF_UNAVAILABLE for 4H/1H/15m/5m). */
  trendAlign?: boolean;
  /** B: reject SIDEWAYS / BEARISH / HIGH_VOLATILITY and require ADX >= minAdx. */
  regimeFilter?: boolean;
  minAdx?: number;
  /** C: 20-day average turnover floor (close * volume). */
  liquidityGate?: boolean;
  minAvgTurnover?: number;
  /** D: ATR-aware stop: entry - atrMult * ATR, never tighter than the 5-bar structure low. */
  atrStop?: boolean;
  atrMult?: number;
  /** E: require Mercury and Venus to agree (adds confirmation to single-engine cohorts). */
  consensus?: boolean;
  /** F: entry-bar volume >= volumeMult * 20-day average volume. */
  volumeConfirm?: boolean;
  volumeMult?: number;
};

export type BacktestOptions = {
  /** next_open is the anti-lookahead default: a signal at bar t close fills at bar t+1 open. */
  fillTiming?: FillTiming;
  filters?: BacktestFilters;
  slippagePct?: number;
  /** Capital gains tax on a positive exit, as a fraction of realized gain. */
  cgtRate?: number;
  initialCapital?: number;
  riskPct?: number;
  /** Reject positions whose notional is too small for the fixed NPR 50 brokerage floor. */
  minNotional?: number;
  /** H: halve risk when equity drawdown from the running peak is >= thresholdPct. */
  drawdownThrottle?: boolean;
  throttleDdPct?: number;
  /** Exit policy applied by walkExit (baseline keeps current trailing behaviour). */
  exitPolicy?: "baseline" | "breakeven_0.5R" | "breakeven_1.0R" | "partial_tp";
  /** Bars before an EXPIRED (time stop) exit. Default 20. */
  timeStopBars?: number;
  /** Generic break-even trigger in R units (overrides exitPolicy trigger when set). */
  beTriggerR?: number;
  /** Trail the stop after break-even (default: true for baseline/partial, false for static BE). */
  beTrail?: boolean;
  /** Fee buffer added to the break-even level, as a fraction of entry price. */
  beFeeBufferPct?: number;
  /** Max concurrent open positions per sector (0/undefined = uncapped). */
  sectorCap?: number;
  /** Symbol -> sector map used by the sector cap. */
  sectorBySymbol?: Record<string, string>;
};

export type BacktestTrade = {
  symbol: string;
  signalTime: string;
  entryPrice: number;
  stopLoss: number;
  target1: number;
  target2: number;
  target3: number;
  exitPrice: number;
  exitReason: string;
  quantity: number;
  grossPnl: number;
  fees: number;
  slippage: number;
  cgt: number;
  netPnl: number;
  durationBars: number;
  ambiguous: boolean;
  exitDate?: string;
  rMultiple?: number;
  maeR?: number;
  mfeR?: number;
  regime?: string;
  atr?: number;
  avgTurnover20?: number;
  engineSource?: string;
};

export type BacktestResult = {
  runId: string;
  symbols: string[];
  from: string;
  to: string;
  trades: BacktestTrade[];
  metrics: ReturnType<typeof computeMetrics>;
  meta?: {
    fillTiming: FillTiming;
    slippagePct: number;
    cgtRate: number;
    initialCapital: number;
    options: BacktestOptions;
    dataProvenance: string;
  };
};

export type DailyEquityPoint = { date: string; equity: number; realizedPnl: number; unrealizedPnl: number };

// NEPSE stock circuit is 15% (effective 2026-04-20). Do not hard-code the old 10% limit.
const CIRCUIT_LIMIT_PCT = 0.15;

function slip(price: number, pct: number) { return price * pct; }

function sma(values: number[], n: number): number {
  const slice = values.slice(-n);
  if (!slice.length) return 0;
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

/** ADX over a completed candle window (Wilder, 14). No future candles are read. */
export function adx14(candles: any[]): number {
  const n = 14;
  if (candles.length < n + 2) return 0;
  let trSum = 0, plusSum = 0, minusSum = 0;
  const dxs: number[] = [];
  let smoothTr = 0, smoothPlus = 0, smoothMinus = 0;
  for (let i = 1; i < candles.length; i++) {
    const cur = candles[i], prev = candles[i - 1];
    const up = cur.high - prev.high;
    const down = prev.low - cur.low;
    const plusDm = up > down && up > 0 ? up : 0;
    const minusDm = down > up && down > 0 ? down : 0;
    const tr = Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close));
    if (i <= n) {
      trSum += tr; plusSum += plusDm; minusSum += minusDm;
      if (i === n) { smoothTr = trSum; smoothPlus = plusSum; smoothMinus = minusSum; }
    } else {
      smoothTr = smoothTr - smoothTr / n + tr;
      smoothPlus = smoothPlus - smoothPlus / n + plusDm;
      smoothMinus = smoothMinus - smoothMinus / n + minusDm;
      const plusDi = smoothTr ? (100 * smoothPlus) / smoothTr : 0;
      const minusDi = smoothTr ? (100 * smoothMinus) / smoothTr : 0;
      const di = plusDi + minusDi;
      dxs.push(di ? (100 * Math.abs(plusDi - minusDi)) / di : 0);
    }
  }
  if (!dxs.length) return 0;
  const k = Math.min(n, dxs.length);
  return Number((sma(dxs, k)).toFixed(2));
}

export async function runBacktest(
  symbols: string[],
  fromDate?: string,
  toDate?: string,
  signalSource: SignalSource = "combined",
  direction: "LONG" | "SHORT" = "LONG",
  opts: BacktestOptions = {}
): Promise<BacktestResult> {
  if (direction === "SHORT") { throw new Error("SHORT execution disabled (SHORT_EXECUTION_ENABLED=false)"); }
  const fillTiming: FillTiming = opts.fillTiming ?? "next_open";
  const slippagePct = opts.slippagePct ?? 0.001;
  const cgtRate = opts.cgtRate ?? 0.075;
  const initialCapital = opts.initialCapital ?? 100000;
  const RISK_PCT = opts.riskPct ?? 1;
  const filters = opts.filters ?? {};
  const throttleDdPct = opts.throttleDdPct ?? 15;

  const runId = `BT-${Date.now()}`;
  const trades: BacktestTrade[] = [];
  const candidates: any[] = [];
  const candlesBySymbol = new Map<string, any[]>();
  const allSymbols = symbols.length ? symbols : [];
  if (!allSymbols.length) {
    const r = await execute("SELECT DISTINCT symbol FROM stock_daily_ohlcv LIMIT 50");
    for (const row of r.rows) allSymbols.push(String(row.symbol));
  }

  for (const symbol of allSymbols) {
    let candles = await getCandlesFromDb(symbol, 500).catch(() => []);
    candlesBySymbol.set(symbol, candles);
    if (fromDate) candles = candles.filter((c) => c.tradeDate >= fromDate);
    if (toDate) candles = candles.filter((c) => c.tradeDate <= toDate);
    if (candles.length < 25) continue;

    const LOOKBACK = 20;
    let i = LOOKBACK;
    while (i < candles.length - 2) {
      const window = candles.slice(0, i + 1); // completed bars only, up to and including bar i
      const mercury = scanMercury(symbol, window, "1D");
      const venus = analyzeVenus(symbol, window, "1D");
      const regime = classifyRegime(symbol, window);
      const hasBreakout = mercury.some((e) => e.status === "DETECTED" && (e.type === "RESISTANCE_BREAKOUT" || e.type === "CONSOLIDATION_BREAKOUT"));
      const hasVolume = mercury.some((e) => e.status === "DETECTED" && (e.type === "HIGH_VOLUME_SPIKE" || e.type === "UNUSUAL_VOLUME_EXPANSION"));
      const venusConfirm = venus.some((f) => f.status === "DETECTED" && (f.name === "BOS" || f.name === "CHoCH" || f.name === "MSS") && f.detail?.startsWith("bullish"));
      const regimeOk = regime.regime === "BULLISH_TREND" || regime.regime === "BREAKOUT_TRANSITION";
      let isBuy = false;
      if (signalSource === "mercury_only") isBuy = hasBreakout && hasVolume && regimeOk;
      else if (signalSource === "venus_only") isBuy = venusConfirm && regimeOk;
      else isBuy = hasBreakout && hasVolume && venusConfirm && regimeOk;

      if (!isBuy) { i++; continue; }

      const closes = window.map((c: any) => c.close);
      const avgTurnover20 = sma(window.map((c: any) => c.close * c.volume), 20);
      const avgVol20 = sma(window.map((c: any) => c.volume), 20);
      const adx = adx14(window);
      const sma50 = closes.length >= 50 ? sma(closes, 50) : sma(closes, Math.min(20, closes.length));
      const sma50Prev = closes.length >= 55 ? sma(closes.slice(0, -5), 50) : sma50;
      const trendUp = closes[closes.length - 1] > sma50 && sma50 >= sma50Prev;

      // ── Filters (each single switch is independent) ──────────────────────
      if (filters.trendAlign && !trendUp) { i++; continue; }
      if (filters.regimeFilter) {
        const allowed = regime.regime === "BULLISH_TREND" || regime.regime === "BREAKOUT_TRANSITION";
        if (!allowed || adx < (filters.minAdx ?? 20)) { i++; continue; }
      }
      if (filters.liquidityGate && avgTurnover20 < (filters.minAvgTurnover ?? 1000000)) { i++; continue; }
      if (filters.volumeConfirm && window[window.length - 1].volume < (filters.volumeMult ?? 1.5) * avgVol20) { i++; continue; }
      if (filters.consensus) {
        const needMercury = signalSource !== "mercury_only";
        const needVenus = signalSource !== "venus_only";
        if (needMercury && !(hasBreakout && hasVolume)) { i++; continue; }
        if (needVenus && !venusConfirm) { i++; continue; }
      }

      // ── Anti-lookahead fill: signal on bar i close, fill on bar i+1 open ──
      const signalBar = candles[i];
      const fillBarIdx = fillTiming === "next_open" ? i + 1 : i;
      const fillBar = candles[fillBarIdx];
      if (fillTiming === "next_open") {
        const prevClose = signalBar.close;
        const gapPct = prevClose ? Math.abs(fillBar.open - prevClose) / prevClose : 0;
        if (gapPct > CIRCUIT_LIMIT_PCT) { i++; continue; } // NEPSE 15% circuit limit
      }
      const entryRaw = fillTiming === "next_open" ? fillBar.open : fillBar.close;
      if (!(entryRaw > 0)) { i++; continue; }
      const entryPrice = entryRaw + slip(entryRaw, slippagePct);
      const recentLows = window.slice(-5).map((c: any) => c.low);
      const structureLow = Math.min(...recentLows);
      let sl = structureLow;
      if (filters.atrStop) {
        const atr = regime.atr || (entryPrice - structureLow);
        sl = entryPrice - (filters.atrMult ?? 1.5) * atr;
        // never looser than the structural invalidation
        sl = Math.max(sl, structureLow);
      }
      if (!(sl > 0 && sl < entryPrice)) { i++; continue; }
      const plan = buildTradePlan({ entryPrice, stopLoss: sl, atr: regime.atr });
      const riskPerShare = entryPrice - sl;

      const w = walkExit(candles, fillBarIdx, plan, sl, riskPerShare, entryPrice, opts.exitPolicy ?? "baseline", opts.timeStopBars ?? 20, opts.beTriggerR, opts.beTrail, opts.beFeeBufferPct ?? 0);
      const exitPriceRaw = w.exitPrice;
      const exitAdj = exitPriceRaw - slip(exitPriceRaw, slippagePct);
      const durationBars = w.exitIdx - fillBarIdx;
      if (durationBars < 1) { i++; continue; }

      candidates.push({
        symbol,
        entryDate: fillBar.tradeDate,
        signalDate: signalBar.tradeDate,
        exitDate: candles[w.exitIdx].tradeDate,
        entryPrice: Number(entryPrice.toFixed(4)),
        stopLoss: Number(sl.toFixed(4)),
        target1: plan.target1,
        target2: plan.target2,
        target3: plan.target3,
        exitPriceRaw: Number(exitPriceRaw.toFixed(4)),
        exitPriceAdj: Number(exitAdj.toFixed(4)),
        exitReason: w.exitReason,
        durationBars,
        ambiguous: w.ambiguous,
        riskPerShare: Number(riskPerShare.toFixed(4)),
        maeR: w.maeR,
        mfeR: w.mfeR,
        regime: regime.regime,
        atr: regime.atr,
        avgTurnover20: Number(avgTurnover20.toFixed(2)),
        engineSource: signalSource,
      });

      // skip ahead to avoid overlapping trades
      i = w.exitIdx + 1;
    }
  }

  // ── Capital accounting (cash + equity), risk from current equity ─────────
  const closeBySymbolDate = new Map<string, Map<string, number>>();
  for (const [sym, cs] of candlesBySymbol) {
    const m = new Map<string, number>();
    for (const c of cs) m.set(c.tradeDate, c.close);
    closeBySymbolDate.set(sym, m);
  }
  const allDates = [...new Set(Array.from(candlesBySymbol.values()).flatMap((cs: any[]) => cs.map((c: any) => c.tradeDate)))].sort();

  const sorted = [...candidates].sort((a, b) => a.entryDate < b.entryDate ? -1 : a.entryDate > b.entryDate ? 1 : a.symbol < b.symbol ? -1 : 1);

  let cash = initialCapital;
  const openPositions: any[] = [];
  const allPositions: any[] = [];
  let ruin = false;
  const rejected: any[] = [];
  let peakEquity = initialCapital;

  function currentEquity(date: string): number {
    let openVal = 0;
    for (const p of openPositions) {
      const close = closeBySymbolDate.get(p.symbol)?.get(date);
      if (close != null) openVal += close * p.qty;
    }
    return cash + openVal;
  }

  for (const cand of sorted) {
    const stillOpen: any[] = [];
    for (const p of openPositions) {
      if (p.exitDate < cand.entryDate) cash += p.exitPriceAdj * p.qty - p.exitFees - p.cgt - p.exitSlippage;
      else stillOpen.push(p);
    }
    openPositions.length = 0;
    openPositions.push(...stillOpen);

    if (ruin) { rejected.push({ ...cand, reason: "RUIN" }); continue; }

    const eq = currentEquity(cand.entryDate);
    if (eq <= 0) { ruin = true; rejected.push({ ...cand, reason: "RUIN" }); continue; }
    if (eq > peakEquity) peakEquity = eq;
    const ddPct = peakEquity > 0 ? ((peakEquity - eq) / peakEquity) * 100 : 0;
    const effectiveRisk = opts.drawdownThrottle && ddPct >= throttleDdPct ? RISK_PCT / 2 : RISK_PCT;

    const riskPerShare = cand.riskPerShare;
    const maxRisk = (eq * effectiveRisk) / 100;
    const qtyRisk = riskPerShare > 0 ? Math.floor(maxRisk / riskPerShare) : 0;
    const entryPrice = cand.entryPrice;
    const entryFees = calcFees("BUY", entryPrice * Math.max(1, qtyRisk)).total;
    const feeRate = (entryFees + 50) / Math.max(1, entryPrice * Math.max(1, qtyRisk));
    const qtyCash = Math.floor(cash / (entryPrice * (1 + feeRate)));
    const qty = Math.min(qtyRisk, qtyCash);
    const entryCost = entryPrice * qty;
    const minNotional = opts.minNotional ?? 5000;

    const candSector = opts.sectorBySymbol?.[cand.symbol] ?? "UNKNOWN";
    if (opts.sectorCap && opts.sectorCap > 0) {
      const openSame = openPositions.filter((p: any) => (p.sector ?? "UNKNOWN") === candSector).length;
      if (openSame >= opts.sectorCap) {
        rejected.push({ ...cand, reason: "SECTOR_CAP" });
        continue;
      }
    }
    if (qty < 1 || cash < entryCost) {
      rejected.push({ ...cand, reason: "INSUFFICIENT_CASH" });
      continue;
    }
    if (entryCost < minNotional) {
      rejected.push({ ...cand, reason: "BELOW_MIN_NOTIONAL" });
      continue;
    }

    const buyFees = calcFees("BUY", entryPrice * qty).total;
    const sellFees = calcFees("SELL", cand.exitPriceAdj * qty).total;
    cash -= entryCost + buyFees;

    const entrySlippage = (cand.entryPrice - (cand.entryPrice / (1 + slippagePct))) * qty;
    const exitSlippage = (cand.exitPriceRaw - cand.exitPriceAdj) * qty;
    const slippageTotal = entrySlippage + exitSlippage;
    const grossPnl = (cand.exitPriceAdj - entryPrice) * qty;
    const fees = buyFees + sellFees;
    const gainBeforeTax = grossPnl - fees;
    const cgt = gainBeforeTax > 0 ? gainBeforeTax * cgtRate : 0;
    const netPnl = gainBeforeTax - cgt - slippageTotal;

    const trade: BacktestTrade = {
      symbol: cand.symbol,
      signalTime: cand.entryDate,
      entryPrice: cand.entryPrice,
      stopLoss: cand.stopLoss,
      target1: cand.target1,
      target2: cand.target2,
      target3: cand.target3,
      exitPrice: cand.exitPriceAdj,
      exitReason: cand.exitReason,
      quantity: qty,
      grossPnl: Number(grossPnl.toFixed(2)),
      fees: Number(fees.toFixed(2)),
      slippage: Number(slippageTotal.toFixed(2)),
      cgt: Number(cgt.toFixed(2)),
      netPnl: Number(netPnl.toFixed(2)),
      rMultiple: Number((netPnl / Math.max(0.0001, riskPerShare * qty)).toFixed(4)),
      durationBars: cand.durationBars,
      exitDate: cand.exitDate,
      ambiguous: cand.ambiguous,
      maeR: cand.maeR,
      mfeR: cand.mfeR,
      regime: cand.regime,
      atr: cand.atr,
      avgTurnover20: cand.avgTurnover20,
      engineSource: cand.engineSource,
    };
    trades.push(trade);
    openPositions.push({
      symbol: cand.symbol, sector: candSector, entryDate: cand.entryDate, exitDate: cand.exitDate, qty,
      entryPrice: cand.entryPrice, exitPriceAdj: cand.exitPriceAdj, pnl: netPnl,
      exitFees: sellFees, cgt, exitSlippage,
    });
    allPositions.push({ symbol: cand.symbol, entryDate: cand.entryDate, exitDate: cand.exitDate, qty, entryPrice: cand.entryPrice, exitPriceAdj: cand.exitPriceAdj, pnl: netPnl });
  }

  // ── Daily mark-to-market equity curve ────────────────────────────────────
  const dailyEquity: DailyEquityPoint[] = [];
  const open2: any[] = [];
  let realized2 = 0;
  for (const date of allDates) {
    const still: any[] = [];
    let unrealized = 0;
    for (const p of open2) {
      if (p.exitDate === date) realized2 += p.pnl;
      else {
        still.push(p);
        const close = closeBySymbolDate.get(p.symbol)?.get(date);
        if (close != null) unrealized += (close - p.entryPrice) * p.qty;
      }
    }
    open2.length = 0;
    open2.push(...still);
    for (const t of trades) {
      if (t.signalTime === date) {
        const pos = allPositions.find((p: any) => p.symbol === t.symbol && p.entryDate === t.signalTime && !p._addedDaily);
        if (pos) { pos._addedDaily = true; open2.push(pos); }
      }
    }
    let openVal = 0;
    for (const p of open2) {
      const close = closeBySymbolDate.get(p.symbol)?.get(date);
      if (close != null) openVal += close * p.qty;
    }
    const equity = initialCapital + realized2 + unrealized;
    dailyEquity.push({ date, equity, realizedPnl: realized2, unrealizedPnl: unrealized });
  }

  (global as any).__rejected = rejected;

  const metrics = computeMetrics(trades, dailyEquity, initialCapital);
  (metrics as any).rejectedForCash = rejected.filter(r => r.reason === "INSUFFICIENT_CASH").length;
  (metrics as any).rejectedForRuin = rejected.filter(r => r.reason === "RUIN").length;
  (metrics as any).rejectedForMinNotional = rejected.filter(r => r.reason === "BELOW_MIN_NOTIONAL").length;
  return {
    runId, symbols: allSymbols, from: fromDate ?? "", to: toDate ?? "", trades, metrics,
    meta: { fillTiming, slippagePct, cgtRate, initialCapital, options: opts, dataProvenance: "CACHED_NOT_LIVE" },
  };
}

export function computeMetrics(trades: BacktestTrade[], dailyEquity?: DailyEquityPoint[], initialCapital = 100000) {
  const closed = trades.filter((t) => t.exitReason !== "OPEN");
  const wins = closed.filter((t) => t.netPnl > 0);
  const losses = closed.filter((t) => t.netPnl < 0);
  const breakeven = closed.filter((t) => t.netPnl === 0);
  const totalTrades = closed.length;
  const winRate = totalTrades ? wins.length / totalTrades : 0;
  const lossRate = totalTrades ? losses.length / totalTrades : 0;
  const grossProfit = wins.reduce((s, t) => s + t.netPnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.netPnl, 0));
  const netPnl = closed.reduce((s, t) => s + t.netPnl, 0);
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : (grossProfit > 0 ? Infinity : 0);
  const avgWin = wins.length ? grossProfit / wins.length : 0;
  const avgLoss = losses.length ? grossLoss / losses.length : 0;
  const expectancy = (winRate * avgWin) - (lossRate * avgLoss);
  const avgRR = closed.length ? closed.reduce((s, t) => s + (Math.abs(t.target1 - t.entryPrice) / Math.max(0.0001, Math.abs(t.entryPrice - t.stopLoss))), 0) / closed.length : 0;
  let maxDrawdownPct = 0;
  let maxDrawdownCurrency = 0;
  let drawdownFlagged = false;
  if (dailyEquity && dailyEquity.length) {
    const dd = computeMaxDrawdown(dailyEquity.map((p) => p.equity));
    maxDrawdownPct = dd.maxDrawdownPct;
    maxDrawdownCurrency = dd.maxDrawdownCurrency;
    drawdownFlagged = dd.flagged;
  } else {
    const dd = computeMaxDrawdown(closed.reduce((acc, t, idx) => {
      const prev = idx ? acc[idx - 1] : initialCapital;
      acc.push(prev + t.netPnl);
      return acc;
    }, [] as number[]));
    maxDrawdownPct = dd.maxDrawdownPct;
    maxDrawdownCurrency = dd.maxDrawdownCurrency;
    drawdownFlagged = dd.flagged;
  }
  const avgDuration = closed.length ? closed.reduce((s, t) => s + t.durationBars, 0) / closed.length : 0;
  let curW = 0, curL = 0, maxW = 0, maxL = 0;
  for (const t of closed) {
    if (t.netPnl > 0) { curW++; curL = 0; if (curW > maxW) maxW = curW; }
    else if (t.netPnl < 0) { curL++; curW = 0; if (curL > maxL) maxL = curL; }
    else { curW = 0; curL = 0; }
  }
  return {
    totalTrades: closed.length,
    winningTrades: wins.length,
    losingTrades: losses.length,
    breakevenTrades: breakeven.length,
    winRate: Number((winRate * 100).toFixed(2)),
    lossRate: Number((lossRate * 100).toFixed(2)),
    grossProfit: Number(grossProfit.toFixed(2)),
    grossLoss: Number(grossLoss.toFixed(2)),
    netPnl: Number(netPnl.toFixed(2)),
    profitFactor: Number.isFinite(profitFactor) ? Number(profitFactor.toFixed(2)) : null,
    avgWin: Number(avgWin.toFixed(2)),
    avgLoss: Number(avgLoss.toFixed(2)),
    expectancy: Number(expectancy.toFixed(2)),
    avgRiskReward: Number(avgRR.toFixed(2)),
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    maxDrawdownCurrency: Number(maxDrawdownCurrency.toFixed(2)),
    realizedPnl: Number(netPnl.toFixed(2)),
    unrealizedPnl: dailyEquity && dailyEquity.length ? dailyEquity[dailyEquity.length - 1].unrealizedPnl : 0,
    drawdownFlagged,
    avgDurationBars: Number(avgDuration.toFixed(2)),
    maxConsecutiveWins: maxW,
    maxConsecutiveLosses: maxL,
  };
}
