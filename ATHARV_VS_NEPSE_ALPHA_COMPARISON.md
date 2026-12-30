# ATHARV vs NEPSE Alpha Comparison

Date: 2026-12-28. Based on the code audit and live DB reads; no unverified claim.

Note: "ATHARV" in this app is an internal analysis layer (`src/lib/atharv/*`, `/api/atharv/snapshot`, table `atharv_market_snapshot`). **It is not a market-data provider.** It reads the app's own tables and produces a snapshot. So the real comparison is: the data the app already has (MeroLagani + NEPSE direct + ShareHub) versus NEPSE Alpha.

## 1. Side-by-side

| Dataset | Current app feeds (MeroLagani / NEPSE direct / ShareHub) | NEPSE Alpha | Availability | Freshness | Historical coverage | Reliability evidence |
|---|---|---|---|---|---|---|
| Live LTP | yes, 3 sources | paid API or HTML only | free (ours) vs paid (Alpha) | ours: 40–90 s per sync (measured), stopped 12:24 today | n/a | 107 sync runs in 36 h; failure after 12:24 = single-source dependency |
| Open / High / Low | yes | paid API | free (ours) | same tick | n/a | OHLC present for 504 symbols on 2026-12-28 |
| Close | yes | paid API | free (ours) | daily, after close | 149,813 daily bars in `stock_daily_ohlcv` | matches ShareHub verify on most symbols |
| Volume, turnover | yes (MeroLagani, ShareHub) | paid API | free (ours) | same tick | daily | verified: sum of tick qty equals daily volume (dual-source.ts notes) |
| Intraday 1m candles | yes (ShareHub live graph) | paid API only | free (ours) | 5 min cron + live-sync | `intraday_candles` 336,093 rows, but only from the first day we collected | stops with the feed: 11:00–12:25 today |
| Daily candles | yes | paid API | free | after close | 504 symbols × history in `stock_daily_ohlcv` | audited earlier: index daily open bug fixed |
| Indices / sub-indices | yes (NEPSE direct) | paid API | free | per sync | `index_daily` 182 days | full-day close present (2557.56) |
| Market status | yes (own calendar + board) | paid API | free | per request | n/a | app calendar is authoritative for us |
| Timestamps | ours (epoch, NPT aware) | unknown for paid API | — | — | — | — |
| Stock coverage | 545 in `stocks`, 807 in `symbols` | paid API claims full NEPSE | — | — | — | — |

## 2. Differences that matter

1. **Cost and permission.** Our feeds are free and already running. NEPSE Alpha needs a paid API or written permission; its robots file blocks its own data paths.
2. **No socket.** NEPSE Alpha has no permitted stream. Our internal SSE gateway already pushes deltas to the browser. Adding NEPSE Alpha would not speed up live updates; the bottleneck is our slow sync, not the number of sources.
3. **Historical strength.** NEPSE Alpha may carry long intraday history. Our `intraday_candles` starts from the day collection began. That is the only real gap NEPSE Alpha could fill, and it needs the paid API.
4. **Corroboration.** The existing opt-in HTML ingester is useful only if the page again renders quote rows. Today it does not.

## 3. Source quality findings (today)

| Finding | Evidence |
|---|---|
| One provider can stop the whole pipeline | `buildCheckedDailyBars` returns early when MeroLagani has no rows, although NEPSE direct had 321 symbols in the same run |
| Verification load is heavy | every second run fetches ShareHub for ~300 symbols; run time 40–97 s |
| Daily vs intraday mismatch | `index_daily` close 2557.56 (full day) vs last minute 12:24 = 2558.28 |
| Price disagreement exists | `sync_logs` shows 2–159 disagreements per run (mostly close between MeroLagani and ShareHub, tolerance 0.5%) |

## 4. Recommendation

Keep the current sources as primary. Use NEPSE Alpha only as (a) an optional corroboration via a paid API if the owner buys one, or (b) iframe widgets. Do not replace what works, and do not build a socket for a source that has none.
