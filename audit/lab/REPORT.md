# Accuracy Lab Report

Generated: 2026-12-19T19:45:54.835Z

## 1. Dataset and anti-bias verification

- Source: `D:\nepse\Action_Nepse_Backup\data\audit_local.db` (read-only local snapshot).
- Symbols tested: 397. Train: 2024-12-18 to 2026-01-29. Test: 2026-02-01 to 2026-12-18.
- Candles loaded: 148994. Trading days: 455. Duplicate candles: 0.
- Excluded for short history (<60 bars): 107 symbols.
- Corporate-action adjustment data present: NO (UNADJUSTED_DATA).
- Missing-bar count: NOT_COMPUTABLE (no NEPSE trading calendar in snapshot).
- Starting capital: NPR 100,000. Risk per trade: 1% of current equity.
- Minimum position notional: NPR 5,000 (rejected: 67). This stops NPR 50 minimum brokerage from dominating tiny positions.
- Fill rule: signal at bar t close, fill at bar t+1 open. No same-bar fill.
- Costs: SEBON 0.015%, broker 0.3% (min NPR 50), DP NPR 25 on sell, slippage 0.1% per side, CGT 7.5% on positive realized gain.
- Intra-bar tie-break: stop first when stop and target touch the same candle. Ambiguous candles: 2.
- Circuit filter: entries skipped when next open gaps more than 10% from signal close.
- Corporate actions: NOT adjusted at fill level (UNADJUSTED_DATA risk). Delisted symbols: not present in the snapshot.
- Higher timeframes: only daily candles exist in this snapshot. 4H/1H/15m/5m = UNAVAILABLE.
- Runtime: 16.6s for 8 engine runs.

## 2. Baseline attribution (combined, train)

- Trades: 62. Win rate: 27.42%. PF: 0.35. Net: NPR -20280.78.
- Expectancy: NPR -327.11/trade (-0.5088R). Max DD: 20.3%.
- Avg MAE: 0.773R. Avg MFE: 0.789R.
- Fee drag: 21.3% of gross move. Slippage drag: 3.95%.

Stop-outs that went favourable first (new engine tracks MAE/MFE):

Losing stop-outs: 34. Reached +0.25R first: 16 (47.1%). Reached +0.5R first: 12. Reached +1R first: 9. Average MFE 0.4R against average MAE 1.035R.

Top 5 loss causes (net rupee loss):

| Cause | N | Net ₹ | Share % |
| --- | --- | --- | --- |
| SL_HIT @ BULLISH_TREND | 32 | -25489.8 | 81.59 |
| TIME_STOP @ BULLISH_TREND | 9 | -3169.18 | 10.14 |
| SL_HIT @ BREAKOUT_TRANSITION | 2 | -2228.5 | 7.13 |
| TIME_STOP @ BREAKOUT_TRANSITION | 2 | -353.84 | 1.13 |

Exit reasons:

| Exit | N | Win % | PF | Exp ₹ | Avg MFE R | Avg MAE R | Net ₹ |
| --- | --- | --- | --- | --- | --- | --- | --- |
| SL_HIT | 38 | 10.53 | 0.02 | -714.12 | 0.533 | 0.959 | -27136.58 |
| TIME_STOP | 23 | 52.17 | 2.35 | 206.36 | 1.085 | 0.506 | 4746.22 |
| TP_HIT | 1 | 100 | n/a | 2109.58 | 3.702 | -0.171 | 2109.58 |

Sector segmentation:

| Sector | N | Win % | PF | Exp ₹ | Net ₹ |
| --- | --- | --- | --- | --- | --- |
| MISSING_TELEMETRY | 62 | 27.42 | 0.35 | -327.11 | -20280.78 |

Worst 5 symbols by net P&L:

| Symbol | N | Win % | PF | Net ₹ | Flags |
| --- | --- | --- | --- | --- | --- |
| SIGS2 | 1 | 0 | 0 | -1978.97 | LOW_SAMPLE |
| SEF | 1 | 0 | 0 | -1596.45 | LOW_SAMPLE |
| CIZBD90 | 2 | 0 | 0 | -1485.98 | LOW_SAMPLE |
| EBL | 3 | 33.33 | 0.03 | -1421.95 | LOW_SAMPLE |
| HLI | 1 | 0 | 0 | -1338.58 | LOW_SAMPLE |

Liquidity tiers:

