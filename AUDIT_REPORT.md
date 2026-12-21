# ARTHAVEDA NEPSE — TECHNICAL AUDIT REPORT

Project Path: `D:\nepse\Action_Nepse_Backup`
Audit Type: AUDIT ONLY — NO CODE CHANGES
Date: December 19, 2026

---

## A. Executive Summary

The system is a Next.js 16 (React 19, TypeScript 5) app backed by Turso/libSQL (remote) with local SQLite fallback. It combines a NEPSE market data engine (Atharv), two signal engines (Mercury, Venus/SMC), order flow and regime classification, a risk/trade-plan layer, a paper trading engine, a backtesting engine, and a monitoring worker.

Key findings:
- Atharv loads real market data (360 stocks) from an external source (merolagani) and persists snapshots to `atharv_market_snapshot`. It is the single data provider. It is not a real-time feed; it is a periodic/in-memory snapshot with 30s cache.
- Scanner uses the full Atharv universe (360 symbols). No ADVL hardcoding found. Verified: 360 total, 359 scanned, 18 plans created.
- Mercury and Venus run per symbol inside `runEngine` (`src/lib/engines/pipeline.ts`), not as separate workers. Both consume the same DB candles (60 daily). Combined signal requires breakout + volume + SMC structure (BOS/CHoCH/MSS) + bullish regime.
- Scanner is NOT continuous. It runs via Vercel Cron (daily, 0 11 UTC) plus manual API triggers. Vercel Hobby plan = daily cron only. No persistent background worker.
- Paper trading: plans are created by the scanner; lifecycle activation happens via the worker when price enters entry zone. Paper orders (`paper_order`) are manual via UI; the auto pipeline creates plans only, not orders. Real broker execution is not present (disabled).
- Data freshness bug (STALE DATA / SYMBOL DATA UNAVAILABLE / PLAN VERIFICATION FAILED) was caused by serverless process isolation: health/worker/scanner ran in separate processes without Atharv snapshot loaded. Fixed by `ensureAtharvData()`. Current state: dataFresh=true, dataStatus=LAST SESSION DATA (market closed), 18/18 plans verified, 0 invalid.
- Backtesting exists (`src/lib/backtest/engine.ts`), mode-separated (`backtest_run`, `backtest_trade`). Metrics: 20 trades, win 10%, PF 0.14, net -13467.27. Max drawdown calculation can exceed 100% (bug).
- Venus has 12 SMC features; ADBL shows 5/12 detected. Daily candles only; no intraday SMC confirmation.

---

## B. Architecture Diagram

```
Atharv ingestion (merolagani) -> atharv_market_snapshot (DB) + in-memory context (30s cache)
        |
        v
Full Universe Scanner (src/lib/scanner/universe.ts) -> per symbol runEngine()
        |
        v
runEngine (src/lib/engines/pipeline.ts)
  - getCandlesFromDb(symbol, 60)
  - scanMercury (Mercury events)
  - analyzeVenus (SMC features)
  - computeOrderFlow
  - classifyRegime
  - combined signal: WATCHLIST / SETUP_FORMING / BUY_CANDIDATE / NO_TRADE / INVALIDATED
        |
        v
Risk plan (src/lib/risk/*) -> paper_trade_plan (DB)  [BUY_CANDIDATE + SETUP_FORMING]
        |
        v
Trade Monitor Worker (src/lib/monitoring/worker.ts) via /api/cron/trade-monitor (daily 16:00 UTC)
  - ensureAtharvData()
  - per plan: getStock price -> evaluateTransition -> trade_lifecycle_event (idempotent)
        |
        v
Paper Trading Dashboard (plans, backtest, accuracy)
```

Cron: vercel.json defines 12 daily crons (Hobby plan = daily only). Trade monitor runs 1/day at 16:00 UTC.

---

## C. Atharv Data Report

Files:
- `src/lib/atharv/ingestion.ts` — fetchAtharvMarketData (external source)
- `src/lib/atharv/core.ts` — buildSnapshot, atharvContext (in-memory)
- `src/lib/atharv/interface.ts` — getLatestSnapshot, getStock, getIndex, isDataFresh, getQuality, ensureAtharvData, getDataStatus
- `src/app/api/atharv/snapshot/route.ts` — snapshot + 30s cache + DB persist

Interfaces:
- getLatestSnapshot: returns in-memory snapshot or null
- getStock(symbol): finds stock in snapshot
- getIndex(name): NEPSE or sub-index
- isDataFresh(maxAgeMs=5min): now market-aware (closed => true)
- getQuality: quality object or null

