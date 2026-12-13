# Historical market data (public ShareHub endpoints)

Isolated collector. It writes to **`data/historical_market.db`** only.
`data/darisir.db` and `data/chart.db` are never opened for writing, and no app
file was changed for this collector.

## What was found

I opened the public pages in the browser and read the network panel. The
price-history table on `/company/NABIL/price-history` is filled by a public JSON
call that any anonymous visitor receives:

```
GET https://sharehubnepal.com/data/api/v1/price-history?symbol=NABIL&pageSize=10&page=1
```

Parameters that work: `symbol`, `page`, `pageSize` (fixed 10), `from`, `to`.

Response: `data.pageIndex`, `data.totalPages`, `data.totalItems`, `data.content[]`
with `symbol, date, open, high, low, close, volume, turnover, transactions,
averageTradedPrice, change, changePercent, id`.

Depth seen: NABIL 3,404 rows (2012-01-04 → 2026-12-11), NEPSE 6,643 rows,
`NABILPO` 0 rows (not traded).

Other public endpoints:

| Endpoint | Rows | Use |
|---|---|---|
| `/data/api/v1/price-history?symbol=` | per symbol | daily OHLCV, stocks and indices |
| `/data/api/v1/dividend?symbol=` | per symbol | bonus, cash, book closure, FY, status |
| `/data/api/v1/broker?pageSize=10&page=` | 92 | broker directory, TMS URL, address, contacts |
| `/data/api/v1/security/peers/{symbol}` | per symbol | peer list (not collected yet) |
| `/live/api/v1/nepselive/market-status` | 1 | market open/close |
| `/live/api/v2/nepselive/home-page-data` | 182 KB | today's snapshot (not collected yet) |

## What is restricted

| Endpoint | Status | Meaning |
|---|---|---|
| `/data/api/v1/floorsheet-analysis/stockwise-broker-analysis/NABIL` | 401 | broker buy/sell analysis is paid |
| `/data/api/v1/broker/{code}` | 401 | per-broker detail is paid |
| `/data/v1/nepse-data/price-history/...` (documented paid API) | 401 | licence + IP allow-list |
| intraday candles | not offered publicly | their app keeps its own capture |

No login, token, CAPTCHA or paywall is bypassed. Those calls stop at 401 and are
recorded as unavailable.

## Schema (`data/historical_market.db`)

| Table | Content |
|---|---|
| `historical_ohlcv` | daily bars, PK `(symbol, date)`, keeps `source_id`, `retrieved_at`, `quality_status` |
| `corporate_actions` | dividends, unique per symbol + announcement date + FY |
| `brokers` | directory: code, name, TMS URL, website, address, contacts JSON |
| `symbols` | symbol list with source |
| `collection_jobs` | resume cursor, total pages, rows saved, status per job + symbol |
| `collection_logs` | timestamped info/error log |
| `data_quality_reports` | every row that failed an OHLC or date check, with the raw row |
| `source_metadata` | last run start/finish and row count |

Quality rules: bad date, close ≤ 0, high < open/close, low > open/close,
negative volume, future date. A failing row is stored and marked `flagged`, and
the raw JSON goes to `data_quality_reports`; nothing is changed silently.

## Commands

```bash
# one symbol, first 2 pages (test)
node scripts/collect-sharehub-history.mjs --mode=all --symbols=NABIL,ADBL,NICL --max-pages=2

# NEPSE index, full history
node scripts/collect-sharehub-history.mjs --symbols=NEPSE

# every symbol from the sitemap, from 2024-01-01, max 30 pages each
node scripts/collect-sharehub-history.mjs --mode=all --from=2024-01-01 --max-pages=30

# broker directory
node scripts/collect-sharehub-history.mjs --mode=brokers
```

Options: `--from`, `--to`, `--max-pages`, `--delay` (ms, default 350),
`--limit` (symbol count), `--fresh` (ignore the saved cursor).

The collector resumes: `collection_jobs.cursor_page` is saved after every page,
and `INSERT ... ON CONFLICT DO NOTHING` stops duplicates. A second run of the
same range adds no rows.

## Check against our own data

NABIL, 2026-12-10 (the last stock session our chart store has):

| Field | ShareHub | `data/chart.db` bar | Result |
|---|---|---|---|
| Open | 552.5 | 552.5 | match |
| High | 568.0 | 568.0 | match |
| Low | 550.0 | 550.0 | match |
| Close | 555.3 | 555.3 | match |
| Volume | 41,921 | 41,921 | match |
| Trades | 293 | 293 | match |

So the public endpoint is consistent with the NEPSE source we already use.

## Access and licence

- The calls used are the same anonymous calls the public website makes; no
  account or paid licence is used.
- `robots.txt` disallows `/api/` and `/account/`, but not `/data/api/`; it also
  disallows crawlable `?page=` URLs. This collector is not a search crawler and
  keeps one request per ~0.3 s, but the site's Terms of Use and data
  redistribution rights should still be confirmed with Share Hub before this
  database is published or sold.
- Do not re-publish raw ShareHub data as our own. Use it to cross-check our
  NEPSE feed and to fill gaps, with the source column kept.

## Apify crawl (optional)

Dataset `BuvHYwh8Ej7plTqRl` (nepsealpha.com, 150 items at last import) is stored
in `apify_crawl_items` with dataset id, url, title, HTTP status, loaded time,
text, markdown, screenshot URL, source and retrieved_at.
`apify_import_jobs` keeps each import's status and count.

