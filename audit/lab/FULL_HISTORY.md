# Full Historical Call-Data Audit and Backtest

Generated 2026-12-20T02:20:17.384Z. Engine window 2020-01-01 to 2026-12-11. Capital NPR 100,000. Runtime 72.1s.

## 1. Inventory

| Dataset | Rows | Symbols | Date range (NPT; UTC = NPT-5:45) | Provenance / flags |
| --- | --- | --- | --- | --- |
| chart.db ohlcv_daily (all) | 328799 | 643 | 1997-07-21 to 2026-12-11 | CACHED_NOT_LIVE / DELAYED 8d |
| Equity stocks used | 223875 | 358 | 2020-01-01 to 2026-12-11 | delisted kept: 0 |
| historical_market.db corporate_actions | 2313 | 236 | 2011-09-06 to 2026-12-11 | bonus rows: 1019; NOT applied to fills |
| chart.db probability_forecasts (calls) | 792 | 264 | 2026-12-11 | evaluated: 0 - UNEVALUABLE, no forward bars |
| chart.db breakout0_signals | 267 | 267 | 2026-12-11 | single session 2026-12-11, no replay |
| darisir.db intraday_candles | 225389 | 435 | 2026-08-19T05:15:00.000Z to 2026-12-11T09:14:00.000Z | 1m resampled from bars; 5m/15m/1H/4H not stored |

- Sessions in daily table: 5766. Duplicate candles: 0.
- Gap estimate: 47394 missing symbol-days across 149 symbols (union-calendar estimate, no exchange calendar file).
- Timeframes: D = stored (1997-2026). 1m = stored (2026-08-19 to 2026-12-11). 5m/15m/1H/4H = UNAVAILABLE as stored; resampling not run.
- Adjustment: bonus and dividend records exist but fills are UNADJUSTED_DATA. Circuit filter skips >10% gap entries.
- Calls: stored signal records exist for one session only and are unevaluated. Therefore the full backtest uses engine-generated calls over audited OHLCV. No call was fabricated.
- Paper replay: paper_order 0, paper_trade_history 0 -> AGENT_08 replay NOT_APPLICABLE (no fills).
- Sectors: chart.db symbols table supplies sector for each equity.

## 2. Full historical backtest

| Cohort | N | TP | FP | Win % | PF | Exp ₹ | Max DD % | Fee+Slip drag % | Net ₹ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| COMBINED (Agent 04) | 58 | 24 | 34 | 41.38 | 0.99 | -3.07 | 17.32 | 15.15 | -178.27 |
| MERCURY | 58 | 24 | 34 | 41.38 | 0.99 | -3.07 | 17.32 | 15.15 | -178.27 |
| VENUS | 277 | 70 | 207 | 25.27 | 0.56 | -239.93 | 71.15 | 23.8 | -66460.73 |

TN and FN are null: engines emit no calibrated win probability, so there is no labelled no-trade population.

## 3. Top loss causes and MAE/MFE

| Cause | N | Net ₹ | Share % |
| --- | --- | --- | --- |
| SL_HIT @ BULLISH_TREND | 23 | -25583.11 | 85.27 |
| TIME_STOP @ BULLISH_TREND | 10 | -3097.62 | 10.32 |
| SL_HIT @ BREAKOUT_TRANSITION | 1 | -1320.77 | 4.4 |

Losing stop-outs: 24. Reached +0.25R first: 13. +0.5R: 6. +1R: 3.
Average MFE 0.281R against average MAE 1.057R.

Regime cells:

| Regime | N | Win % | PF | Net ₹ |
| --- | --- | --- | --- | --- |
| BULLISH_TREND | 57 | 42.11 | 1.04 | 1142.5 |
| BREAKOUT_TRANSITION | 1 | 0 | 0.00 | -1320.77 |

Sector cells (top 8 by loss):

