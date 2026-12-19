import { execute } from "@/lib/db";
import { getAllCandlesGrouped } from "@/lib/db";
import { fetchAtharvMarketData, getLatestSnapshot } from "@/lib/atharv";
import { getStock } from "@/lib/atharv/interface";
import { scanMercury } from "@/lib/mercury/scanner";
import { analyzeVenus } from "@/lib/venus/smc";
import { runEngine } from "@/lib/engines/pipeline";
import { buildTradePlan } from "@/lib/risk/trade";
import { computePositionSize } from "@/lib/risk/position";
import { classifyRegime } from "@/lib/regime";

export type ScanResult = {
  totalStocks: number;
  stocksScanned: number;
  stocksPending: number;
  stocksFailed: number;
  mercurySignals: number;
  venusSignals: number;
  combinedConfirmed: number;
  lastScanTime: number;
  dataFresh: boolean;
  failedSymbols: { symbol: string; reason: string }[];
  plansCreated: number;
};

export async function scanUniverse(): Promise<ScanResult> {
  // Ensure Atharv snapshot exists
  const { ensureAtharvData } = await import("@/lib/atharv/interface");
  await ensureAtharvData();
  let snap = getLatestSnapshot();
  const stocks = snap?.stocks ?? [];
  const totalStocks = stocks.length;

  // Bulk candles
  const candlesMap = await getAllCandlesGrouped().catch(() => ({} as Record<string, any[]>));

  let scanned = 0;
  let failed = 0;
  let mercurySig = 0;
  let venusSig = 0;
  let combined = 0;
  const failedSymbols: { symbol: string; reason: string }[] = [];
  let plansCreated = 0;

  for (const s of stocks) {
    const symbol = (s.symbol || "").toUpperCase();
    if (!symbol) continue;
    try {
      const candles = candlesMap[symbol] ?? [];
      if (candles.length < 5) {
        failed++;
        failedSymbols.push({ symbol, reason: "insufficient candles" });
        continue;
      }
      const mercury = scanMercury(symbol, candles as any, "1D");
      const venus = analyzeVenus(symbol, candles as any, "1D");
      const regime = classifyRegime(symbol, candles as any);
      const hasBreakout = mercury.some((e) => e.status === "DETECTED" && (e.type === "RESISTANCE_BREAKOUT" || e.type === "CONSOLIDATION_BREAKOUT"));
      const hasVolume = mercury.some((e) => e.status === "DETECTED" && (e.type === "HIGH_VOLUME_SPIKE" || e.type === "UNUSUAL_VOLUME_EXPANSION"));
      const venusConfirm = venus.some((f) => f.status === "DETECTED" && (f.name === "BOS" || f.name === "CHoCH" || f.name === "MSS"));
      const regimeOk = regime.regime === "BULLISH_TREND" || regime.regime === "BREAKOUT_TRANSITION";
      let signal = "NO_TRADE";
      if (candles.length < 5) signal = "NO_TRADE";
      else if (hasBreakout && hasVolume && venusConfirm && regimeOk) signal = "BUY_CANDIDATE";
      else if (hasBreakout || hasVolume) signal = "SETUP_FORMING";
      else signal = "WATCHLIST";
      const breakdown = mercury.some((e) => e.status === "DETECTED" && e.type === "SUPPORT_BREAKDOWN");
      if (breakdown && regime.regime === "BEARISH_TREND") signal = "INVALIDATED";
      const mDet = mercury.filter((e) => e.status === "DETECTED").length;
      const vDet = venus.filter((f) => f.status === "DETECTED").length;
      if (mDet > 0) mercurySig++;
      if (vDet > 0) venusSig++;
      if (signal === "BUY_CANDIDATE") combined++;

      // Persist auto execution plan for BUY_CANDIDATE or SETUP_FORMING
      if (signal === "BUY_CANDIDATE" || signal === "SETUP_FORMING") {
        try {
          const existing = await execute("SELECT 1 FROM paper_trade_plan WHERE symbol = ? AND lifecycle_status NOT IN ('CLOSED','EXPIRED','STOP_LOSS_HIT','INVALIDATED')", [symbol]);
          if (!existing.rows.length) {
            const last = candles[candles.length - 1];
            const entry = last.close;
            const recentLows = candles.slice(-5).map((c: any) => c.low);
            const sl = Math.min(...recentLows);
            if (sl > 0 && sl < entry) {
              const regime = classifyRegime(symbol, candles);
              const atr = regime.atr ?? (entry - sl);
              const plan = buildTradePlan({ entryPrice: entry, stopLoss: sl, atr });
              const pos = computePositionSize({ availableCapital: 100000, riskPercent: 1, entryPrice: entry, stopLoss: sl, atr });
              const now = Date.now();
              const uid = `${symbol}-AUTO-${new Date().toISOString().slice(0, 10)}`;
              await execute(
                `INSERT OR IGNORE INTO paper_trade_plan (trade_uid, symbol, entry_price, entry_zone_low, entry_zone_high, stop_loss_initial, stop_loss_current, break_even, trailing_stop, target1, target2, target3, position_size, risk_amount, lifecycle_status, activated_at, data_timestamp, data_source, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [uid, symbol, plan.entryPoint, plan.entryZone.low, plan.entryZone.high, plan.initialStopLoss, plan.initialStopLoss, plan.breakEven, plan.trailingStop, plan.target1, plan.target2, plan.target3, pos.positionSize, pos.maxRiskAmount, signal, null, Date.now(), "atharv", now, now],
              );
              plansCreated++;
            }
          }
        } catch (e) {
          // ignore duplicate
        }
      }
      scanned++;
    } catch (e: any) {
      failed++;
      failedSymbols.push({ symbol, reason: e?.message ?? String(e) });
    }
  }

  const pending = totalStocks - scanned - failed;
  const isFresh = (await import("@/lib/atharv/interface")).isDataFresh();

  return {
    totalStocks,
    stocksScanned: scanned,
    stocksPending: pending < 0 ? 0 : pending,
    stocksFailed: failed,
    mercurySignals: mercurySig,
    venusSignals: venusSig,
    combinedConfirmed: combined,
    lastScanTime: Date.now(),
    dataFresh: isFresh,
    failedSymbols: failedSymbols.slice(0, 50),
    plansCreated,
  };
}
