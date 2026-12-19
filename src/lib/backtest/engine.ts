import { execute } from "@/lib/db";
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

export async function runBacktest(symbols: string[], fromDate?: string, toDate?: string): Promise<BacktestResult> {
  const runId = `BT-${Date.now()}`;
  const trades: BacktestTrade[] = [];
  const allSymbols = symbols.length ? symbols : [];
  // If no symbols provided, use a default small set from DB distinct
  if (!allSymbols.length) {
    const r = await execute("SELECT DISTINCT symbol FROM stock_daily_ohlcv LIMIT 50");
    for (const row of r.rows) allSymbols.push(String(row.symbol));
  }

  for (const symbol of allSymbols) {
    let candles = await getCandlesFromDb(symbol, 500).catch(() => []);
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
      const isBuy = hasBreakout && hasVolume && venusConfirm && regimeOk;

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
      let t1Hit = false;
      let trailingSL = sl;
      for (let j = i + 1; j < candles.length; j++) {
        const c = candles[j];
        // ambiguous: same candle touches both SL and target
        const hitsSL = c.low <= trailingSL;
        const hitsT1 = c.high >= plan.target1;
        const hitsT2 = c.high >= plan.target2;
        const hitsT3 = c.high >= plan.target3;
        if (hitsSL && (hitsT1 || hitsT2 || hitsT3)) { ambiguous = true; }
        if (hitsSL) {
          exitPrice = trailingSL; exitReason = "STOP_LOSS_HIT"; exitIdx = j; break;
        }
        if (hitsT3) { exitPrice = plan.target3; exitReason = "TARGET_3_HIT"; exitIdx = j; break; }
        if (hitsT2 && !t1Hit) { /* continue */ }
        if (hitsT1) {
          t1Hit = true;
          trailingSL = Math.max(trailingSL, plan.breakEven);
        }
        if (t1Hit) {
          const candidate = c.close - riskPerShare;
          trailingSL = Math.max(trailingSL, candidate);
        }
        // target2 hit
        if (c.high >= plan.target2 && t1Hit) {
          // partial; continue to target3 or SL
        }
        exitPrice = c.close;
        exitIdx = j;
        // stop after 20 bars if no exit
        if (j - i >= 20) { exitReason = "EXPIRED"; exitIdx = j; exitPrice = c.close; break; }
      }
      if (exitReason === "OPEN") { exitReason = "EXPIRED"; }

      const slippageExit = slippageCost(exitPrice);
      const exitAdj = exitPrice - slippageExit;
      const grossPnl = (exitAdj - entryPrice) * qty;
      const fees = calcFees("BUY", entryPrice * qty).total + calcFees("SELL", exitAdj * qty).total;
      const netPnl = grossPnl - fees - slippageEntry * qty - slippageExit * qty;
      const durationBars = exitIdx - i;

      trades.push({
        symbol,
        signalTime: entryBar.tradeDate,
        entryPrice: Number(entryPrice.toFixed(4)),
        stopLoss: Number(sl.toFixed(4)),
        target1: plan.target1,
        target2: plan.target2,
        target3: plan.target3,
        exitPrice: Number(exitAdj.toFixed(4)),
        exitReason,
        quantity: qty,
        grossPnl: Number(grossPnl.toFixed(2)),
        fees: Number(fees.toFixed(2)),
        slippage: Number((slippageEntry * qty + slippageExit * qty).toFixed(2)),
        netPnl: Number(netPnl.toFixed(2)),
        durationBars,
        ambiguous,
      });

      // skip ahead to avoid overlapping trades
      i = exitIdx + 1;
    }
  }

  const metrics = computeMetrics(trades);
  return { runId, symbols: allSymbols, from: fromDate ?? "", to: toDate ?? "", trades, metrics };
}

export function computeMetrics(trades: BacktestTrade[]) {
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
  // max drawdown from equity curve
  let peak = 0, equity = 0, maxDD = 0;
  for (const t of closed) {
    equity += t.netPnl;
    if (equity > peak) peak = equity;
    const dd = peak > 0 ? (peak - equity) / peak : 0;
    if (dd > maxDD) maxDD = dd;
  }
  const maxDrawdownPct = maxDD * 100;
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
    avgDurationBars: Number(avgDuration.toFixed(2)),
    maxConsecutiveWins: maxW,
    maxConsecutiveLosses: maxL,
  };
}
