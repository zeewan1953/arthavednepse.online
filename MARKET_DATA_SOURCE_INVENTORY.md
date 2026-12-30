# Market Data Source Inventory (read-only audit)

Date: 2026-12-28 (audit run at ~02:40 NPT on 2026-12-29).
Scope: `Action_Nepse_Combined`. No code, schema or data was changed.

All numbers below come from the live Turso database and `sync_logs`, read only.

## 1. Provider inventory

| Data type | Current source | API / connection | Backend service | DB table | Frontend sections | Update mechanism | Actual status (28 Dec 2026) |
|---|---|---|---|---|---|---|---|
| Live board: LTP, %chg, volume, turnover, OHLC | MeroLagani | `merolagani.com/handlers/webrequesthandler.ashx?type=market_summary` | `src/lib/merolagani.ts` → `src/lib/live-sync.ts` | `stocks`, `live_ohlc`, `stock_daily_ohlcv`, `market_live(source=merolagani)` | dashboard, market, watchlist, portfolio, sectors, compare, index badge, summary bar, chart HUD | in-process timer + cron `*/2 5-9 * * 1-5` | **FAILING** since 12:24:48 NPT: `MeroLagani returned no stock data` (5 failed runs, last 12:25:58) |
| Same live board, second source | NEPSE direct (`@rumess/nepse-api`) | `getLiveMarket()`, `getNepseIndex()`, `getNepseSubIndices()` | `src/lib/dual-source.ts` | used for verify + `index_daily` | same as above when merge succeeds | inside every live-sync run | WORKING at last run: 321 symbols seen; but its rows are dropped when MeroLagani is empty |
| Daily OHLCV (verified bars) | MeroLagani primary, ShareHub + NEPSE direct verify | ShareHub `/data/api/v1/price-history` | `buildCheckedDailyBars()` | `stock_daily_ohlcv` | charts 1D/1W/1M, scanners, analytics | every live-sync run | 149,813 rows, 504 symbols on 2026-12-28, last write 12:26 NPT |
| Index + sub-index values | NEPSE direct, MeroLagani indices table | `getNepseIndex`, `getNepseSubIndices` | `dual-source.ts` → `live-sync.ts` | `index_daily` (182 rows) | NEPSE Index card, sector indices, HUD | every live-sync run | `index_daily` 2026-12-28: O 2571.90 H 2576.33 L 2546.46 C 2557.56 (full day) |
| 1-minute intraday candles | ShareHub live graph | `/live/api/v1/daily-graph/index/candle/{INDEX}` and `/company/{SYMBOL}` | `src/lib/charting/intraday-accumulate.ts`, `intraday-recover.ts`, `udf.ts` | `intraday_candles` (336,093 rows) | Advanced chart, level-trading chart, VSA, intraday scanners | cron `*/5 5-9 * * 1-5` (new, not deployed) + live-sync | **STOPPED** at 12:25 NPT on 2026-12-28 (282 symbols, NEPSE INDEX 11:00–12:24, 85 of 240 minutes) |
| Trading-chart data (separate) | NepseTrading | `nepsetrading.com/api/chart-data` | `src/app/api/nepsetrading/route.ts` | none (proxy only) | 4 UI call sites | on request | proxies upstream; not stored, not part of the chart DB |
| Floorsheet, broker daily | `zeutonx/NEPSE-Data` GitHub CSV, MeroLagani floorsheet | raw.githubusercontent CSV, `Floorsheet.aspx` | `broker-daily-sync.ts`, `/api/cron/floorsheet-sync` | `floorsheet_trades`, `merolagani_broker_daily` | floorsheet, broker pages | cron 15:10 / 18:45 / 08:15 NPT | not checked this run |
| News, fundamentals | MeroLagani, ShareSansar, CorporateKhabar, Nepalipaisa, Arthasansar | HTML scrape | `/api/news`, `fundamental-source.ts` | `company_news`, `company_fundamentals` | news, fundamentals | on request / cron | not in scope of live prices |
| NEPSE Alpha board | NEPSE Alpha | public HTML page only (`/live-market`) | `src/lib/ingest/nepsealpha.ts` + `runner.ts` | `market_live(source=nepsealpha)` | gateway channel `nepsealpha` | 5 s timer, opt-in | **OFF**: `NEPSEALPHA_ENABLED` is not set; `market_live` has 0 nepsealpha rows |

## 2. Transport inventory

| Layer | File | Status |
|---|---|---|
| Gateway state + diff/publish | `src/lib/gateway/market-gateway.ts` | present. Channels: `unified`, `merolagani`, `nepsealpha` |
| SSE stream | `src/app/api/stream/market/route.ts` | present, works on Workers |
| WebSocket server | `src/lib/gateway/ws-server.ts` | present, but needs a long-lived Node port. On Cloudflare Workers it cannot listen, so the client falls back to SSE |
| Broker ingest workers | `src/lib/ingest/runner.ts` | present, disabled (NEPSE Alpha off) |
| Cron routes | `src/app/api/cron/*` (27 routes) | present. `intraday-accumulate` and `intraday-eod` are new and **not deployed yet** (`wrangler.jsonc` has the new triggers, production version is older) |

## 3. Duplicate / overlapping systems found

1. Three ways to read the same live board: SSE `/api/stream/market`, `/api/live` (poll, also mirrored from the socket by `useLive.ts`), and the optional WS port. The socket path is shared; `/api/live` is now a fallback, not a source.
2. Two intraday collectors: `intraday-accumulate.ts` (bulk, every 5 min) and `live-sync.ts` (per run). Both write `intraday_candles`. The new single-flight lock stops double work, but the live-sync path still stops when MeroLagani fails.
3. Overlapping board endpoints: `/api/live`, `/api/market-all`, `/api/nepse-summary`, `/api/indices`, `/api/nepsetrading` all return market values from different paths; not all read the gateway.
4. Two "index" storages: `index_daily` (index values) and `intraday_candles` symbol `NEPSE INDEX` (minutes). They are filled by different sources, so their last values can differ (see ROOT_CAUSE).
5. `market_live` is a per-source table, but only MeroLagani writes it. NEPSE Alpha never writes because it is off.
6. Unused / stale: `ohlcv_daily` (659,287 rows) vs `stock_daily_ohlcv` (149,813 rows) — two daily stores exist; charts read `stock_daily_ohlcv`.

## 4. Row counts (Turso, read-only)

| Table | Rows | Note |
|---|---|---|
| `symbols` | 807 | chart symbol master |
| `stocks` | 545 | 402 with LTP > 0; last write 12:26 NPT |
| `live_ohlc` | 411 | day OHLC per symbol |
| `stock_daily_ohlcv` | 149,813 | daily bars, latest 2026-12-28 |
| `ohlcv_daily` | 659,287 | older daily store |
| `index_daily` | 182 | index days |
| `intraday_candles` | 336,093 | 1-minute bars, newest 2026-12-28 12:25 NPT |
| `market_live` | 361 | all `merolagani` |
| `sync_logs` | 592 | last 36 h: 107 runs |

## 5. Secrets

No token or key is written in this report. `TURSO_*`, `CHART_TURSO_*`, `CRON_SECRET`, `NEPSEALPHA_*` (if used) stay in `.env.local` only.
