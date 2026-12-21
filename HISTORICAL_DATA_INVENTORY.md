# HISTORICAL DATA INVENTORY

Source table: stock_daily_ohlcv
Audit date: December 19, 2026

## 1. Summary

- Symbols inspected: 504
- Total OHLCV rows: 148,994
- Global distinct trading dates: 455
- Date range: 2024-12-18 to 2026-12-18
- Invalid OHLCV rows: 1,252
- Symbols with at least one invalid row: 164
- Duplicate symbol/date groups: 0
- Symbols with fewer than 50 records: 101
- Symbols with 1 record: 17
- Symbols with 400+ records: 273

## 2. Coverage Pattern

- 312 symbols start on 2024-12-18 (full available history).
- 192 symbols start later, mostly recently listed or recently collected symbols.
- The available history is about 2 years for the main listed stocks.
- No symbol has 5 years of data in this database.

## 3. Data Quality

- Invalid rows are rows where OHLC values are non-positive, high < low, high < open/close, or low > open/close.
- 164 symbols contain at least one invalid row.
- These rows can distort swing detection, ATR, and breakout levels.

## 4. Symbols Needing Additional Data

- 101 symbols have fewer than 50 records and cannot support a 20-bar regime calculation reliably.
- 17 symbols have only 1 record.
- Recent listings have as little as 1 day of data.
- Index history is severely limited: NEPSE Index has only 9 days in index_daily. Market-regime classification by index is not possible for the backtest period.

## 5. Backtest Eligibility

- Backtest engine requires at least 25 candles per symbol.
- 202 trades were generated across 140 symbols.
- 364 symbols produced no trades under the combined strategy.
- Full per-symbol coverage is available in audit/historical_data_inventory.csv.

## 6. Limitations

- This database does not contain 5, 4, 3, or 2 full years for all symbols in the sense of multi-year history; it contains roughly 2 years (455 distinct dates) for the most complete symbols.
- Missing data before 2024-12-18 is not available in this database.
- No intraday candles were used for the backtested strategy.
