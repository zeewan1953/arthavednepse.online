import { getCandlesFromDb } from "@/lib/db";
import { buildTradePlan } from "@/lib/risk/trade";

export type SimTrade = {
  symbol: string;
  entryDate: string;
  entryPrice: number;
  stopLoss: number;
  target2: number;
  exitPrice: number;
  outcome: "WIN" | "LOSS" | "OPEN";
  pnl: number;
};

export type SimResult = {
  symbol: string;
  trades: SimTrade[];
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  profitFactor: number;
  maxDrawdown: number;
  expectancy: number;
  computedAt: number;
};

export async function simulatePaperTrading(symbol: string): Promise<SimResult> {
  const candles = await getCandlesFromDb(symbol, 120).catch(() => []);
  const trades: SimTrade[] = [];
  // Walk forward: for each day i with enough history, run engine; if BUY_CANDIDATE, simulate
  for (let i = 20; i < candles.length - 5; i++) {
    const slice = candles.slice(0, i + 1);
    // Use simple rule based on slice:
    const last = slice[slice.length - 1];
    const prev = slice[slice.length - 2];
    const momentum = prev.close ? ((last.close - prev.close) / prev.close) * 100 : 0;
    if (momentum < 2) continue; // only consider momentum setups
    const sl = last.close * 0.97;
    const plan = buildTradePlan({ entryPrice: last.close, stopLoss: sl });
    // simulate exit over next 5 days
    let exitPrice = last.close;
    let outcome: "WIN" | "LOSS" | "OPEN" = "OPEN";
    for (let j = i + 1; j <= Math.min(i + 5, candles.length - 1); j++) {
      const c = candles[j];
      if (c.low <= sl) { exitPrice = sl; outcome = "LOSS"; break; }
      if (c.high >= plan.target2) { exitPrice = plan.target2; outcome = "WIN"; break; }
    }
    if (outcome === "OPEN") { exitPrice = candles[Math.min(i + 5, candles.length - 1)].close; }
    const pnl = outcome === "WIN" ? (plan.target2 - last.close) : outcome === "LOSS" ? (sl - last.close) : (exitPrice - last.close);
    trades.push({
      symbol, entryDate: last.tradeDate, entryPrice: last.close, stopLoss: sl,
      target2: plan.target2, exitPrice, outcome, pnl: Number(pnl.toFixed(4)),
    });
  }

  const wins = trades.filter((t) => t.outcome === "WIN").length;
  const losses = trades.filter((t) => t.outcome === "LOSS").length;
  const winRate = trades.length ? (wins / trades.length) * 100 : 0;
  const grossWin = trades.filter((t) => t.pnl > 0).reduce((a, b) => a + b.pnl, 0);
  const grossLoss = Math.abs(trades.filter((t) => t.pnl < 0).reduce((a, b) => a + b.pnl, 0));
  const profitFactor = grossLoss > 0 ? grossWin / grossLoss : 0;
  // max drawdown on cumulative pnl
  let cum = 0, peak = 0, maxDd = 0;
  for (const t of trades) { cum += t.pnl; if (cum > peak) peak = cum; const dd = peak - cum; if (dd > maxDd) maxDd = dd; }
  const expectancy = trades.length ? trades.reduce((a, b) => a + b.pnl, 0) / trades.length : 0;

  return {
    symbol, trades, totalTrades: trades.length, wins, losses,
    winRate: Number(winRate.toFixed(2)),
    profitFactor: Number(profitFactor.toFixed(4)),
    maxDrawdown: Number(maxDd.toFixed(4)),
    expectancy: Number(expectancy.toFixed(4)),
    computedAt: Date.now(),
  };
}
