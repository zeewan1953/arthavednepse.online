# ALGORITHM FORENSIC AUDIT

## 1. Confirmed Implementation Errors

1. Backtest max drawdown calculation is incorrect.
   - File: src/lib/backtest/engine.ts, computeMetrics.
   - Issue: peak starts at 0. If cumulative P&L stays negative, peak remains 0 and drawdown is reported as 0%. Engine previously reported 3201% in a small sample due to a small positive peak; in the full run it reports 0%. Corrected audit drawdown is about 99% of starting capital.

2. Backtest exit priority may overcount stop losses.
   - File: src/lib/backtest/engine.ts.
   - Issue: if a candle touches both stop loss and target, ambiguous is set, but stop loss is checked first and exits immediately. This can undercount target hits.

3. Backtest history cap.
   - File: src/lib/backtest/engine.ts.
   - Issue: getCandlesFromDb(symbol, 500) caps each symbol at 500 candles. In this dataset the maximum is 455, so no truncation occurred. For longer datasets this would silently drop older history.

4. Data quality issues.
   - stock_daily_ohlcv has 1,252 invalid OHLCV rows and 164 symbols with at least one invalid row. These can affect swing points, ATR, and breakout levels.

5. Inconsistent volatility thresholds.
   - src/lib/risk/position.ts uses ATR > 3% and < 1%.
   - src/lib/regime/index.ts uses ATR > 3% and < 0.8%.
   - This small mismatch can cause inconsistent sizing vs regime.

6. Venus swing confirmation lag.
   - src/lib/venus/smc.ts uses right=2 for swing pivots. A swing is only confirmed 2 bars after it occurs. This is conservative and not a repaint issue, but it means the newest structure is always slightly stale.

## 2. Mathematically Correct Calculations

- Mercury momentum, volume ratios, resistance/support, consolidation contraction.
- Venus swing pivot detection.
- Regime ATR, SMA, standard deviation, Bollinger width.
- Risk/Reward formulas.
- Position sizing risk-per-share and capital limit.
- R/R filter logic.

## 3. Repaint / Look-Ahead Assessment

- The backtest builds window = candles.slice(0, i+1) and only uses that window for Mercury, Venus, and Regime. No future candles beyond bar i are used.
- Entry uses close of bar i. Exits walk forward from i+1.
- No calculation uses data after the current bar in the backtest.
- In live scanning, all calculations run on completed daily candles. No intraday partial candle is used by the strategy.
- Conclusion: no look-ahead bias found in the backtested strategy. Repaint risk is low if candles are final daily candles.

## 4. Conflicts Between Calculations

- Mercury uses overall prior high/low for liquidity sweep detection, while Venus uses last swing high/low. These can disagree on whether a sweep occurred.
- Regime requires ATR between 0.8% and 3% for trend classification, while position sizing uses 1% and 3% thresholds. Minor mismatch.
- Mercury breakout requires price > resistance, while Venus BOS requires price > last swing high. Resistance is the max of all prior highs, while last swing high is a confirmed pivot. These can disagree near the end of the series.
- The strategy requires both Mercury breakout and Venus confirmation, which reduces trade frequency but also reduces false positives.

## 5. Strategy Logic Weaknesses Observed

- Entry at daily close after breakout can miss the move or enter late.
- Stop loss is the lowest of the last 5 lows, which can be too wide or too tight depending on volatility.
- Targets are fixed multiples of risk (1R, 2R, 3R), with no market structure target.
- No partial profit execution in backtest beyond trailing stop; target hits are terminal.
- No market regime filter beyond bullish/breakout; bearish and sideways regimes are excluded from long entries.
- The strategy is long-only and cannot short on NEPSE.

## 6. Backtest Engine Limitations

- No slippage model beyond fixed 0.1%.
- No gap risk or liquidity constraints.
- No portfolio-level concurrency limits in backtest.
- No out-of-sample or walk-forward testing.
- No transaction cost variation by broker.
- Daily data only; no intraday entries.