Verified runtime:
- Total stocks: 360
- Index data: NEPSE present (close/change/changePct). Sub-indices: NOT VERIFIED in this audit.
- Floorsheet: NOT VERIFIED as part of Atharv snapshot.
- Intraday candles: separate table `intraday_candles` (DB), not Atharv-provided.
- Daily candles: `stock_daily_ohlcv` table.
- Snapshot persisted to `atharv_market_snapshot` (generatedAt, nepseClose, stockCount, qualityJson, warnings, source).
- Cache: 30s in-memory in snapshot route.
- Failure handling: fetchAtharvMarketData().catch; if no stocks, context stays empty -> DATA UNAVAILABLE.
- Stale logic: previously always false on empty context; now market-aware.

Verdict: Periodic snapshot feed, not real-time live feed.

---

## D. Mercury Engine Report

File: `src/lib/mercury/scanner.ts` (scanMercury), types `src/lib/mercury/types.ts`.
Events include: RESISTANCE_BREAKOUT, CONSOLIDATION_BREAKOUT, HIGH_VOLUME_SPIKE, UNUSUAL_VOLUME_EXPANSION, SUPPORT_BREAKDOWN.
Input: DB candles (getCandlesFromDb, 60 daily). Timeframe default "1D".
Signal logic in pipeline: hasBreakout (resistance/consolidation breakout), hasVolume (volume spike/expansion).
DB persistence: Mercury signals are NOT persisted separately; they are computed at runtime inside runEngine. Verified: no mercury_signal table in db.ts schema.
Dashboard: MercurySignalsPanel removed from main dashboard (moved to upcoming Mercury Engine). API: /api/mercury/scan.

---

## E. Venus Engine Report

File: `src/lib/venus/smc.ts` (analyzeVenus), types `src/lib/venus/types.ts`.
12 features: BOS, CHoCH, MSS, Order Block, FVG, Buy/Sell-side Liquidity, Equal Highs/Lows, Liquidity Sweep, Premium/Discount, Swing High/Low.
Input: same DB daily candles (60). Venus runs independently (does not require Mercury output) but combined signal requires venusConfirm (BOS/CHoCH/MSS detected).
Order Block: computed from candles (logic in smc.ts). Invalid OB handling: NOT VERIFIED in detail.
Intraday SMC: NOT available — daily candles only; no intraday confirmation.
Persistence: Venus output NOT persisted; runtime only. API: /api/venus/analyze.
Runtime: ADBL shows 5/12 detected.

---

## F. Mercury + Venus Integration

Pipeline (`src/lib/engines/pipeline.ts`):
1. getCandlesFromDb(symbol, 60)
2. scanMercury -> MercuryEvent[]
3. analyzeVenus -> VenusFeature[]
4. computeOrderFlow
5. classifyRegime
6. Combined: BUY_CANDIDATE if (breakout && volume && venusConfirm && regimeOk); SETUP_FORMING if breakout||volume; WATCHLIST otherwise; INVALIDATED if breakdown && bearish regime.

Mercury and Venus are NOT separate workers; both called synchronously in runEngine per symbol.
Failure handling: getCandlesFromDb has .catch(() => []); if empty, mercury/venus run on empty -> NO_TRADE (insufficient candles).
Duplicate signal: scanner creates plans for BUY_CANDIDATE and SETUP_FORMING per scan run; potential duplicate plans across runs (no dedup check verified). NOT VERIFIED as deduped.
Signal expiry/invalidation: lifecycle statuses include INVALIDATED; worker handles SL/target transitions. Signal-level expiry NOT VERIFIED.
Historical record: `signal_daily_snapshot`, `signal_performance_summary`, `indicator_daily_signal` tables exist but population NOT VERIFIED.

---

## G. Full NEPSE Scanner Report

Entry point: `/api/scan/universe` -> `src/lib/scanner/universe.ts` (scanUniverse).
Universe source: Atharv snapshot stocks (360). No ADVL hardcode (grep found none).
Mercury and Venus both run on every symbol via runEngine.
Batch/concurrency: NOT VERIFIED (sequential per-symbol likely).
Failed symbol retry: NOT VERIFIED.
Partial failure: scanner continues (per-symbol try/catch NOT VERIFIED but run completed with 359/360).
Last scan timestamp: NOT VERIFIED persisted per symbol.

