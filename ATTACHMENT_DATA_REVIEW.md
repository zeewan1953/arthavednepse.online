# Review: attached NEPSE API package (2026-12-12)

The five attached files were checked before any of their data was used.
Nothing from the app's own databases was changed by the review itself.

## What the attachments contain

| File | Content | Usable data? |
|---|---|---|
| `README.md` | Docs for an unofficial Python wrapper, endpoint list, CSV schema | No market data |
| `requirements.txt` | `httpx`, `pydantic`, `pandas`, `python-dotenv` | No |
| `robots.txt` | Static text for a GitHub Pages site | No |
| `market_status.txt` | The word `false` | No |
| `test_client.py` | A test script for the wrapper | No |

So the package has **no prices, no bars and no symbol list**. It is documentation only.

## Check of the published data site

The README points at `github.com/shubhambelbase/nepse-api` (checked 2026-12-12):

- the repository holds 25 files and about 24 KB in total;
- `data/` holds only `index.json` (a placeholder written by the workflow);
- every data URL returns **404**: `live/2026-12-11_live_quotes.csv`,
  `company/companies.csv`, `historical/NABIL_historical.csv`,
  `indices/INDEX_history.csv`, `summary/2026-12-10_sector_summary.csv`;
- GitHub Pages returns 404 too;
- only one branch exists (`main`), so there is no data branch.

**Decision: none of its data is imported.** There is nothing to import, and a
dead mirror must not be used as a source.

## What was taken from it

The source code names NEPSE endpoints that our app did not call yet, in
particular:

```
GET /api/nots/index/history/{exchangeIndexId}?size=&page=0
GET /api/nots/graph/index?indexCode=&from=&to=     (returns [])
GET /api/nots/security/floorsheet/{symbol}
```

The first one was tested read-only against the live NEPSE host. It returns real
index OHLC rows (open, high, low, close, turnover, volume, trades) and it does
not answer 401, unlike the index graph endpoint our chart notes mention.

### Sample from the live endpoint

```
/api/nots/index/history/58?size=500&page=0
rows: 231, totalElements: 231, pages: 1
first: 2026-12-11  O 2595.77 H 2602.56 L 2588.02 C 2591.50  turn 3,177,693,943  vol 7,489,931  trades 31,082
last : 2025-12-10  O 2613.84 H 2618.53 L 2596.70 C 2609.03  turn 3,689,864,360  vol 7,172,659  trades 90,492
```

Close 2591.50 matches the NEPSE index value the dashboard shows for that day.

## What was added to our own data

New admin route: `POST /api/admin/chart/index-backfill` (same `CRON_SECRET`
guard and rate limit as the other admin jobs).

- Source: `/api/nots/index/history/58`, nothing generated.
- Symbol written: `NEPSE INDEX` (already in `symbols`, kind `index`).
- Field map: `openIndex → open`, `highIndex → high`, `lowIndex → low`,
  `closingIndex → close`, `closingIndex - absChange → prevClose`,
  `turnoverVolume → volume`, `turnoverValue → turnover`,
  `totalTransaction → trades`, `source = "nepse index history"`.
- Every row passes `validateDailyBar`. The turnover-vs-volume cross-check is
  skipped for index rows: for an index the volume and turnover cover all stocks,
  so `turnover ≈ volume × index level` is not a valid test.
- The same `flag`/`quarantine` rules apply. A `not_a_trading_day` warning is kept
  as a warning, as with stock bars.

Result of the run (local `data/chart.db`):

```
sourceRows 231, barsWritten 231, quarantined 0
status: ok 222, flagged 9
flags left: not_a_trading_day (9 dates outside our local holiday list)
NEPSE INDEX bars in ohlcv_daily: 231, 2025-12-10 .. 2026-12-11
```

The old stock history is untouched: `ohlcv_daily` still holds 93,750 stock bars.

The route also accepts `GET` for a scheduler and writes the untouched response to
the new `source_snapshots` table (source, endpoint, rows, sha256, raw JSON). The
same payload is stored once only. A second call returns
`rawSnapshotSaved:false` and keeps the table small.

Read-back through our own API:

```
/api/chart/udf/history?symbol=NEPSE%20INDEX&resolution=1D&countback=5
s:"ok", o 2610.84 … 2595.77, h 2610.85 … 2602.56, l 2591.76 … 2588.02, c 2596.16 … 2591.50
```

## Not taken, and why

- No CSV/JSON from the mirror: all 404, so no second source to compare against.
- No sector-index history yet: we know the NEPSE id is 58, but the
  `exchangeIndexId` of each sector index is not in the package, and guessing it
  would write wrong bars. That needs a verified id list first.
- No intraday data: the package has no intraday capture and NEPSE still has none.

## Next step if wanted

Find the real `exchangeIndexId` for each sector index (from the official index
list), then call the same route once per id with its symbol. The route already
accepts `?index=<id>&symbol=<symbol>`, so no new code is needed for that.
