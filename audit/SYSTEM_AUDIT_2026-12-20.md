# AXION System Audit — 2026-12-20

## 1. Backend agents (src/lib/agents/)
1. agent01Scanner (agent01Scanner.ts) — scans symbols for candidates; inputs symbols, prices, minTurnover; outputs ScanCandidate[].
2. agent02LiveMonitor — monitors symbols, alerts, position health; inputs symbols, prices; outputs LiveMonitorResult.
3. agent03NewsMacro — news/macro sentiment; inputs NewsEvent[]; outputs filtered events + classifyEvent.
4. agent04Technical — Mercury/Venus technical; inputs prices; uses scanMercury, analyzeVenus; outputs TechnicalResult.
5. agent05Probability — win-rate probability; inputs wins/total; outputs ProbabilityResult (overfit flag).
6. agent06Healing — data feed health; inputs bar counts, ts, duplicates; outputs HealingResult (OK/DEGRADED/FAILED).
7. agent07Risk — position sizing/risk; inputs equity, risk%, drawdown, prices; outputs size/decision.
8. agent08PaperExec — paper order execution; inputs order params; idempotent; outputs PaperExecResult.
9. agent09Journal — audit journal; appendJournal; outputs JournalEntry with hash.
10. agent10Performance — performance attribution; (see file).

## 2. Cron jobs (src/app/api/cron/)
19 routes: alert-evaluator, apify-import, auto-trader, auto-trader/tick, breakout-scan, broker-sync, collect, company-fundamentals, daily-archive, health-check, indicator-compute, intraday-eod, ipo-collect, live-sync, retention, scan-execute, signal-backtest, signal-snapshot, trade-monitor.

## 3. Three signal surfaces
- Mercury (src/lib/mercury/scanner.ts): momentum scanner; feeds paper trading via agent08PaperExec and UI /mercury.
- Venus (src/lib/venus/smc.ts): SMC structure; feeds /venus and consensus.
- Consensus (src/lib/consensus/*): combines Mercury+Venus; feeds paper + UI.
- Research engines: AXION MTF (src/lib/signals/mtfEngine.ts) — shadow only, BLOCKED.

## 4. Paper-trading schema
Tables: paper_trading_account, paper_order, paper_trade_history, paper_trade_plan. Plus algo_strategies, algo_strategy_positions. Endpoints: /api/trade-plan/*, /api/algo/*, /api/monitor/health, /api/risk/*.

## 5. Performance/leak causes (ranked)
1. Duplicate polling: many components use setInterval independently (LiveMarketProvider, DashboardClient, etc.).
2. 3D layer: TradingChart heavy, no lazy-load/dispose in some paths.
3. Slow endpoints: getCandlesFromDb 500-bar cap; full-universe scans.
4. Data loss on refresh: last-known snapshot not persisted in IndexedDB; hydrate from API only.
5. Per-component polling instead of shared stream.

## 6. UI surfaces
Web app (Next.js) responsive; no separate native app. Mobile = responsive web. Decision: responsive web is the app; same API for both.
