# Atharv central gateway — foundation (2026-12-14)

Simple words. Short lines. One door for app data. Stored data first.
Live collect only when the caller allows it. No writes. No UI change.

## 1. Existing application data flow

See `DATA_FLOW_AUDIT.md`. In short: 173 API routes. Chart reads the
chart store plus NEPSE direct history. Live sync and cron collect read
MeroLagani and write checked rows. Broker, floorsheet, IPO, company and
news routes read their own stored tables. Atharv had a registry, two
adapters, and a verify step, but no door for applications.

## 2. New gateway shape

`Application -> Atharv gateway -> stored verified data -> approved
sources (MeroLagani, NepseTrading) -> field verification -> application`

- Route: `POST /api/agent/data` (plus `GET` for the dataset list).
  Same fail-closed guard as all agent routes: production without
  `CRON_SECRET` denies every call. The secret never reaches the browser.
- Core: `src/lib/agent/intel/gateway.ts`, function `requestData`.
  It reuses `runRequest` (parallel sources, timeout race, bounded
  concurrency, de-duplication, raw files) and `verifyBatch`. It never
  passes a writer, so `AGENT_ALLOW_WRITES` cannot turn on from here.
- Read order: stored rows first. Fresh window per dataset (30s daily
  and intraday, 60s indices and broker, 5m floorsheet meta, 1h corporate
  actions). A completed past range is fresh when the store reaches its
  latest trading day. Only then, with `allowCollect: true`, does it
  collect live and merge. Conflicts stay `null` values with a conflict
  note. Unknown intraday volume stays `null`, never 0.
- Intraday: real 1-minute rows through `aggregateRealIntraday`
  (session-anchored buckets). Minutes allowed: 1, 3, 5, 15, 30, 60.

## 3. Request and response

Request: `dataset`, `symbol` or `symbols`, `timeframeMinutes`,
`from`, `to`, `days`, `allowCollect`, `requireFresh`.

Response: `ok`, `provider: "Atharv"`, `dataset`, `params`, `data`,
`source`, `dataTimestamp`, `freshness` (fresh/stale/missing/unknown),
`verification` (verified/stored/conflict/incomplete/none/unsupported),
`missingFields`, `collected`, `fromCache`, `error`, `notes`.

## 4. Datasets supported now

- `daily-bars` — stored `ohlcv_daily` first; live collect from
  MeroLagani and NepseTrading when allowed.
- `intraday` — stored 1-minute candles, aggregated to 1/3/5/15/30/60.
  Volume is `null` unless a real per-minute source is approved later.
- `indices` — stored `index_daily`.
- `broker-summary` — stored verified rows (`getBrokerDailySummary`).
- `floorsheet-meta` — stored trade count per day. Full trade rows stay
  on the legacy floorsheet routes for now.
- `corporate-actions` — stored rows, freshness unknown.

## 5. Not yet supported

- `fundamentals`, `sectors` (registry rows exist; stored tables serve
  them today, no gateway read yet).
- `ipo`, `company` detail, `news`, signals and indicators (feature
  tables; not market-data collection).
- Live intraday volume (no permitted free source exists).
- Floorsheet paging past page 1 (ASP.NET postback; transaction number
  is not a timestamp).
- NEPSE official history as an Atharv adapter (chart uses it directly
  today; board API needs a signed token).

## 6. Application routes migrated

None. By design. This task is the foundation: audit plus gateway plus
tests. The chart, live sync, cron and stream keep their current paths
until each one passes a shadow comparison.

## 7. Routes still on legacy providers

All of them: chart UDF (`udf.ts`), history, market-overview, stream,
live sync, cron collect and broker sync, floorsheet sync, broker
routes, IPO/company/news routes. Each keeps a rollback path: nothing
was removed or rewired.

## 8. Accuracy and performance (live check)

Production build, real request with token, `daily-bars` for NABIL,
5 days: 200, three stored rows (2026-12-10/11/14), `source:
stored:ohlcv_daily`, `verification: stored`, `collected: false`,
no network collect. Without a token: `401`. The answer took one
stored read; the chart's stale-while-revalidate cache still serves
repeat chart loads, so no added lag.

Shadow comparison of Atharv-collected daily bars against stored rows
was proven earlier (Stage 2): 280 shared symbols agreed exactly,
77 only in MeroLagani. That evidence stands; a fresh shadow run per
route is still needed before any switch.

## 9. Security and limits

- Fail-closed auth on the new route; covered by the route-walk test.
- No secret in logs, errors, or responses.
- Robots and access rules unchanged. No CAPTCHA, paywall, or token
  bypass. No new external calls beyond the two approved adapters.
- Gateway cache: stale-while-revalidate is inherited from the chart
  cache for chart loads; the gateway itself reads the store each time
  and relies on the controller de-duplication for in-flight calls.
- No request log route yet; raw observations stay in bounded JSONL
  files under `data/agent/intel/raw/`.
- `intraday` has no live collect: it returns stored bars or an honest
  missing/stale answer. `requireFresh: true` turns stale into `ok:
  false` with a clear error.

## 10. Remaining work (needs approval, in order)

1. Shadow-compare gateway daily-bars vs chart path for all listed
   symbols over a full trading day; publish the diff.
2. Switch the chart daily read to the gateway behind a flag, keep the
   legacy merge as rollback. Then intraday, indices, broker, floorsheet.
3. Add gateway reads for fundamentals and sectors; add `ipo` last.
4. Add a request log and per-source health to the status route.
5. Decide on a licensed per-minute volume source (ShareHub minute
   package or a paid NepseTrading feed) before claiming volume.

Tests: `tests/agent/gateway.test.ts` — 15 tests, all pass. Full agent
and charting suites: 269 passed, 5 skipped (live-browser tests off by
design). Build passes. Type check: only the 83 known pre-existing
errors remain.