| Tier | N | Win % | PF | Net ₹ |
| --- | --- | --- | --- | --- |
| HIGH | 30 | 30 | 0.43 | -9666.35 |
| LOW | 26 | 26.92 | 0.43 | -4616.98 |
| MID | 6 | 16.67 | 0.03 | -5997.45 |

Regime cells:

| Regime | N | Win % | PF | Net ₹ |
| --- | --- | --- | --- | --- |
| BULLISH_TREND | 58 | 29.31 | 0.38 | -17698.44 |
| BREAKOUT_TRANSITION | 4 | 0 | 0 | -2582.34 |

Venus-only baseline:

- Trades: 129. Win rate: 22.48%. PF: 0.32. Net: NPR -31073.

## 3. Ablation (train, one filter at a time)

| Variant | N | Win % | PF | Expectancy ₹ | Exp R | Max DD % | Fee drag % | Slip drag % | Net ₹ | Δ Net ₹ | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Baseline | 62 | 27.42 | 0.35 | -327.11 | -0.5088 | 20.3 | 21.3 | 3.95 | -20280.78 | 0 | BASELINE |
| 4 Higher-TF trend confluence | 61 | 26.23 | 0.33 | -348.12 | -0.4982 | 20.86 | 21.11 | 3.92 | -21235.43 | -954.65 | REJECT_NO_IMPROVEMENT |
| B Regime + ADX>=20 (extra) | 61 | 31.15 | 0.32 | -353.4 | -0.5208 | 21.75 | 21.44 | 4.25 | -21557.36 | -1276.58 | REJECT_NO_IMPROVEMENT |
| 2 Agent 01 liquidity floor | 42 | 30.95 | 0.34 | -426.47 | -0.5119 | 18.15 | 16.52 | 3.12 | -17911.69 | 2369.09 | REJECT_NO_IMPROVEMENT |
| 5 ATR/structure SL buffer | 55 | 25.45 | 0.26 | -596.43 | -0.9113 | 31.99 | 17.57 | 4.6 | -32803.86 | -12523.08 | REJECT_NO_IMPROVEMENT |
| F Volume expansion (extra) | 60 | 25 | 0.29 | -364.24 | -0.5939 | 21.48 | 22.55 | 4.18 | -21854.66 | -1573.88 | REJECT_NO_IMPROVEMENT |
| 7 Agent 07 DD circuit breaker | 68 | 25 | 0.3 | -272.62 | -0.4615 | 18.21 | 28.13 | 4.54 | -18537.93 | 1742.85 | REJECT_NO_IMPROVEMENT |

Agent 03 event-risk blackout: NOT_RUN. Evidence: company_news rows = 0, ipo_issues rows = 0. There is no event timestamp dataset in this snapshot, so any result would be invented.

Venus cohort with consensus filter:

| Variant | N | Win % | PF | Expectancy ₹ | Exp R | Max DD % | Fee drag % | Slip drag % | Net ₹ | Δ Net ₹ | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Baseline | 129 | 22.48 | 0.32 | -240.88 | -1.288 | 31.97 | 34.37 | 6.39 | -31073 | 0 | BASELINE |
| 6 Mercury+Venus consensus (Venus cohort) | 62 | 27.42 | 0.35 | -327.11 | -0.5088 | 20.3 | 21.3 | 3.95 | -20280.78 | 10792.22 | REJECT_NO_IMPROVEMENT |

## 4. Walk-forward and Monte Carlo

OVERFIT_RISK: YES.

| Window | IS PF | OOS PF | Overfit | Reasons |
| --- | --- | --- | --- | --- |
| W1 | 0.35 | 0.33 | no | OOS_LOW_SAMPLE |
| W2 | 0.36 | 1.05 | no | OOS_LOW_SAMPLE |
| W3 | 0.59 | 0 | YES | OOS_PF_BELOW_75PCT_OF_IS, OOS_WINRATE_DROP_GT_15PTS, OOS_LOW_SAMPLE |

Monte Carlo (1000 shuffles, seed 42): p50 max DD 21.02%, p95 max DD 23.31%, worst 25.49%, probability of ruin 0%. Total net P&L is -20280.78 in every shuffle (shuffling cannot change the sum).

Parameter stability (coarse neighbourhoods, not curve fitting):

| Parameter | Stable | Best value | Plateau |
| --- | --- | --- | --- |
| ATR stop multiplier | NO | 1.275 | none |
| ADX threshold | NO | 20 | none |

ATR sweep detail:

