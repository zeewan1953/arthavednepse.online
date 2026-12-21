# Shadow wiring & UI panel diff summary

## Shadow profiles (src/lib/shadow/profiles.ts)
- Added MERCURY_SMC_READY_SHADOW (opt-in, shadow-only) alongside MERCURY_LIQ_BE12_FEEBUF_SHADOW (control, untouched).
- SHADOW_PROFILES length now 2.
- REAL_BROKER_EXECUTION = false (unchanged).

## Telemetry (src/lib/shadow/telemetry.ts)
- buildShadowTelemetryRow accepts optional profileId; validates against known profiles; defaults to control profile (backward compatible).
- shadow_only = true always.

## UI (src/components/cosmic/ReadyAlertRadar.tsx, MarketScanBoard.tsx, ExecutiveConclusionPanel.tsx, MercurySignalsPanel.tsx, src/app/mercury/page.tsx)
- New Ready Alert Radar panel: state, distance to zone, trigger price, invalidation price, lead-time, factor badges, score.
- Daily vs Intraday metrics: Win Rate %, fee-adjusted PF, sample counter n/30, gate status.
- Market Scan Board: symbol, LTP, %change, active signals X/9, readiness score, gate, WR/PF (n/a until validated), N/30, quick filters (all/signals/ready_alerts/sector/mean_score), drill-down modal.
- Executive Conclusion panel: WR, fee-adjusted PF, expectancy, DD, drawdown-breaker, sector-concentration, sample-adequacy, hard KEEP_BLOCKED badge.
- Market-closed cache: last scan saved to localStorage and shown with a cached badge.
- Preserves local-first caching; no blank loading screens (graceful fallback); no third-party pop-ups.

## Scoring / state fix
- READY_ALERT now requires proximity + deceleration + weighted score >= gate (75, or 82 with drawdown breaker).
- Removed the earlier 242 false READY_ALERT labels (they scored below 60).
- Strict gate currently yields 0 confirmed ready alerts on daily bars; no promotion and no win-rate claim.

## Default lane isolation
- LIVE_GUARDED default rules unchanged.
- DB/API/SSE/WebSockets unchanged.
- Source DBs (chart.db, historical_market.db) untouched (read-only).
- No auto-execution on READY_ALERT; confirmation required.
