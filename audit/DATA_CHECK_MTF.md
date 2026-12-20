# Data Check — 1h OHLCV for the AXION MTF Engine

Generated 2026-12-19. Read-only. Source: `data/darisir.db`, `data/chart.db`, `data/historical_market.db`.

## 1. 1h history per symbol

Source table: `intraday_candles` (1-minute bars).

| Item | Value |
| --- | --- |
| Rows | 225,389 |
| Symbols | 435 (388 equities + indices) |
| Bar interval | 1 minute (verified: median 1, min 1, max 1) |
| Bars per full day | 240 |
| Trading days present | 14 |
| First timestamp | 2026-08-19 11:00 NPT |
| Last timestamp | 2026-12-11 14:59 NPT |
| Symbols with all 14 days | 312 |
| Symbols usable after daily join | 279 |

### Date coverage (two clusters, not continuous)

- 2026-08-19, 08-20, 08-21, 08-24, 08-25 (5 days).
- 2026-11-19, 11-20, 11-24, 11-30, 12-03, 12-07, 12-09, 12-10, 12-11 (9 days).
- Missing: 2026-08-26 to 2026-11-18 (about 12 weeks).

**1h history is 14 trading days, not 2 years.** All 1h results are marked LOW_CONFIDENCE.

### Gaps and quality

- Duplicate `(symbol, ts)` rows: 0.
- Bad ticks: 0 (no high < low, no non-positive prices, no negative volume, no OHLC break).
- Symbol count per day: 343 to 371 equities. Early minutes have fewer symbols (32 to 72) because stocks trade at different times.
- 1h resample: NEPSE session 11:00–15:00 NPT, 4 buckets per day. Median buckets per symbol: 54 (about 13.5 days).

## 2. Daily history (for regime and trend)

`chart.db.ohlcv_daily`: 328,799 rows, 643 symbols, 1997-07-21 to 2026-12-11.

| Daily span | Symbols |
| --- | --- |
| >= 5 years | 160 |
| 2–5 years | 120 |
| 1–2 years | 243 |
| < 1 year | 120 |

- NEPSE index series is present (`symbol = 'NEPSE'`), 1997-2026.
- Broad daily history exists. The limit is the 1h side, not the daily side.

## 3. Corporate actions

`historical_market.db.corporate_actions`: 1,449 rows, 242 symbols.

- `book_closure_date` is present for most rows.
- Prior audit: 1,381 actions applied in memory, 46 skipped (no ex-date), 8 unmapped.
- The MTF engine applies a veto window of -5 to +5 calendar days around book closure.
- No right-issue field is populated in this table. Rights are treated as MISSING, not modelled.

## 4. Adjustments used

- Daily prices are backward-adjusted in memory for bonus and cash actions.
- Source DBs are not changed.
- 1h prices are not adjusted. The 14-day 1h window has no bonus event that changes the entry logic, but this is a known limit.

## 5. Confidence

| Dataset | Span | Confidence |
| --- | --- | --- |
| Daily | up to 29 years (160 symbols >= 5y) | Normal |
| 1h | 14 trading days | LOW_CONFIDENCE |
| Corporate actions | 1,449 rows | Normal, rights MISSING |
| Broker flow | 12 dates (2026-11-25..12-11) | Low |

## 6. Conclusion

The 1h lane cannot support a 5-year or even 2-year test. The sample is 14 days in two clusters. A 4-window walk-forward is possible only as a diagnostic, not as a stable validation. No 1h result in this audit can be promoted to paper trading on its own.
