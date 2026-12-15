# Step 7 Stage 2 — volume semantics evidence

Recorded 2026-12-14 from live responses (source timestamps in each row).

| Field | Source | Meaning | Evidence |
|---|---|---|---|
| `turnover.detail[].q`, `overall.q` | MeroLagani `market_summary` | **Cumulative daily quantity** (shares traded today) | Sum of all 357 `turnover.detail[].q` = 8,715,442 = `overall.q`; sum of `stock.detail[].q` identical. Market timestamp `2026/12/14 03:00:00`. |
| `turnover.detail[].t`, `overall.t` | MeroLagani `market_summary` | **Cumulative daily turnover** (Rs) | Sum of `turnover.detail[].t` = 3,532,942,977.07 = `overall.t` exactly. |
| `Volume` (full-market table) | NepseTrading `/live-market` | **Cumulative daily quantity** | 280 symbols sum to 8,077,806 shares — below the 8,715,442 market total, consistent with a daily total over a subset. Per-symbol value equals MeroLagani `q` for all 280 overlapping symbols (0 differences). |
| `Quantity` | MeroLagani floorsheet | **Individual trade quantity** | `Quantity × Rate = Amount` holds for all 500 page-1 rows checked. No time is derived from the transaction number (proven not to be a timestamp); rows are per-trade only. |
| `v` (per-candle) | ShareHub intraday ticks (existing path) | **Per-minute traded volume** | Existing accumulation path; robots-restricted `/api/` path — flagged, no new calls added. |
| graph ticks | NEPSE price graph | **Price only, no volume** | Candles built from it now carry `volume: null`. |

## Rules now enforced in code

1. Unknown volume is `null` end to end (`IntradayCandle.volume: number | null`,
   `MinuteRow.volume: number | null`). Stored `0` reads back as `null`.
2. Cumulative daily quantity is never stored as a minute volume:
   `cron/collect` saves price-only candles (`volume: null`); the SSE stream
   converts cumulative `q` to the delta between polls before adding.
3. `aggregateRealIntraday` sums distinct known minutes and propagates `null`
   when every minute in a bucket is unknown. Merge of two candidate bars for
   the same bucket keeps the larger known volume (sample-based duplicate
   rule), never a sum.
4. The intraday upsert keeps a known positive volume stable across refreshes
   (`CASE WHEN excluded.volume > 0 AND stored > 0 THEN stored ...`), so a
   completed candle's volume cannot change on refresh; unknown fills later.

## Remaining limitation

No allowed free per-trade/minute volume source is connected yet: the
MeroLagani floorsheet needs an ASP.NET postback for paging and per-symbol
access, and its transaction number carries no proven clock time. Intraday
series without a volume source therefore still report `no_volume: true`
honestly instead of a fabricated value. Daily bars (both adapters) are exact
against stored data (357/357 match, 2026-12-14).
