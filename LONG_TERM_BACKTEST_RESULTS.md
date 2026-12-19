# LONG-TERM BACKTEST RESULTS

Strategy: Combined Mercury (breakout + volume) + Venus (BOS/CHoCH/MSS) + Regime (bullish/breakout), long-only.
Data: all available daily OHLCV in stock_daily_ohlcv, 2024-12-18 to 2026-12-18.
Execution: existing backtest engine, 0.1% slippage, fees via calcFees, 1% risk per trade, 100,000 capital.

## 1. Overall Results

- Symbols processed: 504
- Symbols with at least one trade: 140
- Total trades: 202
- Winning trades: 41
- Losing trades: 161
- Breakeven trades: 0
- Win rate: 20.30%
- Loss rate: 79.70%
- Gross profit: 30,188.59
- Gross loss: 129,186.50
- Net P&L: -98,997.91
- Profit factor: 0.2337
- Average win: 736.31
- Average loss: 802.40
- Expectancy: -490.09 per trade
- Max consecutive losses: 23
- Ambiguous trades: 4
- Starting capital: 100,000
- Ending capital: 1,002.09
- Max drawdown: 98,997.91 currency (99.00% of peak capital)

## 2. By Year

- 2024: 1 trade, 0 wins, net -386.88
- 2025: 120 trades, 25 wins, win rate 20.83%, net -57,583.52, profit factor 0.228
- 2026: 81 trades, 16 wins, win rate 19.75%, net -41,027.51, profit factor 0.242

## 3. By Trend Regime (derived from 20-day symbol return)

- BULL: 160 trades, 29 wins, win rate 18.13%, net -80,859.30, profit factor 0.219
- SIDEWAYS: 41 trades, 12 wins, win rate 29.27%, net -17,751.73, profit factor 0.298
- UNKNOWN: 1 trade, 0 wins, net -386.88

## 4. By Volatility Regime (derived from 20-day symbol volatility)

- HIGH_VOL: 45 trades, 4 wins, win rate 8.89%, net -28,589.04, profit factor 0.131
- LOW_VOL: 156 trades, 37 wins, win rate 23.72%, net -70,021.99, profit factor 0.270
- UNKNOWN: 1 trade, 0 wins, net -386.88

## 5. By Cross Regime

- BULL / HIGH_VOL: 40 trades, 4 wins, win rate 10.00%, net -23,250.08, PF 0.157
- BULL / LOW_VOL: 120 trades, 25 wins, win rate 20.83%, net -57,609.22, PF 0.242
- SIDEWAYS / HIGH_VOL: 5 trades, 0 wins, win rate 0.00%, net -5,338.96, PF 0
- SIDEWAYS / LOW_VOL: 36 trades, 12 wins, win rate 33.33%, net -12,412.77, PF 0.377
- UNKNOWN / UNKNOWN: 1 trade, 0 wins, net -386.88

## 6. By Exit Reason

- STOP_LOSS_HIT: 156 trades
- TARGET_3_HIT: 13 trades
- EXPIRED: 33 trades

## 7. Best and Worst Symbols

Best by net P&L:
- KSBBL: 1 trade, 1 win, net 2,771.39
- NRIC: 1 trade, 1 win, net 2,722.94
- CBBL: 1 trade, 1 win, net 1,698.18
- SBL: 2 trades, 1 win, net 1,621.25
- MNBBL: 2 trades, 1 win, net 1,590.95

Worst by net P&L:
- NMBD87/88: 3 trades, 0 wins, net -2,850.60
- BOKD86: 3 trades, 0 wins, net -2,591.57
- NMB: 3 trades, 0 wins, net -2,578.63
- GBILD86/87: 2 trades, 0 wins, net -2,363.31
- SJLIC: 2 trades, 0 wins, net -2,343.85

## 8. Interpretation

- The strategy loses money in all tested years and regimes.
- Win rate is far below the level needed for a 2:1 reward-to-risk strategy.
- Losses are largest in bullish regimes, which is the regime where the strategy is allowed to trade. This indicates entry quality is weak, not just regime selection.
- High-volatility regimes are the worst: 8.89% win rate.
- Sideways low-volatility regimes are relatively better (33.33% win rate) but still negative.
- Stop losses dominate exits (156 of 202), showing entries are frequently wrong or stops are too tight.

## 9. Limitations of This Backtest

- Daily data only.
- Backtest engine has a flawed max drawdown calculation; corrected value shown above.
- No walk-forward or out-of-sample validation.
- No intraday execution.
- Recent listings with short history are included but contribute few trades.
- No portfolio concurrency limits or capital compounding simulation.
- Exit logic may overcount stop losses when target and stop are hit in the same candle.
