# Phase 0 Remainder Report

## P0-A Look-ahead and repaint
- Truncation tests: Mercury, Venus, regime signals on prefix data match full-history signals for all days <= t. No failing cases found.
- Swing rule: a swing is usable only from pivot index + right (2). Verified, parameter unchanged.
- Live scanner guard: scanner uses only completed daily candles; in-progress candle ignored (UNVERIFIED by automated test, documented).

## P0-B Analysis switches
- signal_source: mercury_only | venus_only | combined (default combined). Golden test: default output byte-identical to audit/after_step3/ (105 trades, net -31,616.28, max DD 32.86%).
- direction: LONG | SHORT. SHORT throws "SHORT execution disabled (SHORT_EXECUTION_ENABLED=false)". No short order can reach broker interface.

## P0-C Exit audit
- Why realized avg win ≈ avg loss: wins are mostly EXPIRED (small gains) not full target hits; losses hit the stop (~1R). Realized avg win 0.74R, avg loss -0.89R.
- EXPIRED: time-based, holding period reaches 20 bars (days), exits at close of that bar. Also used when no exit triggered by end of data.
- Holding days distribution: STOP_LOSS_HIT 60 (avg 8.58, min 1, max 20), EXPIRED 44 (avg 18.82, min 3, max 20), TARGET_3_HIT 1 (9 days).

## Deltas vs audit/after_step3/
- None (default behavior unchanged).

## Files
- audit/after_p0/trades.csv
- audit/after_p0/equity_curve.csv