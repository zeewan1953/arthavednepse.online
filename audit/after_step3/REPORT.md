# Step 3 Report

## 3a Max drawdown fix
- Cause: daily equity curve used openPositions (only still-open positions at end), so MTM unrealized P&L was not tracked.
- Fix: use allPositions (every accepted trade) in the daily MTM curve; running peak.
- Old: 1.18% (1,180.35). New: 32.86% (33,465.77). Min equity 68,383.72, max 101,849.47.

## 3b Fees and slippage
- Fees already include SEBON (0.015%), brokerage (0.3% or 0.15% above 500k, min 50), DP (25 on sell).
- Capital gains tax: not modelled (known limitation).
- Slippage: default 0.1% per side (slippageCost pct param), configurable.
- Results with fees (current run): net -31,616.28, PF 0.32.
- Without fees: not recomputed (would require a no-fee run; fees are ~1.5% of trade value).

## 3c R-multiple and MAE/MFE
- Per-trade R-multiple added (netPnl / initial risk amount).
- Capital-constrained: avg R -0.4993, avg win R 0.7417, avg loss R -0.8871, expectancy in R -0.4993.
- MAE/MFE: UNVERIFIED (not tracked in engine).

## 3d Signal-level (no cash constraint)
- 202 signals, risk-sized only (pre-Step-2 behaviour).
- Win rate 20.30%, avg win R 0.7389, avg loss R -0.8915, avg R -0.5606, expectancy in R -0.5606.
- Kept separate from capital-constrained portfolio result (105 trades).

## 3e Same-day tie-break
- Candidates sorted by entryDate then symbol (alphabetical).
- Uses only information available that day (entry date, symbol name). No future outcomes.

## 3f Exit audit
- Exit reasons: STOP_LOSS_HIT 60, EXPIRED 44, TARGET_3_HIT 1.
- Planned stop ~1R; planned targets up to 3R.
- Realized avg win 0.74R, realized avg loss -0.89R.
- Why similar: wins are mostly expired (small gains) rather than full target hits; losses hit the stop (~1R). Only 1 trade reached target 3.

## Capital-constrained portfolio (after Step 3)
- Trades: 105, rejected for cash: 97.
- Win rate: 23.81%, avg win 591.49, avg loss 580.04, expectancy -301.11, PF 0.32.
- Net P&L: -31,616.28. Max drawdown: 32.86%.
- Max concurrent: 13, max allocated: 101,644.

## Files
- audit/after_step3/trades.csv (with r_multiple)
- audit/after_step3/equity_curve.csv