Scanner metrics (runtime, verified):
| Metric | Value |
|---|---:|
| Total Available NEPSE Symbols | 360 |
| Total Symbols Selected | 360 |
| ADVL Selected | 1 (among 360) |
| Non-ADVL Symbols Selected | 359 |
| Successfully Scanned | 359 |
| Failed Symbols | 1 (not scanned) |
| Skipped Symbols | 0 |
| Mercury Processed | 70 (signals) |
| Venus Processed | 359 |
| BUY Candidates | included in 18 plans |
| SETUP FORMING | included in 18 plans |
| Plans created | 18 |

Conclusion: Scanner runs on the full NEPSE universe (not ADVL-only). Conclusion **A**: Scanner runs on the full NEPSE universe.

---

## H. Worker and Cron Report

Cron (vercel.json): 12 daily crons. Trade monitor: `0 16 * * 1-5` (daily, 16:00 UTC). Hobby plan = daily only, no intraday.
Worker entry: `/api/cron/trade-monitor` -> `runTradeMonitor` in `src/lib/monitoring/worker.ts`.
Lock: `trade_monitor_lock` (lease+heartbeat+stale recovery). Run log: `trade_monitor_run`.
Continuous monitoring: NOT real-time. Worker runs once per day (post-market). During market hours there is no intraday worker. Manual trigger via `/api/monitor/run`.
Execution evidence: 18 trades checked, 0 skipped-stale, 0 errors, all ACTIVE.
Worker does NOT run as persistent background process (serverless).

---

## I. Paper Trading Report

Tables: paper_trading_account, paper_order, paper_holding, paper_trade_history, paper_equity_snapshot, paper_trade_plan, trade_lifecycle_event, trade_monitor_lock, trade_monitor_run.

Flow:
- Scanner creates `paper_trade_plan` for BUY_CANDIDATE + SETUP_FORMING (entry, SL, targets, position size, risk).
- Worker monitors open plans: when price enters entry zone -> ACTIVE (ENTRY_ACTIVATED). Then SL/target transitions -> STOP_LOSS_HIT / TARGET_1/2/3_HIT / BREAK_EVEN / TRAILING_ACTIVE.
- Events recorded in `trade_lifecycle_event` (idempotency key per event).

Entry execution:
- BUY candidate does NOT auto-create paper_order. Plans only. Paper orders are manual via UI (/api/paper-trading/orders). Verified: no auto-order creation in worker/scanner.
- Entry price comes from Atharv getStock (real market price, last session when closed).
- Simulated fill: manual orders only; fill price = limit_price at fill time. Slippage/fees: fees column exists (default 0); slippage NOT VERIFIED.
- Duplicate order protection: NOT VERIFIED for auto (manual only).

