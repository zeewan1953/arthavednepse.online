# Chart Data Layer (Phase 1–2)

The chart data lives in its own database. The app database (`data/darisir.db`, SQLite)
is never opened by this layer.

## Where the data goes

| Setting | Database |
|---|---|
| `CHART_DATABASE_URL` set (Neon / Supabase) | PostgreSQL, schema in `db/chart/schema.pg.sql` |
| not set | local file `data/chart.db`, schema in `db/chart/schema.sqlite.sql` |

Timestamps are stored in UTC. Daily bar time for the chart is 00:00 UTC of the trade date.

## Commands

```bash
# 1. create tables + load every instrument from the NEPSE source
curl -X POST http://127.0.0.1:3000/api/admin/chart/setup \
  -H "Authorization: Bearer $CRON_SECRET"

# 2. backfill real daily history (idempotent; re-running never duplicates)
curl -X POST "http://127.0.0.1:3000/api/admin/chart/backfill?limit=400&kind=stock" \
  -H "Authorization: Bearer $CRON_SECRET"

# 3. retry only the symbols that still have no bars
curl -X POST "http://127.0.0.1:3000/api/admin/chart/backfill?only_missing=1&limit=400" \
  -H "Authorization: Bearer $CRON_SECRET"

# 4. retry a fixed list
curl -X POST "http://127.0.0.1:3000/api/admin/chart/backfill?symbols=SCB,SBI" \
  -H "Authorization: Bearer $CRON_SECRET"

# 5. NEPSE index daily bars (real index OHLC, not stock history)
curl -X POST "http://127.0.0.1:3000/api/admin/chart/index-backfill?index=58&symbol=NEPSE%20INDEX" \
  -H "Authorization: Bearer $CRON_SECRET"

# 6. counts
curl http://127.0.0.1:3000/api/admin/chart/status \
  -H "Authorization: Bearer $CRON_SECRET"
```

## Live refresh

The index job is safe to run at any time (every write is an upsert) and it
accepts `GET`, so a scheduler can call it:

```bash
curl "http://127.0.0.1:3000/api/admin/chart/index-backfill" \
  -H "Authorization: Bearer $CRON_SECRET"
```

Run it once after the market close (about 15:30 NPT). The route returns
`barsWritten`, `flagged`, `quarantined` and `rawSnapshotSaved`.

Every call also stores the untouched NEPSE response in `source_snapshots`
(source, endpoint, fetched_at, rows, sha256 hash, raw JSON). The same payload is
stored once, so a daily rerun does not grow the table. This is the fallback for a
future source outage: the raw rows can be replayed without calling NEPSE.

`/api/admin/chart/status` now lists `snapshots` per source with the last fetch
time.

## Public chart API (read only)

| Endpoint | Purpose |
|---|---|
| `/api/chart/udf/config` | resolutions, search support |
| `/api/chart/udf/time` | server time |
| `/api/chart/udf/symbols?symbol=` | symbol info (timezone, session, pricescale) |
| `/api/chart/udf/search?query=` | symbol search by code or company name |
| `/api/chart/udf/history?symbol=&resolution=1D|1W|1M` | bars; `s:"ok"`, `s:"no_data"` + `nextTime`, `s:"error"` |
| `/api/chart/quotes?symbols=A,B` | last saved session for each symbol |

Weekly and monthly bars are built from the same daily rows (week starts Sunday).
No intraday history is served: it was never captured.

## Data rules

- Source: nepalstock.com.np through `@rumess/nepse-api`.
- Each bar keeps `source`, `fetched_at` and `status`.
- A bar that breaks a hard rule (missing OHLC, low ≤ 0, future date) is quarantined and not written.
- A soft issue (circuit limit over 10%, turnover mismatch, date outside our holiday list) marks the bar `flagged` and keeps it visible.
- Missing volume is stored as NULL, never as 0.
- One source only: nothing is called "verified" until a second source confirms it.

## Security

- `CRON_SECRET` in `.env.local` protects every `/api/admin/chart/*` route.
- With no secret, only `NODE_ENV=development` and loopback callers are accepted.
- `setup` is limited to 3 calls per minute, `backfill` to 2 per minute; public endpoints are rate limited too.

## Known limits

- NEPSE index daily history comes from `/api/nots/index/history/58` through
  `index-backfill` (231 bars, 2025-12-10 .. 2026-12-11). The old index graph
  endpoint still answers 401, so do not use it.
- Sector-index history is still missing: the `exchangeIndexId` of each sector
  index is not verified yet.
- No intraday OHLC exists for stocks.
- Some listed symbols have no provider id, so their history is missing until the source exposes it.
