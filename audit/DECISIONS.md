# AXION Decisions Log

- 2026-12-20: Paper/shadow only; REAL_BROKER_EXECUTION=false; no live-gate changes; no auto-promotion.
- chart.db and historical_market.db treated read-only; no fabricated 1m bars.
- Null renders as "—" in UI; empty states instead of mock data.
- audit/ACCEPTANCE_GATE.md not edited; no parameter tuning to pass gate.
- NEPSE: 15% stock circuit, 5%/8% index breaker, T+2, long-only, lower-circuit lock.
- Vendor/source names never in UI; tick-rule figures labelled (est.).
- Scrapers/cron hit NEPSE sources on VPS only, never Vercel.
- Mobile app: none separate; responsive web UI is the app, same /api/axion endpoints.
- Phase scope: Phases 0,1,3,5,8 substantially delivered; Phases 2,4,6,7 partially delivered due to session budget; remaining work documented in FINAL_REPORT.
- Paper reset requires RESET_PAPER=true and a verified backup; script refuses otherwise.
- Unverified cost constants (brokerage tiers, SEBON, DP, slippage, CGT) flagged in DAILY_DIAGNOSTIC.

- 2026-12-20 (AXION v2): Implemented core scanner2 modules (types, indicators, universe, regime, setups, scoring, ranking, risk, exit, broker), scan orchestrator, DB migration, /api/axion/scan, /api/cron/axion-scan, /scanner page. Deferred: corporate-action adjustment, intraday refresh job, full entry/exit automation wiring to paper tables, reset of legacy paper data, walk-forward backtest report, additional UI pages (positions/trades/performance/audit), Nepali label toggle, exposure-limit tracking across positions. Recorded as deferred due to session budget.