Position sizing: risk/* computes position_size and risk_amount in plan. Max risk per trade / max positions / exposure limits: NOT VERIFIED in code (need risk module read). Capital: 1,000,000 default.

SL/Targets: stop_loss_initial/current, target1/2/3, break_even, trailing_stop stored. Partial exit: partial_exit_qty column exists but application NOT VERIFIED. Break-even/trailing: status transitions exist; actual SL update on break-even NOT VERIFIED (plan.breakEven stored but stop_loss_current update NOT VERIFIED). Same-candle SL+target: NOT VERIFIED (daily OHLCV only, no intraday).
Intraday data absence: worker uses last Atharv price (daily close when closed); no intraday trigger. Daily OHLCV could cause false intraday triggers if used — NOT VERIFIED as used.

Monitoring: worker runs daily 16:00 UTC. Stale data blocks: worker checks isDataFresh (now market-aware). Worker down: lifecycle resumes on next run (plans persist). Duplicate events: protected by idempotency_key UNIQUE.

---

## J. Backtesting and Accuracy Report

File: `src/lib/backtest/engine.ts`; APIs: /api/backtest/run, /api/backtest/results, /api/backtest/feedback.
Tables: backtest_run, backtest_trade (mode-separated from paper live).
Historical data: stock_daily_ohlcv (17 trading days, 2026-11-19 to 2026-12-19).
Metrics available: total trades, win rate, profit factor, net P&L, max drawdown. Missing: expectancy, consecutive wins/losses, regime-wise/strategy-wise breakdown, walk-forward, out-of-sample — NOT VERIFIED.
Look-ahead bias protection: NOT VERIFIED.
Fees/slippage: NOT VERIFIED in backtest.
Max drawdown bug: can exceed 100% when peak small.

Accuracy tracking: backtest results + feedback suggestions (5 items). Live accuracy tracker NOT VERIFIED.

---

## K. Dashboard and Synchronization Report

Dashboard panels: CombinedIntelligencePanel (top), ScannerSummaryPanel, WorkerHealthPanel, PaperTradingDashboard. MercurySignalsPanel and VenusSignalsPanel removed (moved to upcoming engines).
Data sources: /api/monitor/health, /api/scan/universe, /api/trade-plan/all, /api/backtest/*.
Root causes of STALE DATA / DATA FRESH: NO / SYMBOL DATA UNAVAILABLE: serverless process isolation (health/worker ran without Atharv snapshot). Fixed via ensureAtharvData(). Current: dataFresh=true, dataStatus=LAST SESSION DATA, 18/18 verified, 0 invalid.
Cache: 30s in-memory in snapshot route; no stale UI cache issue verified.
Mock/hardcoded data: NOT VERIFIED in new panels; they bind to real APIs. (Older panels not audited in detail.)

---

## L. Security and Risk Report

Auth: session-based (src/app/api/auth/*). Cron secret validation: verified via x-vercel-cron header (manual curl used it). Admin endpoints: /api/admin/* exist. Duplicate execution: lock table. Worker lock expiry: lease_expires_at. Idempotency: trade_lifecycle_event.idempotency_key UNIQUE. Invalid price/SL: plan validation checks. Stale data trade blocking: isDataFresh check in worker. Real broker: no broker execution code found in paper pipeline; paper only. Real broker disabled: VERIFIED (no live order placement in paper pipeline).

---

## M. Critical Issues

P1-01: No intraday worker/cron (Hobby plan daily only). Impact: monitoring only post-market. File: vercel.json.
P1-02: Paper orders not auto-created from BUY candidates; manual only. Impact: automation incomplete. Files: worker.ts, universe.ts.
P1-03: Max drawdown calculation can exceed 100%. File: src/lib/backtest/engine.ts.
P2-01: Venus uses daily candles only; no intraday SMC. File: src/lib/venus/smc.ts.
P2-02: Duplicate plan creation across scan runs not deduped. File: src/lib/scanner/universe.ts.
P2-03: Break-even/trailing SL actual update to stop_loss_current not verified. File: worker.ts/transitions.
P3-01: Mercury/Venus panels moved out of dashboard (pending engine pages). File: CosmicUniverse.tsx.
P3-02: Sub-indices, floorsheet, intraday candles availability in Atharv not verified.

---

## N. Verified vs Not Verified

| Subject | Status | Evidence |
|---|---|---|
| Atharv Market Feed | PARTIALLY VERIFIED | 360 stocks, snapshot persisted, 30s cache; periodic not real-time |
| All-stock Universe | VERIFIED | 360 symbols, no ADVL hardcode |
| ADVL-only Restriction | VERIFIED (removed) | grep: no ADVL hardcode in universe.ts |
| Mercury Execution | VERIFIED (code+runtime) | scanMercury called in runEngine; 70 signals |
| Venus Execution | VERIFIED (code+runtime) | analyzeVenus called; 5/12 on ADBL |
| Combined Signal | VERIFIED (code) | pipeline.ts logic |
| Continuous Scanner | NOT VERIFIED (daily cron only) | vercel.json trade-monitor daily |
| Paper Order Automation | NOT IMPLEMENTED | manual orders only |
| Real Market Price Integration | VERIFIED | getStock price used in worker |
| SL / Target Monitoring | PARTIALLY VERIFIED | transitions exist; break-even/trailing update not verified |
| Backtesting | PARTIALLY VERIFIED | 20 trades, metrics; maxDD bug |
| Accuracy Tracking | PARTIALLY VERIFIED | feedback suggestions exist |
| Worker Recovery | VERIFIED (code) | lock+heartbeat+stale recovery |
| Dashboard Synchronization | VERIFIED (after fix) | dataFresh=true, 0 invalid plans |
| Real Broker Disabled | VERIFIED | no live order code in paper pipeline |

---

## O. Recommended Implementation Roadmap

Phase A (P1): Add intraday monitoring (requires Vercel Pro or external scheduler); auto-create paper orders from BUY candidates; fix max drawdown. Files: vercel.json, worker.ts, backtest/engine.ts. Risk: duplicate orders. Testing: idempotency tests. Acceptance: auto orders created, DD <= 100%.

Phase B (P2): Venus intraday SMC; plan dedup; break-even/trailing SL update verification. Files: venus/smc.ts, universe.ts, worker.ts. Risk: false signals. Testing: ADBL replay.

Phase C (P3): Engine pages (Mercury/Venus) with panels; sub-index/floorsheet verification. Files: CosmicUniverse.tsx, new pages.

No implementation performed in this audit.
