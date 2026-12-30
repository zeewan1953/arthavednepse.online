# Unified Data Architecture (minimal-change proposal)

Date: 2026-12-28. Proposal only. Nothing changed.

## 1. Principle

Keep the existing shape. One writer path, one database, one gateway, one socket transport for the browser. No new collector, no new table, no new socket.

```
MeroLagani live board ─┐
NEPSE direct board ────┼─► live-sync.ts (single flight, fast tick ≤5 s)
ShareHub live graph ───┤        │
NEPSE live board ──────┘        ▼
                        Turso (stocks, live_ohlc, stock_daily_ohlcv, index_daily, intraday_candles, market_live)
                                │
                        market-gateway.ts (diff + sequence)
                                │
                        SSE /api/stream/market  (WS only where a Node port exists)
                                │
                        useMarketStream.ts (shared state, used by every page)
                                │
                  charts (UDF history + last-bar tick) and all tables/cards

NEPSE Alpha (optional, off): HTML page only, or paid API with owner's key → market_live(source=nepsealpha)
```

## 2. Source policy (to be approved)

| Data type | Primary | Secondary | Fallback | Validation |
|---|---|---|---|---|
| Live LTP / change | MeroLagani board | NEPSE direct live board | last valid value, marked `stale` with its timestamp | ltp > 0, symbol valid, OHLC ordering |
| Day OHLC / volume / turnover | MeroLagani turnover rows | NEPSE direct OHLC | last valid value, marked stale | high ≥ max(o,c), low ≤ min(o,c) |
| Daily OHLCV (close of day) | MeroLagani + NEPSE direct | ShareHub verify (sample) | stored bar | hard checks + 0.5% price / 1% qty tolerance |
| Index / sub-index daily | NEPSE direct + archive | stored `index_daily` | last valid | open > 0, high ≥ close ≥ low |
| 1-minute candles | ShareHub live graph (index candle, company ticks) | NEPSE direct live board minute close (price only, volume unknown) | unchanged earlier rows | session minute only, OHLC ordering, no fill |
| NEPSE Alpha | none today | paid API if key given | — | same checks, source tag kept |

Priority is by dataset, not a global "best source". A source that fails a tick is skipped for that tick, not for the day.

## 3. Failover rule inside one tick

1. Fetch MeroLagani board (short timeout, 4 s).
2. Fetch NEPSE direct board once.
3. If both empty → write nothing, set `lastError`, keep old rows, mark `stale`.
4. If MeroLagani empty → build bars from NEPSE direct rows, tag `source=nepse-direct`.
5. Verification (ShareHub) runs on a rotating sample of 20 symbols per tick; full check stays on the daily close.

## 4. Timeframe consistency rule

All timeframes come from the same 1-minute store. Daily and intraday must agree:

- While the session is open: the daily bar's `close` is the last minute close; both move together.
- After close: the day's official close wins. If the intraday series ends before 15:00, the intraday payload carries `lastMinuteAt` and `incomplete: true`; the chart shows "last 12:24" and does not present 2558.28 as the day close.
- A 45m chart with only 2 bars is shown as "2 bars of 4" rather than looking broken.

## 5. Staleness and freshness

Add to gateway frames and `/api/live`:
- `valuesUpdatedAt` (when the underlying board values were written),
- `stale` (true when `now − valuesUpdatedAt` > 2× sync interval or the source failed the last tick),
- `source` per row/tick.

The client computes "Live / Stale / Cached" from `valuesUpdatedAt`, not from ping age.

## 6. NEPSE Alpha in this architecture

- Default: off. No code change needed while no key exists.
- If a paid API key is provided: small adapter `src/lib/ingest/nepsealpha-api.ts` writes the same standard rows through `upsertMarketLive("nepsealpha", …)`; add to the rotation only after it passes the comparison check.
- Never on `/api/*` or `/rest/v1/*` HTML scraping.

## 7. Database

No new tables and no migration for the core fixes. Existing keys are enough: `stocks(symbol)`, `live_ohlc(symbol)`, `stock_daily_ohlcv(tradeDate, symbol)`, `index_daily(indexName, tradeDate)`, `intraday_candles(symbol, ts)`, `market_live(symbol, source)`.
