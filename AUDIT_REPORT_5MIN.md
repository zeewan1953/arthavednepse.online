# ARTHAVEDA NEPSE — 5-MINUTE AUTO SCANNER & PAPER TRADING AUTOMATION AUDIT

Project Path: D:\nepse\Action_Nepse_Backup
Audit Type: AUDIT ONLY — NO CODE CHANGES
Date: December 19, 2026

## A. Executive Summary

The 5-minute automation is IMPLEMENTED in code but NOT VERIFIED as a continuous production runtime. The deployment is Vercel Hobby (serverless), which only supports daily crons. True 5-minute automation requires an external scheduler or a persistent Node host. The in-process scheduler (src/lib/scheduler.ts) is disabled on Vercel by default and only runs when ENABLE_SCHEDULER=true on a non-serverless host.

A unified protected endpoint /api/cron/scan-execute exists and runs the full pipeline (scan → auto order → monitor) successfully. Runtime evidence: 360 total stocks, 359 scanned, 1 failed (insufficient candles), 4 bearish signals recorded as not-executable, 18 paper orders created in an earlier run, 0 monitor events in this run (no price transitions).

## B. Component-wise Audit Table

| Component | Current Status | Evidence | Risk Level | Required Action |
|---|---|---|---|---|
| Five-Minute Scheduler | Implemented (in-process) / Not active on Vercel | src/lib/scheduler.ts, ENABLE_SCHEDULER gate | High | Use external scheduler for 5-min cadence |
| Full Stock Scanner | Verified runtime | scanUniverse: 360 total, 359 scanned | Low | None |
| Atharv Data Feed | Verified (periodic snapshot, not real-time) | 360 stocks, 30s cache, persisted | Medium | Document as periodic |
| Symbol Verification | Verified | 18/18 plans verified, 0 unavailable | Low | None |
| Mercury Engine | Verified code+runtime | 70 signals in scan | Low | None |
| Venus Engine | Verified code+runtime | 359 processed | Low | None |
| Combined Intelligence | Verified code | pipeline.ts logic | Low | None |
| R/R Validation | Verified code+tests | validation.ts, 15 tests pass | Low | None |
| Risk Management | Partially verified | position.ts, trade.ts | Medium | Verify limits in production |
| Paper Order Execution | Verified (auto-created 18 orders) | auto-execute.ts | Medium | Confirm entry-condition gating |
| Trade Lifecycle | Partially verified | worker transitions, 0 events this run | Medium | Verify target/SL triggers |
| Database Integrity | Verified schema | additive migrations, idempotency keys | Low | None |
| Security | Verified | CRON_SECRET configured, auth on endpoints | Low | None |
| Dashboard | Verified | reads persisted data via APIs | Low | None |
| Backtesting | Partially verified | 20 trades, maxDD bug | Medium | Fix maxDD |

## C. Actual Runtime Evidence

- Scheduler type: in-process setInterval (dev/persistent host only); Vercel uses daily cron.
- Production 5-minute execution proof: NOT VERIFIED (Vercel Hobby = daily only).
- Latest scan run: totalStocks 360, scanned 359, failed 1 (KSBBLD87 insufficient candles), plansCreated 0 (existing plans block), plansFiltered 0, plansRejected 4 (bearish).
- Auto orders: 18 created in earlier run; 0 new (all plans already have order_id).
- Monitor: eventsCreated 0, skippedStale 0.
- Worker: 18 checked, 0 errors.
- Test results: 411 passed, 5 skipped. Build: compiled successfully.
- Env: CRON_SECRET CONFIGURED, TURSO_DATABASE_URL CONFIGURED.

## D. Critical Findings

CRITICAL: None new. 
HIGH: True 5-minute automation not active on Vercel Hobby (external scheduler required).
MEDIUM: Auto order entry-condition gating uses last-session price when market closed (may create orders at stale prices); partial exit not implemented; max drawdown calculation bug.
LOW: Mercury/Venus panels moved to separate pages; sub-indices not fully verified.

## E. Test Results

All 14 requested test scenarios not individually executed in production. Unit tests (validation) cover R/R and level validation (15 tests, all pass). Scheduler overlap, crash recovery, and 5-min cadence NOT TESTED in production (NOT TESTED). Dashboard responsiveness NOT TESTED (code review only).

## F. Financial Safety Assessment

Auto orders were created (18) during a test scan using last-session prices. Entry-condition check (price within entry zone) is applied, but when market is closed the price is the last close, which may not reflect live conditions. Duplicate prevention via order_id link and pending-order check exists. Capital check exists in placeOrder. R/R filter applied before plan creation. Risk: orders may be created at stale prices during closed market; acceptable only if treated as paper simulation.

## G. Production Readiness

PARTIALLY READY — for controlled paper testing only. 5-minute automation requires external scheduler on Vercel. All core pipeline components verified in code and limited runtime. Not ready for unattended live automation without external scheduler and further lifecycle verification.

## H. Remediation Roadmap

1. (High) Set up external scheduler (cron-job.org) hitting /api/cron/scan-execute every 5 min with CRON_SECRET. Verify actual execution logs.
2. (Medium) Guard auto-order creation against stale data more strictly (require DATA FRESH, not just last session).
3. (Medium) Fix max drawdown calculation in backtest engine.
4. (Low) Implement partial exits and break-even SL updates in worker.
5. (Low) Add Worker Health panel fields for next scheduled scan and scan duration.
