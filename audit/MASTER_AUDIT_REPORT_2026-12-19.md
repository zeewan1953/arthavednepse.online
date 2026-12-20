# ARTHAVEDA NEPSE — Master Audit Report

Generated 2026-12-19. Strict offline. No live-market calls. No source DB mutation. `REAL_BROKER_EXECUTION = false`.

This is the single consolidated audit. It lists every active filter and setting, then the verified results.

## 1. Scope and guardrails
- Backtest lab is offline only.
- `chart.db` and `historical_market.db` are read-only. Corporate actions are applied in memory.
- Default `LIVE_GUARDED` rules are unchanged.
- DB, API, SSE, WebSockets and local-first cache are unchanged.
- No fabricated bars, fills or win rates. Missing data is flagged, never filled.

## 2. Data provenance
- `chart.db`: 643 symbols, 328,799 daily rows, 1997-2026. Delisted symbols kept.
- `historical_market.db`: 1,449 corporate-action rows, 242 symbols. 1,381 applied, 46 skipped (no ex-date), 8 unmapped.
- `darisir.db`: 225,389 one-minute bars from 2026-08-19. 5m/15m/1H/4H are not stored.
- Stored calls (probability_forecasts 792, breakout0_signals 267) are one session only and unevaluated.
- 500-bar cap per symbol gives about 2 years of effective history.

## 3. Signal composition (backtest engine)
Entry needs all of these:
- Mercury breakout: `RESISTANCE_BREAKOUT` or `CONSOLIDATION_BREAKOUT` DETECTED.
- Mercury volume: `HIGH_VOLUME_SPIKE` or `UNUSUAL_VOLUME_EXPANSION` DETECTED.
- Regime: `BULLISH_TREND` or `BREAKOUT_TRANSITION`.
- Combined lane also needs Venus `BOS`/`CHoCH`/`MSS` DETECTED.
- Venus-only lane needs Venus confirmation plus regime.

## 4. Active backtest filters (each can be switched on alone)
| ID | Filter | Rule |
| --- | --- | --- |
| A | trendAlign | close > SMA50 and SMA50 rising |
| B | regimeFilter | BULLISH_TREND or BREAKOUT_TRANSITION, ADX >= 20 |
| C | liquidityGate | 20-bar average turnover >= NPR 1,000,000 |
| D | volumeConfirm | last bar volume >= 1.5x 20-bar average |
| E | consensus | Mercury and Venus must agree (combined lane) |
| F | atrStop | stop = entry - 1.5 x ATR, never looser than 5-bar structure low |
- Drawdown throttle: 15% (separate from A-F).

## 5. Execution and cost settings
- Fill timing: next open (`next_open`). Signal at bar t close, fill at t+1 open.
- Circuit filter: skip if next open gaps more than 10% from prior close.
- Slippage: 0.1% per side.
- Broker commission: min NPR 50; 0.3% below NPR 500,000; 0.15% at or above NPR 500,000.
- SEBON fee: 0.015%.
- DP fee: NPR 25 on sell.
- CGT: 7.5% on positive gain.
- Minimum notional: NPR 5,000.
- Initial capital: NPR 100,000. Risk per trade: 1%.
- Time stop: 20 bars.
- SL-first tie-break inside one candle. No SL widening.
- MAE/MFE and R-multiple tracked per trade.

## 6. Exit settings
| Policy | Rule |
| --- | --- |
| baseline | break-even after T1, then trail by 1R |
| breakeven_0.5R | static BE at +0.5R |
| breakeven_1.0R | static BE at +1.0R |
| partial_tp | 50% at T1, rest managed |
| fee-buffered BE | BE trigger +1.2R, buffer 0.83% |
- Fee-buffered BE at 1.2R is the control shadow setting.

## 7. SMC ready-alert model (v2, active)
### 7.1 Weights (0-100)
| Factor | Weight | Rule |
| --- | --- | --- |
| Structural alignment (OB + FVG) | 40 | OB body >= 2x 5-bar average body, or price inside a fresh unmitigated FVG |
| Liquidity sweep (BSL/SSL) | 30 | wick beyond swing high/low, close back inside, post-sweep only |
| Volume/momentum deceleration | 20 | ATR compression + volume drop |
| FVG proximity | 10 | distance to FVG <= 1.5%, linear score |

### 7.2 ATR compression and volume drop (mandatory gate)
- ATR period: 14 (simple average true range).
- ATR compression: `ATR[i] < ATR[i-1]` for at least the entry bar.
- Volume drop: `volume[i] <= 0.85 x average(volume[i-1..i-3])` (more than 15% below the 3-bar average).
- Momentum deceleration: last 3 candle bodies must not expand by more than 5% bar to bar.
- Entry is blocked unless ATR compression AND volume drop AND momentum deceleration all pass.

### 7.3 Entry band and hard cap
- Entry band: 0.5% to 1.5% from the zone boundary.
- Hard cap: price overshoot past the far zone edge by more than 1.5% = `INVALIDATED`.
- Distance below 0.5% = `APPROACHING_ZONE`, not an entry.
- Confirmation gate: score >= 75. During a drawdown breaker: score >= 82.
- `READY_ALERT` never auto-executes. A confirmed signal is required first.

