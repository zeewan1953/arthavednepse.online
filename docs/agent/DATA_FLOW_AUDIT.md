# Atharv data audit (2026-12-14)

Simple words. Short lines. This note maps every data path in the app before
any warning or change.

## The app today

- API routes: 173 files under `src/app/api`. Of these, 11 are Atharv routes
  (`src/app/api/agent/...`). The rest are chart, broker, floorsheet, IPO,
  company, news, signals, auth, admin and other features.
- Cron routes: 15 (`/api/cron/*`). The main one is `/api/cron/collect`,
  which reads MeroLagani and writes broker rows, floorsheet sync, and
  intraday price points with `volume: null`.
- Background workers: the Atharv worker (`scripts/agent-worker.mjs`, plus
  the browser worker), `live-sync.ts` (30-second server tick), and
  `useLive.ts` on the client.
- External hosts seen in code: MeroLagani (10 hits), `axtionnepse.vercel.app`
  (8, self), nepsense.com (5, news), arthasansar.com (5, news), NEPSE public
  API via `nepseapi.surajrimal.dev` (3, through `src/lib/nepse.ts`),
  ShareHub Nepal (2, robots-restricted `/api/`), NepseTrading (2), plus news
  and weather-style sites. The chat route talks to Anthropic; mail routes
  talk to Resend/Brevo. Those are not market data and stay out of Atharv.
- Databases: two. The chart store (`charting/store.ts`: Postgres, Turso
  libsql, or local SQLite) holds `symbols`, `ohlcv_daily`,
  `corporate_actions`, `source_snapshots`, `data_quality`. The main store
  (`src/lib/db.ts`: Turso or local SQLite) holds `stocks`,
  `stock_daily_ohlcv`, `intraday_candles`, `index_daily`,
  `floorsheet_trades`, `broker_daily_agg`, `merolagani_broker_daily`,
  `company_fundamentals`, `ipo_issues`, and feature tables. No schema
  change is made in this task.

## Who reads what today

| Path | Source of truth | Writes? |
|------|-----------------|---------|
| Chart UDF history (`charting/udf.ts`) | `store.getDailyBars` + NEPSE direct history (`nepse-direct.ts`) merged; intraday from stored 1m candles plus today's NEPSE graph points; ShareHub recent daily only as last fallback | Yes: best-effort intraday persist of graph points |
| Live sync (`live-sync.ts`) | MeroLagani summary plus NEPSE/ShareHub checks (`dual-source.ts`) | Yes: checked daily bars, index rows, intraday ticks |
| Cron collect (`/api/cron/collect`) | MeroLagani summary | Yes: broker daily, floorsheet sync call, intraday price points |
| Stream (`/api/stream`) | MeroLagani summary directly | No (reads only) |
| Floorsheet routes | Stored `floorsheet_trades` + sync route that fetches the page | Sync writes |
| Broker routes | Stored `merolagani_broker_daily`, `broker_daily_agg`, flow cache | Sync/cron writes |
| IPO/company/news routes | Stored tables fed by their own crons/scrapers | Per route |
| Atharv intel (`intel/controller.ts`) | MeroLagani + NepseTrading adapters, verified field by field | Only when both write flags are set (never in this task) |

## What Atharv already serves

- Registry: 8 datasets (`daily-bars`, `intraday-1m`, `market-summary`,
  `indices`, `fundamentals`, `sectors`, `floorsheet`, `broker-summary`)
  and 5 sources with access facts and an authority order per dataset.
- Real adapters today: MeroLagani (daily bars, market summary) and
  NepseTrading (daily bars, market summary). Floorsheet page-1 parsing
  exists but no postback paging. NEPSE official history is used by the
  chart path (`nepse-direct.ts`), not yet as an Atharv adapter.
- The controller already does: source selection by dataset, parallel runs
  with a timeout race, bounded concurrency (default 3), identical-request
  de-duplication, raw observation files (bounded), field-level verification
  with conflict flags, and a two-flag write gate.
- Chart path already guarantees: unknown volume stays `null`, cumulative
  daily volume is never put on a minute candle, session-anchored buckets
  (11:00 NPT), stale-while-revalidate cache (`cachedJson`).

## Gaps before Atharv can be central

1. No single request/response contract for applications. The controller
   result is internal; there is no `/api/agent/data` route.
2. No freshness policy per dataset and no stored-data-first read. The
   controller always collects live; it never reads the verified store.
3. `intraday-1m` stands in for all intraday periods, but no adapter serves
   it. The chart builds 1m/3m/5m/15m/30m/60m from stored minute candles
   and today's graph points. Unknown volume is `null`, honestly.
4. `indices`, `fundamentals`, `sectors`, `broker-summary` have registry
   rows but no Atharv adapter. Stored tables serve them today.
5. `corporate-actions` and `ipo` are not datasets yet.
6. No source health view, no request log route, no rate limit on the
   gateway (the controller has timeouts and bounded concurrency).
7. `h1. The chart reads NEPSE direct history itself. Moving that behind
   Atharv needs a shadow comparison first (this task), then a later switch
   with rollback. Legacy paths stay until then.

## Risk notes

- ShareHub `/api/` is robots-disallowed; the app's existing ShareHub calls
  predate the rule and are flagged, not changed here.
- NEPSE board API needs a signed token (`401` without one). The public
  history calls in `nepse-direct.ts` work today and are not moved.
- MeroLagani floorsheet paging is ASP.NET postback; transaction number is
  not a timestamp, so no per-minute candles come from it.
- `AGENT_DRY_RUN` / `AGENT_ALLOW_WRITES` stay unset. The gateway never
  writes in this task.

## Plan for this task (foundation only)

1. One gateway route: `POST /api/agent/data`, same fail-closed guard.
2. One response shape: dataset, data, sources, fetchedAt, freshness,
   verification, missing fields, error.
3. Stored-first read with a freshness window per dataset; live collect
   only when stale/missing and the caller allows it; stale-while-revalidate
   for repeat calls.
4. Shadow comparison tool that reads the chart's daily path and Atharv's
   answer for the same symbol and reports agreement. No route switch.
5. Tests for the contract, freshness, dedupe, conflict, and auth. Full
   suite, build, and type check. No UI change, no schema change.
