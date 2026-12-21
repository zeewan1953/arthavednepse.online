# Win-Rate Calibration (holdout)

Generated 2026-12-19T22:42:57.789Z. Holdout 2025-07-01 to 2026-12-11. Read-only. No threshold cut on live gates.

Variants tested: 64. Valid with N>=30: 38. Variants above 60% WR: 0.

## 1. Best win-rate variants (N>=30)

| A trend | B regime | C liq | D vol | E cons | Exit | N | WR% | PF | DD% |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| false | false | false | true | true | baseline | 30 | 16.67 | 0.23 | 17.56% |
| false | false | true | true | false | baseline | 30 | 16.67 | 0.23 | 17.56% |
| false | false | true | true | true | baseline | 30 | 16.67 | 0.23 | 17.56% |
| false | true | false | true | true | baseline | 30 | 16.67 | 0.23 | 17.14% |
| false | true | true | true | false | baseline | 30 | 16.67 | 0.23 | 17.14% |
| false | true | true | true | true | baseline | 30 | 16.67 | 0.23 | 17.14% |
| true | true | false | true | true | baseline | 30 | 16.67 | 0.23 | 17.14% |
| true | true | true | true | false | baseline | 30 | 16.67 | 0.23 | 17.14% |
| true | true | true | true | true | baseline | 30 | 16.67 | 0.23 | 17.14% |
| true | false | false | false | false | baseline | 30 | 13.33 | 0.15 | 19.38% |
| false | true | false | false | false | baseline | 30 | 13.33 | 0.14 | 19.52% |
| true | true | false | false | false | baseline | 30 | 13.33 | 0.14 | 19.52% |

## 2. Best PF variants (N>=30)

| A | B | C | D | E | Exit | N | WR% | PF | DD% |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| false | false | false | true | true | baseline | 30 | 16.67 | 0.23 | 17.56% |
| false | false | true | true | false | baseline | 30 | 16.67 | 0.23 | 17.56% |
| false | false | true | true | true | baseline | 30 | 16.67 | 0.23 | 17.56% |
| false | true | false | true | true | baseline | 30 | 16.67 | 0.23 | 17.14% |
| false | true | true | true | false | baseline | 30 | 16.67 | 0.23 | 17.14% |
| false | true | true | true | true | baseline | 30 | 16.67 | 0.23 | 17.14% |
| true | true | false | true | true | baseline | 30 | 16.67 | 0.23 | 17.14% |
| true | true | true | true | false | baseline | 30 | 16.67 | 0.23 | 17.14% |

## 3. What a good trade looks like (best WR combo)

| Group | Avg MFE R | Avg MAE R | Avg Hold | Avg Turnover | Avg ATR |
| --- | --- | --- | --- | --- | --- |
| Winners | 2.652 | -0.226 | 5.4 | 30969409.936 | 56.083 |
| Losers | 0.436 | 1.099 | 3.76 | 35307915.444 | 16.209 |

Winner sectors: Commercial Banks (2), Microfinance (1), Tradings (1), Hydro Power (1).
Loser sectors: Hydro Power (7), Commercial Banks (6), Microfinance (5), Non Life Insurance (2), Hotels And Tourism (2).

## 4. Verdict

No valid variant exceeds 60% WR on the holdout. Best WR: 16.67% with N=30. The 60% target is NOT reached.

Status: SHADOW_ONLY. REAL_BROKER_EXECUTION = false.

## 5. Limits

- Holdout sweep selects filters on the same window. Treat it as in-sample.
- Daily bars only. 500-bar cap.
- No synthetic metrics. Missing values are n/a.