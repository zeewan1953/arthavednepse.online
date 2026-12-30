# Historical Data Coverage Report

Date: 2026-12-28. Read-only queries on Turso.

## 1. Tables that hold history

| Table | Rows | Content | Source |
|---|---|---|---|
| `stock_daily_ohlcv` | 149,813 | daily OHLCV per stock; latest 2026-12-28; 504 symbols on that day | MeroLagani + ShareHub verify |
| `index_daily` | 182 | daily index/sub-index rows | NEPSE direct + archive |
| `intraday_candles` | 336,093 | 1-minute real candles per symbol | ShareHub live graph (today only) |
| `ohlcv_daily` | 659,287 | older daily store | earlier collectors |
| `symbols` | 807 | symbol master | chart store |

## 2. Coverage by timeframe

| Timeframe | Route | Earliest | Latest | Status |
|---|---|---|---|---|
| 1D | `udf.ts` → `stock_daily_ohlcv` / `index_daily` | stored archive (per symbol) | 2026-12-28 | OK. NEPSE INDEX daily 2026-12-28 O 2571.90 H 2576.33 L 2546.46 C 2557.56 |
| 1W / 1M | built from the same daily rows | same | 2026-12-28 | OK (aggregated in memory, no separate store) |
| 1m | `intraday_candles` | first collected day | 2026-12-28 12:24 (NEPSE INDEX) | **Partial**: 85 of 240 session minutes today |
| 5m / 15m / 30m / 45m / 60m | aggregated from 1m in `udf.ts` | same as 1m | same | **Partial**: 5m = 17 bars, 15m = 6, 45m = 2, 60m = 2 for NEPSE INDEX today |

## 3. Per-symbol intraday check (2026-12-28)

| Symbol | Minutes | First | Last | Holes inside range | Notes |
|---|---|---|---|---|---|
| NEPSE INDEX | 85 | 11:00 | 12:24 | 0 | last close 2558.28, volume present |
| BANKING SUBINDEX | 86 | 11:00 | 12:25 | 0 | volume missing on 85 of 86 minutes |
| ACLBSL (sample) | 5 | 11:26 | 12:10 | 4 gaps | traded thinly; empty minutes between trades are real |
| 282 symbols total | 6,253 rows | 11:00 | 12:25 | — | collection stopped at 12:25 NPT |

## 4. What is missing and why

1. **12:26–15:00 on 2026-12-28** (about 154 session minutes for every symbol). Cause: live sync failed from 12:24:48 with `MeroLagani returned no stock data`, and the intraday collector is driven by the same run. The new 5-minute cron is not deployed.
2. **Earlier days' intraday** (before collection started, and the holes from 21/22 Dec). ShareHub's live endpoints serve the current session only. No permitted free source gives past minutes. A paid NEPSE Alpha API could fill this if the owner buys it.
3. **Daily history depth** is per symbol in `stock_daily_ohlcv`; not audited per symbol here, so no completeness claim is made.

## 5. Honest status

- Daily / weekly / monthly history: present and usable.
- Intraday history: real but **short** (starts when collection started) and **incomplete for today** from 12:26.
- No candle is fabricated or forward-filled; an empty bucket is simply absent.
