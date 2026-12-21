# Deep Research — Strategy Families and Exits (NEPSE daily)

Generated 2026-12-19T23:08:39.890Z. Real costs: brokerage, SEBON, DP, CGT 7.5%, slippage 0.1%/side, next-open fill, SL-first. Read-only.

Configs tested: 80. Valid N>=100: 70. Configs with WR>=70%, PF>1.2, OOS N>=50: 0.

## 1. Top by full-history win rate
| Strategy | Exit | Full N / WR / PF | OOS N / WR / PF |
| --- | --- | --- | --- |
| squeeze_break | r05 | 398 / 60.05% / 0.33 | 131 / 54.2% / 0.23 |
| momentum10 | r05 | 14869 / 59.29% / 0.15 | 2382 / 49.92% / 0.19 |
| momentum10 | partial | 14869 / 58.65% / 0.22 | 2382 / 48.32% / 0.25 |
| momentum10 | partial_trail | 14869 / 58.09% / 0.33 | 2382 / 47.06% / 0.28 |
| inside_break | r05 | 3719 / 57.95% / 0.3 | 1113 / 50.13% / 0.19 |
| squeeze_break | partial | 398 / 56.78% / 0.49 | 131 / 46.56% / 0.29 |
| momentum10 | p07 | 14869 / 55.54% / 0.22 | 2382 / 46.43% / 0.26 |
| squeeze_break | partial_trail | 398 / 55.53% / 0.73 | 131 / 42.75% / 0.29 |
| squeeze_break | p07 | 398 / 55.53% / 0.46 | 131 / 51.15% / 0.35 |
| inside_break | partial | 3719 / 55.26% / 0.41 | 1113 / 44.83% / 0.23 |
| squeeze_break | r075 | 398 / 54.77% / 0.48 | 131 / 51.91% / 0.37 |
| momentum10 | r075 | 14869 / 54.63% / 0.23 | 2382 / 45.42% / 0.28 |

## 2. Top by full-history PF
| Strategy | Exit | Full N / WR / PF / DD | OOS N / WR / PF |
| --- | --- | --- | --- |
| squeeze_break | trail | 398 / 31.66% / 0.94 / 48.43% | 131 / 24.43% / 0.37 |
| inside_break | trail | 3719 / 31.78% / 0.81 / 217.25% | 1113 / 22.28% / 0.34 |
| squeeze_break | r3 | 398 / 30.65% / 0.79 / 74.27% | 131 / 25.19% / 0.48 |
| inside_break | r3 | 3719 / 29.63% / 0.75 / 393.26% | 1113 / 20.4% / 0.38 |
| squeeze_break | r2 | 398 / 35.93% / 0.74 / 79.82% | 131 / 30.53% / 0.54 |
| squeeze_break | partial_trail | 398 / 55.53% / 0.73 / 59.18% | 131 / 42.75% / 0.29 |
| pullback_sma20 | trail | 11704 / 29.09% / 0.72 / 475.46% | 5038 / 24.02% / 0.42 |
| inside_break | r2 | 3719 / 34.55% / 0.66 / 635.12% | 1113 / 25.16% / 0.38 |
| pullback_sma20 | r3 | 11704 / 29.55% / 0.62 / 1495.14% | 5038 / 25.25% / 0.42 |
| trend_pullback_rsi | trail | 8320 / 26.53% / 0.61 / 1150.69% | 2775 / 23.03% / 0.41 |
| momentum10 | trail | 14869 / 36.93% / 0.6 / 423.45% | 2382 / 24.35% / 0.41 |
| rsi_reversal | r3 | 4266 / 26.58% / 0.57 / 1314.76% | 1622 / 21.45% / 0.44 |

## 3. What the data says

No config reaches WR>=70% with PF>1.2 and OOS N>=50. A 70% win rate is not supported by this daily NEPSE sample.

## 4. Verdict

KEEP_BLOCKED / SHADOW_ONLY. No live gate change. REAL_BROKER_EXECUTION = false.

## 5. Limits

- Daily bars only. No intraday. No event data. No fundamentals in the sweep.
- Multiple testing: 24 configs; treat the best as in-sample until OOS walk-forward confirms.