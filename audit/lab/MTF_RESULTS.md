# AXION MTF Lab Results

Generated 2026-12-20T00:30:13.790Z. Period 2026-08-19 to 2026-12-11. 1h days: 14. Symbols with 1h: 279. LOW_CONFIDENCE: 1h history is 14 trading days, not 2 years.

## Best config
| Config | N | WR% | PF | DD% | Net | Signals/week |
| --- | --- | --- | --- | --- | --- | --- |
| regime_off_diag_rsi2_cap2.5_trail | 6 | 33.33 | 0.38 | 2.24 | -2579.97 | 2.14 |

## Walk-forward
| W | From | To | N | WR% | PF |
| --- | --- | --- | --- | --- | --- |
| 1 | 2026-08-19 | 2026-08-21 | 0 | 0 | 0 |
| 2 | 2026-08-24 | 2026-11-19 | 0 | 0 | 0 |
| 3 | 2026-11-20 | 2026-11-30 | 4 | 25 | 0.52 |
| 4 | 2026-12-03 | 2026-12-11 | 2 | 50 | 0.07 |

## Holdout
In-sample best: regime_off_diag_rsi2_cap2.5_trail (N=4, WR=25%, PF=0.52). OOS last 3 days: N=2, WR=50%, PF=0.07, DD=1.32%.

## Gate
N>=150: false | WR>=60: false | PF>=1.3: false | DD<=20: true | 3/4 WF PF>1.1: false | 5y data: NO

Verdict: FAIL -> KEEP_BLOCKED