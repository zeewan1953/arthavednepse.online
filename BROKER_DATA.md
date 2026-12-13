# Broker data (separate database)

Collector: `scripts/collect-sharehub-brokers.mjs`
Database: `data/broker_history.db` (new, separate)
Adapter: `src/lib/broker_history/db.ts` (read only)
Routes: `/api/broker-history/status`, `/api/broker-history/brokers`

No existing app file or database was opened for writing.

## What could be collected

Public (no login):

- broker directory from `/data/api/v1/broker`: **92 brokers**
  with code, name, TMS URL, website, address and contact list.

Blocked (HTTP 401, recorded, never bypassed):

- `/data/api/v1/floorsheet-analysis/stockwise-broker-analysis/NABIL?duration=1D`
- `/data/api/v1/broker/1`, `/data/api/v1/broker/58`

These are the buy/sell, volume, turnover and history views. ShareHub sells them
with a licence; no login or paywall was bypassed. The broker page on the site
also loads no data API for anonymous visitors, so there is nothing to scrape
there either.

## Tables

| Table | Rows now | Content |
|---|---|---|
| `brokers` | 92 | public directory + contacts JSON + source + time |
| `access_checks` | 13 | every URL tried, HTTP status, allowed or blocked |
| `collection_jobs` | 1 | directory job cursor and status |
| `collection_logs` | few | info and error log |
| `source_metadata` | 1 | last run time |
| `broker_daily_summary` | 0 | ready: buy/sell volume, turnover, net, transactions |
| `broker_stock_activity` | 0 | ready: broker x date x symbol buy/sell |
| `broker_transactions` | 0 | ready: trade-by-trade, buyer/seller broker |

The empty tables are the exact shape of the paid data. When a licence is added
(or when our own floorsheet feed fills them), the same adapter returns them with
no UI change.

## Commands

```bash
node scripts/collect-sharehub-brokers.mjs          # directory + access checks
curl http://127.0.0.1:3000/api/broker-history/status
curl http://127.0.0.1:3000/api/broker-history/brokers
```

## Connecting to the app's broker section

Ready now:

- the database, the read-only adapter and two read-only routes.

Not done, and why:

- The existing broker pages (`/broker-analysis`, `/floorsheet`) were not changed,
  because the current instruction forbids editing existing files.
- To show ShareHub brokers inside them, one of these is needed:
  1. a small edit to those pages that calls `/api/broker-history/brokers`, or
  2. a new page that reuses the existing components.
- Because `broker_daily_summary` is empty (401), no broker buy/sell numbers can
  be shown from ShareHub yet. Showing zeros or sample rows would be fake data.

## Update: analysis filled from the app's own floorsheet

`scripts/collect-broker-analysis.mjs` probes ShareHub once (still **401**,
recorded in `access_checks`), then fills this database from the app's own
live floorsheet API (`/api/floorsheet?symbol=…`), which returns trade-by-trade
rows with buyer/seller broker. Every row carries that source in `source`.

Latest run (2026-12-11):

- 651 symbols tried, **359 with trades**, **30,641 transactions** stored
- 91 `broker_daily_summary` rows, 10,367 `broker_stock_activity` rows
- 90 buyer brokers / 91 seller brokers seen
- One date only (2026-12-11) — the live floorsheet is today-only, so this is
  a daily snapshot layer, not multi-year broker history.

`GET /api/broker-history/activity?symbol=NABIL` now returns per-broker
buy/sell volume and turnover for that stock on the latest date.

## Honest state

- 92 broker names and contacts: collected and verified.
- Broker buy/sell analysis and history from **ShareHub**: **not available**
  without a paid licence (401).
- Broker buy/sell for the latest session from **the app's own floorsheet**:
  collected in this database (see update above). It is not ShareHub data and
  must not be labelled as such.
- Our own app already holds same-day floorsheet data in `data/darisir.db`; that
  can power broker summaries without ShareHub, if wanted.
