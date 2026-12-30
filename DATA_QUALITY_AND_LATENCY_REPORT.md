# Data Quality and Latency Report

Date: 2026-12-28. Measured from `sync_logs`, Turso row timestamps and code paths. No benchmark was run outside the real data.

## 1. Measured latency (28 Dec 2026 session)

| Metric | Value | Evidence |
|---|---|---|
| Live-sync run duration | 4,000 – 97,000 ms; common 40,000 – 70,000 ms | `sync_logs.duration_ms` for 107 runs in 36 h |
| Live-sync runs per minute | about 0.7 – 1.0 during the session | run timestamps |
| Gap between board updates | 35 – 120 s (not 30 s as designed) | last-write times of `stocks.updatedAt` |
| Socket publish | 25 ms debounce after a write; 10 s open timer | `market-gateway.ts` |
| Client render batch | 200 ms | `useMarketStream.ts` |
| Last successful board write | 12:26:07 NPT | `market_live.updatedAt` (merolagani) |
| Last intraday minute | 12:25 NPT (stocks), 12:24 NPT (NEPSE INDEX) | `intraday_candles` |

Provider → UI latency today cannot be measured because the provider stopped returning data at 12:24 and the market closed. No number is claimed for it.

## 2. Quality checks in place

| Check | Where | Result today |
|---|---|---|
| OHLC ordering, close > 0, future date | `checkBar` in `dual-source.ts` | 0 rejected bars in all visible runs |
| Price tolerance 0.5% price, 1% qty | `pricesAgree`, `qtyAgree` | 2–159 disagreements per run (reported, not hidden) |
| Reject unknown symbol / zero price | `udf.ts` `validMinute`, `toRow` | active |
| Session-minute and trading-day gate | `intraday-calendar.ts` | active; no off-session candle |
| One writer at a time | `accumulateGuard`, sync single-flight | active |
| No fake flat candle | `mergedDaily` skips flat zero-volume bars | active |

## 3. Open quality issues

1. **Board publishes old values without a stale flag.** `stocks.updatedAt` stopped at 12:26, the socket still sends pings, so the UI says "Live".
2. **Disagreement base is not stored.** Disagreements go into `sync_logs.detail` only; there is no per-symbol conflict table. Adding one is not required now (no schema change planned).
3. **Index vs stock close differ** by design during the day (index daily is official close, intraday is last minute). Needs the `incomplete` marker (Plan S4).
4. **ShareHub volume missing on index minutes** (85 of 86 minutes on BANKING SUBINDEX have no volume). The chart shows 0 volume, which is honest but may read as "no trades". Index candles for NEPSE INDEX carry volume (last minute 9,008,286.8).
5. **Two daily stores** (`stock_daily_ohlcv`, `ohlcv_daily`). Only the first is read by charts. No action now.

## 4. What is not claimed

- No claim that the app updates every second. With the current design and measured run time, the real update rate is tens of seconds. After S2 it should be a few seconds; it will be measured again then.
- No claim that all sections are verified live: the market was closed during the audit.
- No claim of historical intraday completeness.
