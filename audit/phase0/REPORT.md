# Phase 0 Read-Only Audit (ATHARV Agent Architecture)

## 1. File Map (key modules)
- Mercury: src/lib/mercury/scanner.ts, src/lib/mercury/types.ts; API src/app/api/mercury/scan/route.ts; UI src/app/mercury/page.tsx.
- Venus: src/lib/venus/smc.ts, src/lib/venus/types.ts; API src/app/api/venus/analyze/route.ts; UI src/app/venus/page.tsx.
- Paper Trading Engine: src/lib/paper-trading/matcher.ts; API src/app/api/paper-trading/*; UI src/app/paper-trading/page.tsx.
- Scheduler: src/lib/scheduler.ts (5-min rescan).
- DB/ORM: src/lib/db.ts (Turso/libsql). Tables: stock_daily_ohlcv, paper_order, paper_trade_history, paper_holding, etc.
- Order Book: src/lib/orderBlocks.ts; broker-flow APIs.
- Auth: src/lib/auth-server.ts, src/lib/google-auth.ts, src/app/api/auth/*.
- SSE/WebSockets: src/lib/useSseTicks.ts.
- Dashboard: src/app/dashboard/page.tsx, src/app/dashboard/DashboardClient.tsx.
- Stock page: src/app/stock/[symbol]/page.tsx.
- Broker page: src/app/broker-analysis/page.tsx.
- Atharv data provider: src/app/api/atharv/snapshot/route.ts; src/lib/agent/intel/*.

## 2. Backward-Compatible Contracts (must not break)
- API routes: /api/mercury/scan, /api/venus/analyze, /api/paper-trading/*, /api/atharv/snapshot, /api/backtest/run.
- DB tables: stock_daily_ohlcv, paper_order, paper_trade_history, paper_holding, paper_trading_account, backtest_run, backtest_trade.
- Local-first cache: localStorage/incremental sync (useSseTicks, LiveMarketProvider).

## 3. Proposed Additive Modules (no destructive rewrites)
- agent/ceo/ (ATHARV orchestrator)
- agent/scanner/, agent/live-monitor/, agent/news-macro/, agent/technical/, agent/probability/, agent/healing/, agent/risk/, agent/paper-exec/, agent/journal/, agent/performance/
- Shared envelope type + idempotency key + state machine + queue (additive, wraps existing).

## 4. Invariants Preserved
- REAL_BROKER_EXECUTION=false by default.
- Append-only trade journal.
- Data provenance tags.
- Risk Agent veto.

No production code changed in this phase.