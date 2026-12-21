# Backtest Validation Report

## Baseline (frozen)
- Branch: fix/backtest-integrity, commit e3b827c, tag baseline-backtest-integrity
- Input OHLCV rows: 148,994; SHA-256: d000f949407daabe7ad74e5e642f639322097d69d86ddd3e2894eefd3477d848
- Symbols: 504, trades: 202, symbols with trades: 140
- Win rate: 20.30%, profit factor: 0.2337
- Net P&L: -98,997.91, max drawdown: 0% (legacy metric; see Task 1)
- Ambiguous trades: 4

## Task 1 - Drawdown (daily mark-to-market)
- Equity is now marked to market on every trading day; realized and unrealized P&L recorded separately.
- Final unrealized P&L at run end: 0.00 (all trades closed).
- Max drawdown changed from 0% (legacy, never marked to market) to 100.00% and is flagged (equity went negative).
- Max drawdown currency: 104,733.49.
- No position sizing change was made to reduce drawdown.
- Tests: monotonic rising (DD 0), single drop, multiple peaks, recovery then deeper drop, zero, negative (cap 100% + flag), empty, single point - all pass.

## Task 2 - Exit / gap handling
- Gap handling: if a long opens at or below its stop, fill at the open; mirror for targets (gap through target fills at open). Shorts mirrored.
- Stop can trigger only from the bar after entry (exit loop starts at i+1); a stop cannot trigger on the entry candle.
- NEPSE +/-10% circuit limits are not modelled; listed as a documented limitation.
- Metric delta vs baseline:
  - Gross profit: 30,188.59 -> 29,691.68 (-496.91)
  - Gross loss: 129,186.50 -> 138,735.18 (+9,548.68)
  - Net P&L: -98,997.91 -> -109,043.50 (-10,045.59)
  - Profit factor: 0.2337 -> 0.21
  - Win rate: 20.30% -> 20.30% (unchanged)
- Tests: long/short, stop only, target only, both in one candle, gap through stop, gap through target - pass.

## Task 3 - OHLCV validation (NEPSE rules)
- NEPSE trading days Sun-Thu; Fri/Sat/holidays are not flagged as missing candles.
- Duplicates checked per (symbol, tradeDate).
- Zero-volume and flat O=H=L=C candles classified as WARNING.
- Moves beyond +/-10% classified as SUSPICIOUS (corporate actions), not invalid.
- Hard INVALID reasons: High<Low, High<max(Open,Close), Low>min(Open,Close), non-positive/null prices, negative volume, duplicates with conflicting values.
- Counts: total 148,994; valid 139,983; warning 7,226; suspicious 533; invalid 1,252. Reconciles with audit 1,252.
- Output: audit/ohlcv_quarantine.csv, audit/ohlcv_cleaned.csv, audit/ohlcv_validation_manifest.json; schema tables ohlcv_quarantine and ohlcv_cleaned added.
- Corporate actions were not adjusted; decision deferred to data owner.

## Task 4 - Shared volatility config
- Created src/lib/risk/volatility.ts with one shared config (ATR window 14, high > 3.0%, low < 0.8%).
- Kept the regime classifier's thresholds (high 3.0%, low 0.8%) because regime labels are the source of market regime and position sizing follows the same definition.
- Regime classification and position sizing both import the shared config.
- Regime labels changed: 0 (regime definition unchanged).
- Position sizing threshold change (low 1% -> 0.8%) had no effect on this backtest sample.

## Task 5 - Repaint / truncation tests
- Truncation tests added for Mercury, Venus, and regime classification (deterministic, fixed seed data).
- Swing confirmation: a swing is only usable from the confirmation bar, never the pivot bar (enforced by slice-based analysis).
- Tests pass.

## Task 6 - Deterministic golden tests
- Drawdown, gap handling, repaint tests added under tests/backtest.
- All tests pass: drawdown 8, gaps 5, repaint 4.
- No tests were weakened to make them pass.

## Stop condition
- Entry-strategy work not started. Report complete.