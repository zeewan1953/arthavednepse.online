# Multi-Factor Confluence, Break-Even Plateau & Parameter Stability Lab

Generated 2026-12-19T20:31:18.786Z. Runtime 77.1s. Window 2020-01-01 to 2026-12-11. Capital NPR 100,000.

## 1. Confluence stack (MERCURY, Venus quarantined)

| Variant | N | Win % | PF | Exp Rs | Max DD % | Fee drag % | Slip drag % | Net Rs | Delta Net Rs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 Adjusted MERCURY baseline | 61 | 40.98 | 1.05 | 23.78 | 16.13 | 13.23 | 2.54 | 1450.42 | 0
| 2 + Break-Even @ +1.0R (static) | 61 | 39.34 | 1.15 | 73.65 | 15.15 | 12.48 | 2.43 | 4492.88 | 3042.46
| 3 + Agent 01 liquidity floor | 59 | 40.68 | 1.09 | 45.5 | 16.28 | 12.96 | 2.53 | 2684.34 | 1233.92
| 4 + BE@1.0R + liquidity (stack) | 59 | 38.98 | 1.20 | 100.69 | 15.2 | 12.2 | 2.42 | 5940.75 | 4490.33
| 5 Trailing after +1.0R (on stack) | 59 | 40.68 | 1.09 | 45.5 | 16.28 | 12.96 | 2.53 | 2684.34 | 1233.92

## 2. Break-even plateau (MERCURY + liquidity floor)

| BE trigger (R) | Fee buffer | N | Win % | PF | Exp Rs | Max DD % | Net Rs | PF>1.10 | DD<16 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0.7 | none | 62 | 33.87 | 1.20 | 90.94 | 14.89 | 5638.01 | yes | yes
| 0.7 | cost | 61 | 29.51 | 1.29 | 126.63 | 14.67 | 7724.68 | yes | yes
| 0.8 | none | 61 | 36.07 | 1.18 | 87.42 | 15.13 | 5332.63 | yes | yes
| 0.8 | cost | 60 | 31.67 | 1.26 | 117.12 | 15.22 | 7027.43 | yes | yes
| 0.9 | none | 59 | 38.98 | 1.25 | 118.92 | 14.33 | 7016.52 | yes | yes
| 0.9 | cost | 59 | 38.98 | 1.30 | 134.6 | 13.98 | 7941.15 | yes | yes
| 1 | none | 59 | 38.98 | 1.20 | 100.69 | 15.2 | 5940.75 | yes | yes
| 1 | cost | 59 | 38.98 | 1.24 | 114.2 | 14.92 | 6737.83 | yes | yes
| 1.1 | none | 59 | 38.98 | 1.20 | 100.69 | 15.2 | 5940.75 | yes | yes
| 1.1 | cost | 58 | 39.66 | 1.25 | 121.86 | 14.92 | 7067.79 | yes | yes
| 1.2 | none | 59 | 40.68 | 1.35 | 160.02 | 15.02 | 9440.93 | yes | yes
| 1.2 | cost | 59 | 40.68 | 1.35 | 163.05 | 14.91 | 9619.84 | yes | yes
| 1.5 | none | 58 | 41.38 | 1.35 | 164.85 | 15.04 | 9561.05 | yes | yes
| 1.5 | cost | 58 | 41.38 | 1.35 | 164.85 | 15.04 | 9561.05 | yes | yes

SPIKE_RISK: NO (longest run of adjacent triggers with PF>1.10 and DD<16 = 7).

## 3. Walk-forward and Monte Carlo (top candidate: BE@1.0R + liquidity)

OVERFIT_RISK: YES.

| Window | IS N | IS PF | OOS N | OOS PF | Overfit |
| --- | --- | --- | --- | --- | --- |
| W1 | 12 | 30.59 | 4 | 0.08 | YES
| W2 | 16 | 6.87 | 20 | 0.06 | YES
| W3 | 23 | 0.07 | 16 | 0.55 | no

Monte Carlo: 1000 shuffles, p50 DD 7.55%, p95 DD 11.45%, worst 16.03%, ruin 0%.

## 4. Concentration audit (top candidate)

Top symbol: SIL (3 trades, 5.08%). Top 3 symbols share 13.56%.
Top 3 sectors: Commercial Banks 19, Hydro Power 13, Microfinance 8 (share 67.8%).
Regime split: BULLISH_TREND 58, BREAKOUT_TRANSITION 1.

## 5. Promotion gates (top candidate)

Verdict: KEEP_BLOCKED. Failed: PF <= 1.25; DD >= 15%; OVERFIT_RISK YES.

## 6. Telemetry

Rows written: 0. Total rows now: 892.

## 7. Limitations

- 500-bar cap per symbol (~2 years effective history).
- Higher timeframes not stored.
- Fee buffer uses a fixed 0.83% round-trip estimate (2x brokerage+SEBON+slippage).