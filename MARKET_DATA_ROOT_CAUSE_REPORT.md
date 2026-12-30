# Market Data Root Cause Report

Date: 2026-12-28.

## Symptom seen by the owner

- Small timeframes (5m, 45m) look wrong or empty, and show **2558.28**.
- Daily chart shows **2557.56** for the same day.
- Data stops and live updates feel slow.
- Timeframes do not agree with each other.

## Root cause 1 — the pipeline stops when MeroLagani fails

`sync_logs` (last 36 h, 107 runs):

```
12:23:16  success  142 stocks, 14 index rows, nepse-direct live 321 symbols, 65784 ms
12:24:48  error    MeroLagani returned no stock data
12:25:04  error    MeroLagani returned no stock data
12:25:18  error    MeroLagani returned no stock data
12:25:45  error    MeroLagani returned no stock data
12:25:58  error    MeroLagani returned no stock data
```

`buildCheckedDailyBars()` in `src/lib/dual-source.ts` does `if (!mero?.stock?.detail?.length) return { bars: [] }`. So when MeroLagani returns nothing, the NEPSE direct board (321 symbols in the same run) is thrown away. No `stocks`, no `live_ohlc`, no new bars, no new 1-minute candles. The socket stays connected and silent.

Effect: last board write 12:26 NPT, last intraday minute 12:24/12:25 NPT. Everything after 12:25 is missing for all 282 symbols.

## Root cause 2 — two sources give two "last prices"

- Daily: `index_daily` 2026-12-28 close = **2557.56** (official full-day close, NEPSE direct).
- Intraday: `intraday_candles` for `NEPSE INDEX` ends 12:24:00 with close **2558.28** (last price before collection died).

`udf.ts` draws daily from `index_daily` and intraday from `intraday_candles`. Nothing tells the chart that one series ended early. So 1D shows the real close and 1m/5m/45m show 2558.28 with no later bars. This is exactly the 2558.28 the owner sees.

From the same 85 minutes, the aggregator builds: 5m → 17 bars, 15m → 6, 45m → 2, 60m → 2. On a 45m chart two bars is a nearly empty screen. That is why "5, 45 min ma data chhaina" (data looks missing on 5m and 45m).

## Root cause 3 — each sync run is slow

Each run fetches MeroLagani + NEPSE direct + ShareHub verification for ~300 symbols, then writes. Measured run time today: 4–97 s; common 40–70 s. With 2-minute cron and the failing provider, visible updates are minutes apart. The socket is not the bottleneck.

## Root cause 4 — the fix is not deployed

The local changes from the previous phase (index daily open, intraday cron `*/5`, same-day recovery, volume filter removal, live last-bar update) are not live in production. `wrangler.jsonc` has the new triggers; the deployed worker is older.

## Root cause 5 — NEPSE Alpha adds nothing today

No public permitted API or socket; `NEPSEALPHA_ENABLED` unset → `market_live` has 0 rows for it. Existing HTML ingester would find 0 rows on today's page.

## Root cause 6 (minor) — staleness is measured by message age

The client marks "Live" from `lastMessageAt`; pings keep it fresh even when values stop changing. There is no `valuesUpdatedAt` on gateway frames.

## What would fix each one

| Root cause | Fix | File |
|---|---|---|
| 1 | Fall back to NEPSE direct board when MeroLagani is empty; mark the source of the tick | `src/lib/live-sync.ts`, `src/lib/dual-source.ts` |
| 1 | Run intraday collection from the board even when the daily merge fails; add NEPSE live board row as the minute's last price when ShareHub ticks are empty | `src/lib/charting/intraday-accumulate.ts`, `src/lib/charting/udf.ts` |
| 2 | Stamp `lastMinuteAt` / `sessionComplete` on intraday payloads; show "session incomplete – last 12:24" instead of pretending the bar is current; when the day is over, let the daily close be the reference | `src/lib/charting/udf.ts`, `src/lib/tradingview/datafeed.ts` |
| 3 | Verify only a rotating ~20-symbol sample per run; keep full verify for the daily close; lower timeouts | `src/lib/dual-source.ts`, `src/lib/live-sync.ts` |
| 4 | Deploy after approval | — |
| 5 | Leave disabled; add adapter only if a paid key is provided | `src/lib/ingest/nepsealpha.ts` |
| 6 | Add `valuesUpdatedAt` + `stale` to gateway frames and client check | `market-gateway.ts`, `useMarketStream.ts` |

No schema change is needed for any of these.
