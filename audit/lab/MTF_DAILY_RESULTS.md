# AXION MTF Daily Lab Results

Generated 2026-12-20T00:55:33.526Z. Period 2012-01-02 to 2026-12-11. Trading days: 2775. Symbols: 459.

## Best config
| Config | N | WR% | PF | DD% | Net | Signals/week |
| --- | --- | --- | --- | --- | --- | --- |
| loose50_rsi2_cap2.5_notrail | 197 | 49.75 | 0.4 | 71.86 | -72201.55 | 0.35 |

## Walk-forward
| W | From | To | N | WR% | PF |
| --- | --- | --- | --- | --- | --- |
| 1 | 2012-01-02 | 2015-10-29 | 0 | 0 | 0 |
| 2 | 2015-11-02 | 2019-07-09 | 25 | 36 | 0.23 |
| 3 | 2019-07-10 | 2023-04-17 | 128 | 50 | 0.47 |
| 4 | 2023-04-18 | 2026-12-11 | 44 | 56.82 | 0.34 |

## Holdout
In-sample best: regime_off_diag_rsi2_cap2.5_notrail (N=281, WR=50.53%, PF=0.41). OOS last 20%: N=120, WR=53.33%, PF=0.34, DD=44.2%.

## Gate
N>=150: true | 5y: true | WR>=60: false | PF>=1.3: false | DD<=20: false | 3/4 WF PF>1.1: false

Verdict: FAIL -> KEEP_BLOCKED