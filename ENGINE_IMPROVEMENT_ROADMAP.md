# IMPROVEMENT ROADMAP

Audit only. No changes implemented.

## Priority 1: Fix Backtest Measurement

- Problem: max drawdown calculation is wrong; stop-loss priority over target in same candle.
- Evidence: audit drawdown 99% vs engine 0%.
- Recommended change: fix computeMetrics peak/drawdown logic and decide SL vs target priority.
- Risk: changes performance reporting only, not signals.
- Test: re-run full backtest and compare metrics.
- Files: src/lib/backtest/engine.ts.

## Priority 2: Clean Historical Data

- Problem: 1,252 invalid OHLCV rows.
- Evidence: inventory shows 164 symbols affected.
- Recommended change: add data validation and quarantine invalid rows; do not fabricate data.
- Risk: fewer candles for some symbols.
- Test: re-run inventory and backtest.
- Files: src/lib/db.ts, src/lib/atharv/ingestion.ts, collection scripts.

## Priority 3: Improve Entry Timing

- Problem: entries at daily close after breakout are late.
- Evidence: 80% of trades hit stop loss.
- Recommended change: test entry on next-day open or pullback to breakout level; requires backtest change.
- Risk: more complexity and possible overfitting.
- Test: walk-forward backtest with new entry rule.
- Files: src/lib/backtest/engine.ts, src/lib/scanner/universe.ts.

## Priority 4: Improve Stop Loss

- Problem: lowest of last 5 lows is not volatility-aware enough.
- Evidence: high-volatility win rate 8.89%.
- Recommended change: use ATR-based stops and test wider stops.
- Risk: larger losses per trade.
- Test: backtest comparison.
- Files: src/lib/scanner/universe.ts, src/lib/backtest/engine.ts, src/lib/risk/trade.ts.

## Priority 5: Improve Targets

- Problem: fixed 1R/2R/3R targets ignore structure and liquidity.
- Evidence: only 13 target-3 hits in 202 trades.
- Recommended change: use swing highs/liquidity levels as targets.
- Risk: fewer exits at target.
- Test: backtest comparison.
- Files: src/lib/risk/trade.ts, src/lib/backtest/engine.ts.

## Priority 6: Add Market Regime Data

- Problem: index_daily has only 9 days.
- Evidence: cannot classify market regimes for backtest.
- Recommended change: collect and store at least 2 years of index history.
- Risk: requires data pipeline work.
- Test: regime distribution becomes meaningful.
- Files: collection scripts, src/lib/db.ts.

## Priority 7: Add Walk-Forward Testing

- Problem: no out-of-sample validation.
- Evidence: single full-period backtest only.
- Recommended change: implement train/test split and rolling windows.
- Risk: more compute time.
- Test: compare in-sample and out-of-sample metrics.
- Files: src/lib/backtest/engine.ts.

## Priority 8: Harmonize Volatility Thresholds

- Problem: regime uses 0.8%/3%, position sizing uses 1%/3%.
- Evidence: code inspection.
- Recommended change: use one shared threshold set.
- Risk: small behavior change.
- Test: unit tests.
- Files: src/lib/regime/index.ts, src/lib/risk/position.ts.

## Priority 9: Add Concurrency and Capital Compounding

- Problem: backtest assumes fixed 100,000 per trade.
- Evidence: no portfolio-level simulation.
- Recommended change: simulate capital sequentially and max concurrent positions.
- Risk: lower trade count.
- Test: compare metrics.
- Files: src/lib/backtest/engine.ts.
