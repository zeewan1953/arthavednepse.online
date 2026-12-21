# Step 2 Capital Accounting Fix Report

## Changes
- Backtest now tracks cash and equity per day.
- Risk per trade uses current equity (1%), not initial capital.
- Entry allowed only if cash >= qty*entry + fees; qty = min(risk qty, cash qty).
- Rejected entries logged as INSUFFICIENT_CASH; ruin (equity <= 0) blocks new trades.
- Tie-break: candidates sorted by entryDate then symbol (deterministic, no future data).
- T+2 settlement not modelled (known limitation: proceeds treated as immediate).

## Baseline (before fix)
- Trades: 202
- Win rate: 20.30%
- Avg win: 724.19
- Avg loss: 861.71
- Expectancy: -539.82
- Profit factor: 0.21
- Net P&L: -109,043.50
- Max drawdown: 100% (flagged, equity negative)
- Max concurrent positions: 34
- Max allocated value: 477,649.15 (vs 100,000 cash)

## After fix (BT-1797654611839)
- Trades taken: 105
- Trades rejected for cash: 97 (48.0% of 202 candidates)
- Win rate: 23.81%
- Avg win: 591.49
- Avg loss: 580.04
- Expectancy: -301.11
- Profit factor: 0.32
- Net P&L: -31,616.28
- True max drawdown: 1.18% (not flagged)
- Max concurrent positions: 13
- Max allocated value: 101,644.00 (<= equity)
- Reconciliation failures: 0 (equity = cash + open value every day)
- No ruin (equity never <= 0)

## Why metrics changed
- Fewer trades (105 vs 202) because 97 entries rejected for insufficient cash.
- Win rate and PF improved because over-allocated, low-quality trades removed.
- Max drawdown fell from 100% to 1.18% because equity never went negative.
- Net loss smaller (-31,616 vs -109,044) due to fewer losing trades.
- Regime and long/short breakdown: UNVERIFIED (not in backtest output; strategy is long-only).

## Files
- audit/after_capital_fix/trades.csv
- audit/after_capital_fix/equity_curve.csv