| ATR mult | N | Win % | PF | Exp ₹ | Max DD % |
| --- | --- | --- | --- | --- | --- |
| 1.275 | 75 | 22.67 | 0.32 | -434.68 | 33.24 |
| 1.5 | 55 | 25.45 | 0.26 | -596.43 | 31.99 |
| 1.725 | 69 | 26.09 | 0.31 | -465.01 | 32.43 |

ADX sweep detail:

| ADX min | N | Win % | PF | Exp ₹ | Max DD % |
| --- | --- | --- | --- | --- | --- |
| 17 | 64 | 26.56 | 0.29 | -384.24 | 24.74 |
| 20 | 61 | 31.15 | 0.32 | -353.4 | 21.75 |
| 23 | 55 | 29.09 | 0.34 | -374.7 | 20.8 |

## 5. Promotion check (out-of-sample)

Baseline OOS (no filter): n=46, win 17.39%, PF 0.16, expectancy ₹-434.3, max DD 19.06%.

Gates applied to baseline (no train candidate qualified) on OOS trades.

| Gate | Actual | Required | Pass |
| --- | --- | --- | --- |
| Profit factor > 1.25 | 0.16 | > 1.25 | NO |
| Positive expectancy | -434.3 | > 0 | NO |
| Max drawdown < 15% | 19.06 | < 15% | NO |
| Win rate > 50% or positive expectancy R | 17.39 | > 50% or R > 0 | NO |
| Minimum 30 trades | 46 | >= 30 | yes |

Decision: **REJECT_FOR_NOW** (failed: Profit factor > 1.25; Positive expectancy; Max drawdown < 15%; Win rate > 50% or positive expectancy R).

## 6. Warnings

- SECTOR_TELEMETRY_PARTIAL: sector missing for some symbols

## 7. Limitations

- Confusion matrix TN/FN are not computable: the engines do not emit a calibrated probability, so there is no labelled no-trade set. TP/FP map to wins/losses only.
- Event blackout (Filter G) was not tested: no historical event timestamp dataset in the snapshot.
- T+2 settlement, position limits and corporate-action price adjustment at fill are not modelled. CGT is 7.5% flat; the 365-day 5% rate is not modelled.
- Walk-forward windows are anchored on trade density, not on a formal combinatorial purged CV.

## 8. Ranked recommendation

No variant passed a promotion gate. These are ranked next experiments, not promoted settings.

1. 2 Agent 01 liquidity floor: net change ₹2369.09, DD change -2.15 pts, expectancy ₹-426.47. Evidence level: usable. Still net-negative, so keep as experiment only.
2. 7 Agent 07 DD circuit breaker: net change ₹1742.85, DD change -2.09 pts, expectancy ₹-272.62. Evidence level: usable. Still net-negative, so keep as experiment only.
3. 4 Higher-TF trend confluence: net change ₹-954.65, DD change 0.56 pts, expectancy ₹-348.12. Evidence level: usable. Still net-negative, so keep as experiment only.
4. B Regime + ADX>=20 (extra): net change ₹-1276.58, DD change 1.45 pts, expectancy ₹-353.4. Evidence level: usable. Still net-negative, so keep as experiment only.
5. F Volume expansion (extra): net change ₹-1573.88, DD change 1.18 pts, expectancy ₹-364.24. Evidence level: usable. Still net-negative, so keep as experiment only.
6. 5 ATR/structure SL buffer: net change ₹-12523.08, DD change 11.69 pts, expectancy ₹-596.43. Evidence level: usable. Still net-negative, so keep as experiment only.

Root causes from the attribution (ranked by rupee loss):

1. Stop placement sits inside normal noise. Stop-outs average MAE 0.96R and MFE 0.53R: price often moves in favour before the stop. The structure-low stop gives almost no room.
2. Time exits work in this sample. EXPIRED trades have PF 2.35 versus 0.02 for stop-outs. The 20-bar time exit captures what the fixed stop gives back.
3. Costs are material: fees take about 21% of the gross move, slippage about 4%.
4. Results do not hold out of sample: OOS baseline PF 0.16 and win rate 17.4%.

Next single-variable tests, in priority order: (a) entry on a pullback limit instead of the next open, (b) partial exit at T1 plus breakeven trail, (c) 10-bar versus 20-bar time stop, (d) HIGH_VOLATILITY exclusion, (e) liquidity gate with retuned risk. Test each on train, then confirm on test.

70-80% win rate remains a hypothesis. On this data the current signal set is net-negative after costs, and no single filter moved it to positive expectancy.

Raw data: `audit/lab/summary.json`, `raw_baseline_train.json`, `raw_venus_train.json`, `raw_baseline_test.json`.