| Sector | N | Win % | Net ₹ | Flags |
| --- | --- | --- | --- | --- |
| Non Life Insurance | 5 | 20 | -3606.64 | LOW_SAMPLE |
| Others | 2 | 0 | -2366.67 | LOW_SAMPLE |
| Hotels And Tourism | 2 | 0 | -1332.01 | LOW_SAMPLE |
| Finance | 1 | 0 | -174.78 | LOW_SAMPLE |
| Investment | 1 | 0 | -156.7 | LOW_SAMPLE |
| Tradings | 1 | 100 | 28.6 | LOW_SAMPLE |
| Microfinance | 5 | 60 | 288.54 | LOW_SAMPLE |
| Life Insurance | 3 | 33.33 | 646.34 | LOW_SAMPLE |

## 4. Single-variable ablation and walk-forward

| Filter | N | Win % | PF | Exp ₹ | Max DD % | Fee drag % | Delta Net ₹ | Flag |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Baseline | 58 | 41.38 | 0.99 | -3.07 | 17.32 | 12.66 | 0 | ok |
| 1 Agent 01 liquidity floor | 57 | 42.11 | 1.03 | 14.82 | 17.68 | 12.46 | 1023.1 | ok |
| 3 Higher-TF trend confluence | 58 | 41.38 | 0.99 | -3.07 | 17.32 | 12.66 | 0 | ok |
| 4 ATR/structure SL buffer | 57 | 22.81 | 0.45 | -476.77 | 29.77 | 15.1 | -26997.82 | ok |
| 6 Agent 07 DD circuit breaker | 59 | 40.68 | 0.98 | -10.35 | 17.68 | 12.95 | -432.36 | ok |

| Venus cohort filter | N | Win % | PF | Exp ₹ | Max DD % | Delta Net ₹ |
| --- | --- | --- | --- | --- | --- | --- |
| Baseline | 277 | 25.27 | 0.56 | -239.93 | 71.15 | 0 |
| 5 Mercury+Venus consensus | 58 | 41.38 | 0.99 | -3.07 | 17.32 | 66282.46 |

Agent 03 event-risk blackout: NOT_RUN. company_news and ipo_issues have zero dated rows, so a blackout result would be fabricated.

OVERFIT_RISK: YES.

| Window | IS N | IS PF | OOS N | OOS PF | Overfit | Flags |
| --- | --- | --- | --- | --- | --- | --- |
| W1 | 14 | 19.74 | 1 | n/a | no | OOS_LOW_SAMPLE |
| W2 | 15 | 19.92 | 19 | 0.06 | YES | OOS_PF_BELOW_75PCT_OF_IS, OOS_WINRATE_DROP_GT_15PTS, OOS_LOW_SAMPLE |
| W3 | 19 | 0.08 | 15 | 0.21 | no | OOS_LOW_SAMPLE |

Monte Carlo: 1000 shuffles, p95 max DD 13.45%, worst 18.97%, ruin 0%.

## 5. Promotion gate and verdict

| Cohort | Verdict | Failed gates |
| --- | --- | --- |
| COMBINED | KEEP_BLOCKED | PF <= 1.25; expectancy <= 0; DD >= 15% |
| MERCURY | KEEP_BLOCKED | PF <= 1.25; expectancy <= 0; DD >= 15% |
| VENUS | KEEP_BLOCKED | PF <= 1.25; expectancy <= 0; DD >= 15% |

Every filter that reduced drawdown also kept expectancy negative. No candidate promotes.

## 6. Telemetry

Append-only rows written: 0. Table rows now: 1019. Location: `audit/lab/telemetry.db` (separate research DB; the app DB was not modified). Idempotent via deterministic id + INSERT OR IGNORE.

## 7. Limitations

- Prices are unadjusted for bonuses and splits. This is the largest known bias risk for pre-2020 data.
- The engine reads at most 500 daily bars per symbol, so the effective history is about 2 years even when the window starts in 2020.
- Stored calls cover one session only, so this is an engine-signal backtest, not a replay of historical issued calls.
- No exchange calendar file, so gap and session counts are estimates.
- 1m bars exist only from 2026-08-19. Higher timeframes are not stored.