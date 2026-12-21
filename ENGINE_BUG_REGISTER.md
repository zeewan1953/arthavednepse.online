# STRATEGY FAILURE ANALYSIS

## 1. Confirmed Bugs

1. Backtest max drawdown calculation is wrong (peak starts at 0).
2. Backtest exit logic gives stop loss priority over target when both are hit in the same candle.
3. 1,252 invalid OHLCV rows can corrupt swing, ATR, and breakout calculations.
4. Volatility thresholds differ between regime (0.8%/3%) and position sizing (1%/3%).
5. Venus swing pivots lag by 2 bars, so structure is always slightly stale.

## 2. Data Limitations

- Only about 2 years of daily data for the most complete symbols.
- NEPSE Index history has only 9 days, so index-based market regime classification is unavailable.
- 101 symbols have fewer than 50 records, making 20-bar regime calculations unreliable.
- Many recently listed symbols have very short histories.

## 3. Strategy Weaknesses

1. Entry timing
   - Entry is at the daily close after breakout. This often enters after the move has already happened.

2. Stop loss placement
   - Stop loss is the lowest of the last 5 lows. In volatile stocks this can be too far, and in quiet stocks it can be too close.

3. Target logic
   - Targets are fixed multiples (1R, 2R, 3R), not based on market structure or liquidity.

4. Trade frequency
   - The combined signal is strict, but when it triggers, quality is poor. 202 trades across 504 symbols is low, yet 80% lose.

5. Regime filter
   - The strategy only trades bullish or breakout regimes. Even so, bullish-regime trades have the largest losses, so the regime filter does not protect capital.

6. Long-only constraint
   - The strategy cannot short on NEPSE, so bearish breakdown signals are diagnostic only.

7. No portfolio controls
   - The backtest does not enforce concurrency or capital compounding limits.

## 4. What Is Not the Main Cause

- RSI/EMA parameter tuning is not the issue because the strategy does not use RSI or EMA.
- The architecture is modular and the calculations are mostly mathematically correct.
- The problem is entry quality, stop placement, target logic, and data limitations.

## 5. Evidence Summary

- 202 trades, 41 wins, 161 losses, win rate 20.30%.
- Profit factor 0.2337.
- Net P&L -98,997.91 on 100,000 capital.
- Max drawdown about 99%.
- Stop loss exits: 156 of 202.
- High-volatility regime win rate: 8.89%.
- Bullish regime net P&L: -80,859.30.
- Sideways low-volatility regime is the best, with 33.33% win rate, but still negative.
