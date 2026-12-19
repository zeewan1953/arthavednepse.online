import { execute } from "@/lib/db";
import { computeMaxDrawdown } from "./drawdown";
import { walkExit } from "./exit";
import { getCandlesFromDb } from "@/lib/db";
import { scanMercury } from "@/lib/mercury/scanner";
import { analyzeVenus } from "@/lib/venus/smc";
import { classifyRegime } from "@/lib/regime";
import { buildTradePlan } from "@/lib/risk/trade";
import { calcFees } from "@/lib/paper-trading/matcher";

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
  netPnl: number;
  durationBars: number;
  ambiguous: boolean;
};

export type BacktestResult = {
  runId: string;
  symbols: string[];
  from: string;
  to: string;
  trades: BacktestTrade[];
  metrics: ReturnType<typeof computeMetrics>;
};

function slippageCost(price: number, pct = 0.001) { return price * pct; }

export async function runBacktest(symbols: string[], fromDate?: string, toDate?: string, signalSource: "mercury_only" | "venus_only" | "combined" = "combined", direction: "LONG" | "SHORT" = "LONG"): Promise<BacktestResult> {
  if (direction === "SHORT") { throw new Error("SHORT execution disabled (SHORT_EXECUTION_ENABLED=false)"); }
  const runId = `BT-${Date.now()}`;
  const trades: BacktestTrade[] = [];
  const candidates: any[] = [];
  const candlesBySymbol = new Map<string, any[]>();
  const allSymbols = symbols.length ? symbols : [];
  // If no symbols provided, use a default small set from DB distinct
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
    while (i < candles.length - 1) {
      const window = candles.slice(0, i + 1);
      const mercury = scanMercury(symbol, window, "1D");
      const venus = analyzeVenus(symbol, window, "1D");
      const regime = classifyRegime(symbol, window);
      const hasBreakout = mercury.some((e) => e.status === "DETECTED" && (e.type === "RESISTANCE_BREAKOUT" || e.type === "CONSOLIDATION_BREAKOUT"));
      const hasVolume = mercury.some((e) => e.status === "DETECTED" && (e.type === "HIGH_VOLUME_SPIKE" || e.type === "UNUSUAL_VOLUME_EXPANSION"));
      const venusConfirm = venus.some((f) => f.status === "DETECTED" && (f.name === "BOS" || f.name === "CHoCH" || f.name === "MSS"));
      const regimeOk = regime.regime === "BULLISH_TREND" || regime.regime === "BREAKOUT_TRANSITION";
      let isBuy = false;
      if (signalSource === "mercury_only") isBuy = hasBreakout && hasVolume && regimeOk;
      else if (signalSource === "venus_only") isBuy = venusConfirm && regimeOk;
      else isBuy = hasBreakout && hasVolume && venusConfirm && regimeOk;

      if (!isBuy) { i++; continue; }

      // Entry at close of bar i
      const entryBar = candles[i];
      const entryRaw = entryBar.close;
      const entryPrice = entryRaw + slippageCost(entryRaw); // slippage on entry
      const recentLows = window.slice(-5).map((c) => c.low);
      const sl = Math.min(...recentLows);
      if (!(sl > 0 && sl < entryPrice)) { i++; continue; }
      const plan = buildTradePlan({ entryPrice, stopLoss: sl, atr: regime.atr });
      const riskPerShare = entryPrice - sl;
      const capital = 100000;
      const riskPct = 1;
      const maxRisk = (capital * riskPct) / 100;
      const qty = Math.max(1, Math.floor(maxRisk / riskPerShare));
      const slippageEntry = slippageCost(entryRaw);

      // Walk forward for exit
      let exitPrice = entryPrice;
      let exitReason = "OPEN";
      let exitIdx = i;
      let ambiguous = false;
      const w = walkExit(candles, i, plan, sl, riskPerShare);
      exitPrice = w.exitPrice;
      exitReason = w.exitReason;
      exitIdx = w.exitIdx;
      ambiguous = w.ambiguous;

      const slippageExit = slippageCost(exitPrice);
      const exitAdj = exitPrice - slippageExit;
      const grossPnl = (exitAdj - entryPrice) * qty;
      const fees = calcFees("BUY", entryPrice * qty).total + calcFees("SELL", exitAdj * qty).total;
      const netPnl = grossPnl - fees - slippageEntry * qty - slippageExit * qty;
      const durationBars = exitIdx - i;

      candidates.push({
        symbol,
        entryDate: entryBar.tradeDate,
        exitDate: candles[exitIdx].tradeDate,
        entryPrice: Number(entryPrice.toFixed(4)),
        stopLoss: Number(sl.toFixed(4)),
        target1: plan.target1,
        target2: plan.target2,
        target3: plan.target3,
        exitPriceRaw: Number(exitPrice.toFixed(4)),
        exitPriceAdj: Number(exitAdj.toFixed(4)),
        exitReason,
        durationBars,
        ambiguous,
        riskPerShare: Number(riskPerShare.toFixed(4)),
        slippageEntry: Number(slippageEntry.toFixed(6)),
        slippageExit: Number(slippageExit.toFixed(6)),
        breakEven: plan.breakEven,
      });

      // skip ahead to avoid overlapping trades
      i = exitIdx + 1;
    }
  }

  // Capital accounting (cash + equity), risk from current equity
  const closeBySymbolDate = new Map<string, Map<string, number>>();
  for (const [sym, cs] of candlesBySymbol) {
    const m = new Map<string, number>();
    for (const c of cs) m.set(c.tradeDate, c.close);
    closeBySymbolDate.set(sym, m);
  }
  const allDates = [...new Set(Array.from(candlesBySymbol.values()).flatMap((cs: any[]) => cs.map((c: any) => c.tradeDate)))].sort();

  // sort candidates by entry date then symbol (deterministic)
  const sorted = [...candidates].sort((a, b) => a.entryDate < b.entryDate ? -1 : a.entryDate > b.entryDate ? 1 : a.symbol < b.symbol ? -1 : 1);

  const RISK_PCT = 1; // percent, unchanged
  let cash = 100000;
  const openPositions: any[] = [];
  const allPositions: any[] = [];
  let ruin = false;
  const rejected: any[] = [];
  const realizedTrades: any[] = [];

  function currentEquity(date: string): number {
    let openVal = 0;
    for (const p of openPositions) {
      const close = closeBySymbolDate.get(p.symbol)?.get(date);
      if (close != null) openVal += close * p.qty;
    }
    return cash + openVal;
  }

  for (const cand of sorted) {
    // close positions before or on entry date
    const stillOpen: any[] = [];
    for (const p of openPositions) {
      if (p.exitDate < cand.entryDate) {
        // realize at exit date price (use stored exit price)
        cash += p.exitPriceAdj * p.qty; // proceeds
        // subtract fees already accounted at entry? we account fees at entry; proceeds full
      } else {
        stillOpen.push(p);
      }
    }
    openPositions.length = 0;
    openPositions.push(...stillOpen);

    if (ruin) { rejected.push({ ...cand, reason: "RUIN" }); continue; }

    const eq = currentEquity(cand.entryDate);
    if (eq <= 0) { ruin = true; rejected.push({ ...cand, reason: "RUIN" }); continue; }

    const riskPerShare = cand.riskPerShare;
    const maxRisk = (eq * RISK_PCT) / 100;
    const qtyRisk = riskPerShare > 0 ? Math.floor(maxRisk / riskPerShare) : 0;
    const entryPrice = cand.entryPrice;
    // fee estimate 0.002 of notional
    const feeRate = 0.002;
    const qtyCash = Math.floor(cash / (entryPrice * (1 + feeRate)));
    const qty = Math.min(qtyRisk, qtyCash);
    const entryCost = entryPrice * qty * (1 + feeRate);

    if (qty < 1 || cash < entryCost) {
      rejected.push({ ...cand, reason: "INSUFFICIENT_CASH" });
      continue;
    }

    // deduct cash
    cash -= entryCost;

    const slippageTotal = (cand.slippageEntry + cand.slippageExit) * qty;
    const fees = (entryPrice * qty * 0.001) + (cand.exitPriceAdj * qty * 0.001); // approx
    const grossPnl = (cand.exitPriceAdj - entryPrice) * qty;
    const netPnl = grossPnl - fees - slippageTotal;

    const trade = {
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
      netPnl: Number(netPnl.toFixed(2)),
      rMultiple: Number((netPnl / Math.max(0.0001, (entryPrice - cand.stopLoss) * qty)).toFixed(4)),
      durationBars: cand.durationBars,
      exitDate: cand.exitDate,
      ambiguous: cand.ambiguous,
    };
    trades.push(trade);
    openPositions.push({ symbol: cand.symbol, entryDate: cand.entryDate, exitDate: cand.exitDate, qty, entryPrice: cand.entryPrice, exitPriceAdj: cand.exitPriceAdj, pnl: netPnl });
    allPositions.push({ symbol: cand.symbol, entryDate: cand.entryDate, exitDate: cand.exitDate, qty, entryPrice: cand.entryPrice, exitPriceAdj: cand.exitPriceAdj, pnl: netPnl });
  }

  // daily equity curve
  const dailyEquity: DailyEquityPoint[] = [];
  const open2: any[] = [];
  let realized2 = 0;
  for (const date of allDates) {
    // realize exits
    const still: any[] = [];
    let unrealized = 0;
    for (const p of open2) {
      if (p.exitDate === date) {
        realized2 += p.pnl;
      } else {
        still.push(p);
        const close = closeBySymbolDate.get(p.symbol)?.get(date);
        if (close != null) unrealized += (close - p.entryPrice) * p.qty;
      }
    }
    open2.length = 0;
    open2.push(...still);
    // add new entries
    for (const t of trades) {
      if (t.signalTime === date) {
        const pos = allPositions.find((p:any) => p.symbol === t.symbol && p.entryDate === t.signalTime && !p._addedDaily);

        if (pos) { pos._addedDaily = true; open2.push(pos); }
      }
    }
    let openVal = 0;
    for (const p of open2) {
      const close = closeBySymbolDate.get(p.symbol)?.get(date);
      if (close != null) openVal += close * p.qty;
    }
    const equity = 100000 + realized2 + unrealized;

    dailyEquity.push({ date, equity, realizedPnl: realized2, unrealizedPnl: unrealized });
  }

  // rejected count
  (global as any).__rejected = rejected;

  const metrics = computeMetrics(trades, dailyEquity);
  // attach rejected count to metrics
  (metrics as any).rejectedForCash = rejected.filter(r => r.reason === "INSUFFICIENT_CASH").length;
  (metrics as any).rejectedForRuin = rejected.filter(r => r.reason === "RUIN").length;
  return { runId, symbols: allSymbols, from: fromDate ?? "", to: toDate ?? "", trades, metrics };
}

