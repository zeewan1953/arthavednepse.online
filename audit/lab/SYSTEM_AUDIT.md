# ARTHAVEDA NEPSE — System Audit (Engine + Backend + Frontend)

Generated 2026-12-19. Read-only inventory and verification.

## 1. Build and test status
- npm run build: exit 0 (last run 2026-12-19).
- Unit tests: research.test.ts 15/15, gaps.test.ts 5/5, shadow/profile.test.ts 3/3 pass.
- Backtest lab tests: bonus_adjusted, confluence, feebuf_walkforward, w1w2_diagnostic all pass.
- REAL_BROKER_EXECUTION = false (src/lib/shadow/profiles.ts and codebase).

## 2. Engine modules (src/lib)
- 111 modules. Core: backtest (engine, exit, attribution, ablation, walkforward, param_sweep, corporateActions, drawdown), mercury, venus, regime, risk/trade, paper-trading/matcher.
- Backtest engine: anti-lookahead next-open fill, SL-first, NEPSE costs, MAE/MFE, filters A-F, drawdown throttle, sector cap, exit policies.
- Corporate actions: in-memory backward adjustment (1381/1449 applied). Source DBs untouched.

## 3. Backend (src/app/api)
- 209 API route files. Areas: auth, broker, chart/udf, market, signals, paper-trading, portfolio, probability, trade-plan, websocket/SSE.
- DB: SQLite via @libsql/client (chart.db, historical_market.db, darisir.db, audit_local.db). App DB not mutated by backtest labs.
- Auth: Supabase/Google OAuth present (auth-server, session-token).

## 4. Frontend (src/app)
- 56 page routes. Areas: dashboard, chart, market, signals, portfolio, trade-plan, venus, broker, watchlist, admin/settings.
- Components: 100+ in src/components. UI uses Tailwind, Next.js App Router.

## 5. Known risks / open items
- 500-bar cap per symbol (~2 years effective history) limits long-term claims.
- Higher timeframes (5m/15m/1H/4H) not stored; only D and 1m.
- Stored historical calls unevaluable (single session).
- No exchange calendar file; gap counts are estimates.
- Corporate-action adjustment skips 46 rows without ex-date (logged as MISSING_DATA).
- Venus structural drag (PF 0.59, DD 65.61%) — quarantined.
- Walk-forward OVERFIT_RISK YES on all candidates; no promotion.

## 6. Audit artifacts
- audit/lab/: FULL_AUDIT.md, BONUS_ADJUSTED.md, CONFLUENCE_LAB.md, FEEBUF_WALKFORWARD.md, W1W2_DIAGNOSTIC.md, SHADOW_PROFILE.md, SYSTEM_AUDIT.md, plus summary JSONs and telemetry.db.
- audit/: phase0, phase1, perf, agents, forensic, quant reports.

## 7. Recommendation
- Keep LIVE_GUARDED active with caps and kill switch. No auto-promotion while OOS PF < 1.25.
- Prioritize: corporate-action completeness, longer history (remove 500-bar cap), higher-TF storage, dated event data for Agent 03, calibrated probabilities for confusion-matrix completeness.
- REAL_BROKER_EXECUTION stays false.