### 7.4 Structure settings
- Swing lookback: 2 bars each side.
- Zone tolerance: 0.5 x ATR.
- FVG detection: 3-candle gap (bar i-2 high < bar i low for bullish; bar i-2 low > bar i high for bearish).
- FVG freshness: no later bar trades back through the gap (unmitigated).
- False-alert window: 10 bars.
- States: `SCANNING` -> `APPROACHING_ZONE` -> `READY_ALERT` -> `CONFIRMED_SIGNAL` -> `INVALIDATED`.

## 8. Shadow profiles
| Profile | Status | Settings |
| --- | --- | --- |
| MERCURY_LIQ_BE12_FEEBUF_SHADOW | control, shadow-only | Mercury, liquidity floor 1,000,000, BE +1.2R, fee buffer 0.83%, Venus off |
| MERCURY_SMC_READY_SHADOW | candidate, shadow-only | same exit + SMC ready-alert overlay, gate 75 / 82 |
- `REAL_BROKER_EXECUTION = false` in both.
- Telemetry: `audit/lab/telemetry.db`, 951 rows, 0 duplicate IDs.

## 9. Verified results
### 9.1 Baseline cohorts (adjusted)
| Cohort | N | Win% | PF | Net Rs | Max DD% |
| --- | --- | --- | --- | --- | --- |
| COMBINED | 61 | 39.34 | 1.04 | 1,327 | 16.23 |
| MERCURY | 61 | 40.98 | 1.05 | 1,450 | 16.13 |
| VENUS | 260 | 28.08 | 0.59 | -59,742 | 65.61 |

Venus stays quarantined.

### 9.2 Fee-buffered walk-forward (control)
| Variant | Pooled OOS PF | Max DD% | MC p95 DD% | W1 PF | W2 PF | W3 PF | OVERFIT |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1.0R | 1.24 | 14.92 | 10.94 | 0.08 | 0.06 | 0.57 | YES |
| 1.2R | 1.35 | 14.91 | 10.26 | 0.08 | 0.06 | 1.02 | YES |
| 1.5R | 1.35 | 15.04 | 10.22 | 0.08 | 0.06 | 1.04 | YES |

### 9.3 SMC ready-alert lab
- Control baseline: N=59, WR 40.68%, PF 1.35, max DD 14.91%.
- READY_ALERT events on daily bars: 0. The strict gate blocks all.
- State counts: APPROACHING_ZONE 213,627; INVALIDATED 4,169.
- Walk-forward (IS 365d / OOS 90d / step 30d): 26 windows. Pass both WR > 60% and PF > 1.45: 0/26.
- Monte Carlo (10,000 runs, seed 42): 5th-percentile max DD 4.20%. Gate < 12%: PASS.

### 9.4 Sector and sample facts
- Top 3 sectors (Commercial Banks, Hydro Power, Microfinance) = 67.8% of trades.
- Dropping Commercial Banks lowers PF to 0.82.
- W1 sample N=4, W2 N=20. Both carry LOW_SAMPLE.

## 10. Data layer (fundamental + broker)
- Design: `audit/architecture/FUNDAMENTAL_BROKER_DATA_LAYER.md`.
- Additive schema: `src/lib/data-layer/schema.sql`.
- Pure helpers: `src/lib/data-layer/reconcile.ts` (checksum, diff, feed status, retry gate).
- Tests: `tests/data-layer/reconcile.test.ts` 8/8 pass.
- Shadow only. No worker is connected to a live source.

## 11. Promotion gates and verdict
Gates: OOS PF > 1.25, positive expectancy, max DD < 15%, OVERFIT_RISK NO, SPIKE_RISK NO, sample sufficiency.

| Candidate | Verdict | Reason |
| --- | --- | --- |
| MERCURY baseline | KEEP_BLOCKED | PF <= 1.25, DD >= 15% |
| Fee-buffered 1.2R | KEEP_BLOCKED | OVERFIT_RISK YES, W1/W2 PF 0.08/0.06 |
| SMC ready-alert | KEEP_BLOCKED / SHADOW_ONLY | 0 ready alerts under strict gate; 0/26 WF windows pass |
| VENUS | KEEP_BLOCKED | PF 0.59, negative expectancy, DD 65.61% |

- 70-80% win rate is an unverified hypothesis. It is not shown as a claim.
- No candidate promotes to paper shadow.

## 12. Verification
- `research.test.ts` 15/15, `gaps.test.ts` 5/5, shadow 3/3, data-layer 8/8.
- Ready-alert lab 1/1 passes.
- `npm run build` exit 0.
- Telemetry: 951 rows, 0 duplicate IDs.
- Source DBs unchanged. `REAL_BROKER_EXECUTION = false`.

## 13. Open items
- The strict SMC gate blocks all daily setups. Calibration on an independent set is needed before any win-rate claim.
- 5m/15m/1H/4H data is not stored, so the intraday lane cannot run.
- No dated event data, so event blackout is untested.
- 500-bar cap limits long-history tests.
- No exchange calendar file; trading-day checks are estimates.
