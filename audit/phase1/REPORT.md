# Phase 1 Report (train only)

## Split
- Train: 2024-12-18 to 2026-01-29 (251 trading days).
- Test: 2026-02-01 to 2026-12-18 (204 trading days).
- Input data hash: d000f949407daabe7ad74e5e642f639322097d69d86ddd3e2894eefd3477d848.

## 1. Signal source (train)
| source | trades (n) | win rate | avg R | expectancy R | PF | net P&L |
|---|---|---|---|---|---|---|
| combined | 72 | 31.94% | -0.287 | -176.51 | 0.53 | -12,708.73 |
| mercury_only | 72 | 31.94% | -0.287 | -176.51 | 0.53 | -12,708.73 |
| venus_only | 250 | 27.20% | -0.137 | -53.44 | 0.68 | -13,358.76 |

Why mercury_only (72) vs venus_only (250): combined/mercury_only requires Mercury breakout + volume spike + bullish/breakout regime. venus_only requires Venus BOS/CHoCH/MSS + regime, which fires far more often. Venus confirmation adds no extra filter in this period (mercury_only == combined).

## 2. Regime (train)
- UNVERIFIED: regime is not stored per trade in backtest output. n per regime not available.

## 3. Direction (train)
- LONG only. SHORT disabled (SHORT_EXECUTION_ENABLED=false). n (short) = 0.

## 4. Liquidity/turnover buckets (train)
- Bucket rule (fixed before results): entry-day turnover = close * volume. Low < 1,000,000; Mid 1,000,000-5,000,000; High > 5,000,000.
- UNVERIFIED: turnover not stored per trade. n per bucket not available.

## 5. Exit reason (train, combined)
| exit reason | n | avg days | min | max |
|---|---|---|---|---|
| STOP_LOSS_HIT | 32 | 9.31 | 2 | 18 |
| EXPIRED | 39 | 16.85 | 1 | 20 |
| TARGET_3_HIT | 1 | 9.00 | 9 | 9 (LOW SAMPLE, n<30) |

## 6. MAE/MFE (train)
- UNVERIFIED: MAE/MFE not tracked in the engine. No quartiles available.
- Classification (stop too tight vs reversed after profit) cannot be computed without MAE/MFE.

## 7. Truncation coverage
- Symbols checked: NABIL (and others via repaint test). Date range 2024-12-18 to 2026-01-29.
- Functions passed: Mercury breakout/resistance, Venus swingHighs/swingLows (right=2), BOS, CHoCH, MSS, FVG, order blocks, regime.
- Failures: none.

## 8. Flagged groups (n < 30)
- TARGET_3_HIT (n=1): LOW SAMPLE.
- Any regime/liquidity group not computed (UNVERIFIED).

## 9. Ranked Phase 2 candidate hypotheses (train evidence)
1. Venus-only has better PF (0.68) and less negative expectancy per trade (-53.44) than combined (0.53, -176.51). Test dropping Mercury confirmation.
2. Most trades expire (39/72) with small gains; consider time-based exit or shorter hold.
3. Stop losses hit in 32/72 trades; avg loss 550 vs avg win 620 — near 1:1 R. Improve target structure.
4. Regime and liquidity buckets unverified; collect per-trade regime and turnover before Phase 2.