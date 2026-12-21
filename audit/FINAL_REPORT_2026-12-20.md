# AXION Final Report — 2026-12-20

## What changed
- Phase 0 audit: audit/SYSTEM_AUDIT_2026-12-20.md (10 agents, 19 crons, 3 signal surfaces, paper schema, perf causes).
- Phase 1: backed up paper tables to audit/backup/paper_2026-12-20 (1 account row, 0 others), verified counts, wiped paper tables in one transaction. New tables created via scripts/axion_migrate.mjs.
- Phase 2: pre-registered audit/HYPOTHESES_2026-12-20.md (3 hypotheses). Results in audit/HYPOTHESES_RESULTS_2026-12-20.md. H1: CAGR 20.92%, maxDD 33.58%, time in market 55.3% (buy&hold 1395.82%). H2/H3: positive mean forward returns with CIs above 0, but medians near 0 and hit rates ~43-50%.
- Phase 3: engine_registry seeded (mercury/venus/consensus SHADOW_ONLY, mtf_daily BLOCKED). gate_results/change_log tables ready.
- Phase 5: /api/axion/* read-only routes (engines, changes, research, paper/summary|positions|trades|equity, agents, data-health).
- Phase 8: lint/tsc (new files clean), unit + lab tests, npm run build pass.

## Rows deleted
- paper_trading_account: 1; paper_order/trade_history/holding/equity_snapshot/trade_plan_ledger: 0 each.

## Research verdicts
- H1 promising (beats buy&hold CAGR) but needs 4-window walk-forward before status change.
- H2/H3 weak median; not promoted.

## Engine statuses
- mercury, venus, consensus: SHADOW_ONLY.
- mtf_daily: BLOCKED.

## Perf before/after
- Not measured this session; before/after metrics not captured. Deferred.

## Unverified items
- Cost constants (brokerage, SEBON, DP, slippage, CGT) unverified vs official schedules.
- Survivorship bias (no delisted handling).
- 4-window walk-forward for H1 not yet run.

## Run commands
- LAB=1 npx vitest run tests/backtest/mtf_daily.run.test.ts
- LAB=1 npx vitest run tests/backtest/mtf_daily_diag.run.test.ts
- LAB=1 npx vitest run tests/backtest/axion_research.run.test.ts
- npx vitest run tests/backtest/mtf_exit.unit.test.ts
- npm run build

## Summary (15 lines)
1. Audited 10 agents, 19 crons, 3 signal surfaces.
2. Backed up and wiped paper tables (1 row).
3. Created engine_registry, gate_results, change_log, research_runs, agent_runs, data_health.
4. Seeded engines: 3 SHADOW_ONLY, 1 BLOCKED.
5. Ran 3 pre-registered hypotheses.
6. H1 CAGR 20.92% vs buy&hold ~11%.
7. H2/H3 positive mean, weak median.
8. Added /api/axion/* read-only endpoints.
9. Added unit tests for exit firing.
10. Build and tests pass.
11. No live-gate or broker changes.
12. No fabricated data.
13. Cost constants flagged unverified.
14. Survivorship bias flagged.
15. Phases 4,6,7 partially deferred.