export type DailyEquityPoint = { date: string; equity: number; realizedPnl: number; unrealizedPnl: number };

export function computeMetrics(trades: BacktestTrade[], dailyEquity?: DailyEquityPoint[]) {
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
  // max drawdown: prefer daily mark-to-market curve if provided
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
      const prev = idx ? acc[idx-1] : 0;
      acc.push(prev + t.netPnl);
      return acc;
    }, [] as number[]).map((v) => v));
    // adjust to capital scale not available; keep percentage of running peak
    maxDrawdownPct = dd.maxDrawdownPct;
    maxDrawdownCurrency = dd.maxDrawdownCurrency;
    drawdownFlagged = dd.flagged;
  }
  const realizedPnl = closed.reduce((s, t) => s + t.netPnl, 0);
  const unrealizedPnl = dailyEquity && dailyEquity.length ? dailyEquity[dailyEquity.length-1].unrealizedPnl : 0;
  const avgDuration = closed.length ? closed.reduce((s, t) => s + t.durationBars, 0) / closed.length : 0;
  // consecutive wins/losses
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
    realizedPnl: Number(realizedPnl.toFixed(2)),
    unrealizedPnl: Number(unrealizedPnl.toFixed(2)),
    drawdownFlagged: drawdownFlagged,
    avgDurationBars: Number(avgDuration.toFixed(2)),
    maxConsecutiveWins: maxW,
    maxConsecutiveLosses: maxL,
  };
}
