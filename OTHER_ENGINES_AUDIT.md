# COMPLETE SYSTEM AUDIT

Project: Arthaveda NEPSE
Path: D:\nepse\Action_Nepse_Backup
Type: READ-ONLY FORENSIC AUDIT
Date: December 19, 2026

## 1. Scope

This audit covers the trading-related modules that feed the Paper Trading Dashboard and the historical backtest engine. The project also contains many non-trading modules (auth, IPO, news, portfolio, broker analysis, accumulation, probability, alerts). Those are listed as supporting modules but are not part of the backtested strategy.

## 2. Core Trading Architecture

Data flow:

1. Historical market data
   - Source table: `stock_daily_ohlcv` (Turso/SQLite).
   - Columns: tradeDate, symbol, open, high, low, close, volume, value.
   - Helper: `getCandlesFromDb(symbol, limit)` in `src/lib/db.ts`.
   - Bulk helper: `getAllCandlesGrouped()`.

2. Atharv market snapshot
   - Module: `src/lib/atharv/*`.
   - Provides stock universe and data freshness.
   - `ensureAtharvData()` guarantees a snapshot before scanning.

3. Technical engines
   - Mercury scanner: `src/lib/mercury/scanner.ts` (`scanMercury`).
   - Venus SMC analyzer: `src/lib/venus/smc.ts` (`analyzeVenus`).
   - Regime classifier: `src/lib/regime/index.ts` (`classifyRegime`).
   - Order flow proxy: `src/lib/orderflow/index.ts` (`computeOrderFlow`).
   - Combined pipeline: `src/lib/engines/pipeline.ts` (`runEngine`).

4. Signal and plan creation
   - Universe scanner: `src/lib/scanner/universe.ts` (`scanUniverse`).
   - Uses Mercury + Venus + Regime conditions.
   - Builds trade plan: `src/lib/risk/trade.ts` (`buildTradePlan`).
   - Position size: `src/lib/risk/position.ts` (`computePositionSize`).
   - Validation and R/R filter: `src/lib/risk/validation.ts`.
   - Persists to `paper_trade_plan` and `filtered_signal`.

5. Paper trading execution
   - Auto orders: `src/lib/monitoring/auto-execute.ts`.
   - Worker lifecycle: `src/lib/monitoring/worker.ts`.
   - Locks/idempotency: `src/lib/monitoring/lock.ts`, `idempotency.ts`.
   - Transitions: `src/lib/monitoring/transitions.ts`.
   - Manual orders: `src/app/api/paper-trading/orders/route.ts`.

6. Historical backtesting
   - Engine: `src/lib/backtest/engine.ts` (`runBacktest`, `computeMetrics`).
   - Uses Mercury, Venus, Regime, `buildTradePlan`, `calcFees`.
   - Persists to `backtest_run`, `backtest_trade`.
   - API: `src/app/api/backtest/run/route.ts`, `results/route.ts`, `feedback/route.ts`.

7. Monitoring and health
   - Health: `src/app/api/monitor/health/route.ts`.
   - Worker health panel: `src/components/cosmic/WorkerHealthPanel.tsx`.

## 3. Trading Modules Inventory

Core trading files:

- src/lib/atharv/core.ts
- src/lib/atharv/interface.ts
- src/lib/atharv/ingestion.ts
- src/lib/atharv/skills/registry.ts
- src/lib/atharv/types.ts
- src/lib/atharv/validation.ts
- src/lib/engines/pipeline.ts
- src/lib/mercury/scanner.ts
- src/lib/mercury/types.ts
- src/lib/venus/smc.ts
- src/lib/venus/types.ts
- src/lib/orderflow/index.ts
- src/lib/regime/index.ts
- src/lib/risk/trade.ts
- src/lib/risk/position.ts
- src/lib/risk/status.ts
- src/lib/risk/validation.ts
- src/lib/risk/dashboard.ts
- src/lib/risk/slippage.ts
- src/lib/scanner/universe.ts
- src/lib/monitoring/worker.ts
- src/lib/monitoring/transitions.ts
- src/lib/monitoring/auto-execute.ts
- src/lib/monitoring/lock.ts
- src/lib/monitoring/idempotency.ts
- src/lib/monitoring/ambiguity.ts
- src/lib/backtest/engine.ts
- src/lib/paper-trading/matcher.ts
- src/lib/papertrading/simulate.ts

Other trading-related modules exist but are not used by the backtested strategy:
- src/lib/algo/* (user-defined rule strategies)
- src/lib/level-trading/* (level-based trading)
- src/lib/probability/* (probability scanner)
- src/lib/accumulation/* (accumulation/distribution)
- src/lib/breakout0/* (breakout scanner)
- src/lib/institutionalBreakout.ts, src/lib/institutionalSignal.ts
- src/lib/tactical-signals.ts, src/lib/tactical-analysis/*
- src/lib/signal-engine.ts, src/lib/signals.ts

## 4. Data Storage

Primary tables:
- stock_daily_ohlcv: daily OHLCV.
- index_daily: index OHLCV (only 9 days for NEPSE Index in current data).
- paper_trade_plan: lifecycle source of truth.
- filtered_signal: rejected/filtered signals.
- trade_lifecycle_event: lifecycle events.
- backtest_run, backtest_trade: backtest persistence.

## 5. Architecture Notes

- The backtested strategy is a combined signal:
  - Mercury breakout + volume.
  - Venus SMC confirmation (BOS/CHoCH/MSS).
  - Regime bullish or breakout transition.
- All signals are LONG only for execution. BEARISH is diagnostic only because NEPSE short selling is unsupported.
- Entry is at daily close. Stop loss is lowest of last 5 lows. Targets are 1R, 2R, 3R above entry.
- Position sizing risks 1% of 100,000 capital.
- Fees and 0.1% slippage are included in backtest.
- Daily timeframe only; no intraday SMC in this strategy.

## 6. Audit Conclusion

The system architecture is modular and auditable. The backtested strategy is simple, long-only, breakout-based, and uses daily data. The main performance weakness is not an architecture problem but signal quality and data limitations.