Importers (token from env `APIFY_TOKEN` only, never in code):

```bash
APIFY_TOKEN=... node scripts/collect-apify-dataset.mjs --dataset=BuvHYwh8Ej7plTqRl
# or in-app (market hours):
curl -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/apify-import?dataset=BuvHYwh8Ej7plTqRl
```

`vercel.json` cron calls `/api/cron/apify-import` every 15 minutes during the
NEPSE session (10:45–14:45 NPT, plus 10:00 and 15:15 NPT shots). The importer
only copies items already in the Apify dataset; it does not start a new crawl,
so re-run the actor in Apify when fresh pages are needed.

The provided Apify dataset (`03jXdTbg5ebjJEnVw`) holds only 5 crawled pages:
home, `technical-chart/NEPSE`, `virtual-trading`, `blogs`, `company/MABEL`. It
contains page text, no daily bars. The 5 texts are stored in
`web_crawl_snapshots` for audit. Its input config was `playwright:adaptive`
with `respectRobotsTxtFile: true` and no URL filter, so the crawl stayed small.

`scripts/apify-sharehub-input.json` is a ready input for a wider crawl of the
public company pages. It starts at the homepage and the site sitemap, keeps
depth at 2, crawls only `/company/*`, skips the paid sub-pages
(floorsheet, broker analysis), keeps robots on, blocks ads and media, and
stops at 700 pages. Apify is optional:
the direct collector above is faster and gives full history, because the pages
load their tables from the public JSON API.

## Full-history recheck (new collector)

`scripts/collect-sharehub-history2.mjs` re-reads the live sitemap every run
(**662 symbols** at last check, not a fixed 651) and downloads the complete
listed history per symbol. The server fixes page size at 10, so NABIL alone
is 341 pages / 3,404 rows. After each symbol it writes `symbol_verification`:
server `totalItems`, DB row count, min/max date, and match flag.

Verified so far (server count = DB count):

- NABIL 3,404 (2012-01-01 → 2026-12-11), ADBL 3,405, NICL 2,896 — all match.
- GBD80, GBILD84, MND84, NIFRAUR85, 000011, BSL — server returns 0 rows;
  stored as verified-empty, not failed.
- CMB — 1 row (2019-05-21), match.
- Batch 0 (55 symbols) is running in the background; batches 1–11 remain.
  Each batch resumes from `collection_jobs` cursor, so re-running is safe.

```bash
node scripts/collect-sharehub-history2.mjs --batch-size=55 --batch-index=1 --delay=250
# ... continue batch-index=2 .. 11
node scripts/collect-sharehub-history2.mjs --verify-only --symbols=NABIL,ADBL   # recount only
```

The earlier bounded pass (`--from=2026-09-01 --max-pages=12`) finished
651/651 symbols, but it is **not** full history — e.g. NABIL had only 60 rows
before the full run above.

## Known limits

- Intraday candles are not available from any public call.
- Broker buy/sell analysis, broker history and floorsheet summaries need a paid
  account (401).
- The paid documented API (`/data/api/v1/nepse-data/...`) needs a licence and an
  IP allow-list; it is not used.
- Pagination is 10 rows per page, so a deep history costs many requests; the
  collector caps this with `--max-pages` and resumes later.

## Live sync (market hours, every 30 seconds)

`src/lib/live-sync.ts` runs inside the app server (started from
`src/instrumentation.ts`). While the market is open (10:30–15:00 NPT,
Sun–Thu, see `src/lib/market-hours.ts`) it fetches MeroLagani once every
30 seconds and writes to `data/darisir.db` (primary key upserts — repeats
overwrite the same row, never duplicate). If the payload hash is unchanged,
all writes are skipped. `/api/live` reads only the database in the normal
case, so browser tabs never fetch the source themselves.

Manual trigger / status: `GET /api/cron/live-sync` (needs `CRON_SECRET`
as a Bearer token when set). On Vercel, `vercel.json` cron calls the same
route every minute (the 30-second timer only lives in the local server).

## Dual source: NEPSE direct + ShareHub (accuracy first)

`src/lib/dual-source.ts` merges all live sources before anything is kept:

- **NEPSE direct API** (`@rumess/nepse-api`): index + sub-indices every tick,
  and the live board when it has rows. After close its live board is empty —
  that is treated as "no data", never as zeros.
- **ShareHub public API**: `price-history` page 1 per traded symbol checks
  today's close + volume. Full history still comes from
  `scripts/collect-sharehub-history2.mjs` into `historical_market.db`.
  Broker detail endpoints return 401 (paid) — not bypassed, not faked.
- **MeroLagani board**: the 30-second live prices / turnover OHLC / brokers.

Keep rule: a bar passes hard checks (close > 0, high >= open/close,
low <= open/close, volume >= 0, no future date) or it is dropped and reported.
A broken high/low is repaired only from real traded values (open/close).
Two sources must agree within 0.5% on price (1% on quantity); disagreement
keeps the live value and is reported. Report endpoint:
`GET /api/system/data-sources`. Manual tick: `GET /api/cron/live-sync`.

Verified 2026-12-11 close: ShareHub checked 360 symbols — close and volume
matched 360/360. 3 debenture bars had source high/low below the close; the
high/low was repaired from the real open/close, then re-checked clean.
