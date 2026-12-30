# App-Wide Data Audit (Read-Only, First Pass)

Date: 2026-12-29 (NPT). Scope: whole application. No code changes in this step.

## 0. Summary

- Pages found: 93 (under `src/app/**/page.tsx`), including 10 mobile pages under `src/app/m/`.
- API routes found: 299 (under `src/app/api/**/route.ts`).
- Cron jobs found: 28 (under `src/app/api/cron/`).
- Database tables found: 103 in the main Turso DB.
- External data providers in use: MeroLagani, official NEPSE direct board, ShareHub, floorsheet sources, broker history, IPO sources, Firebase (chat), Supabase (auth/storage).
- Prior market-data audit + fix already done (S1-S9 deployed, version `48c08a56`). See `MARKET_DATA_ROOT_CAUSE_REPORT.md`, `UNIFIED_DATA_ARCHITECTURE.md`, `IMPLEMENTATION_PLAN.md`.

This first pass is a read-only inventory. Deep per-section verification is NOT complete. Status for most sections is "Not Verified" until checked against a live source.

## 1. Section Inventory (93 pages)

Grouped by area. Mobile variants exist for: dashboard, market, watchlist, portfolio, stock detail, floorsheet-live, broker-analysis.

### Market / Dashboard
- `/` (home)
- `/dashboard`, `/dashboard-modern`, `/new-ui/dashboard`
- `/market`
- `/market-status` (via API)
- `/m/dashboard`, `/m/market`

### Indices / Sectors
- `/sectors`, `/sector-rotation`
- `/indices` (API only)
- `/dow-theory`, `/dow-theory/[index]`, `/dow-theory/stock/[symbol]`

### Stocks / Details
- `/stock/[symbol]`, `/stock-360/[symbol]`
- `/about-stock`
- `/compare`
- `/fifty-two-week` (API)
- `/stock-wise` (API)

### Watchlist / Portfolio / Holdings
- `/watchlist`, `/m/watchlist`
- `/portfolio`, `/portfolio/compare`, `/m/portfolio`
- `/holding`

### Trading / Signals / Strategies
- `/signals`, `/signals/[indicator]/[dir]`, `/signals/performance`
- `/strategies/[id]/[dir]`
- `/trade-plan`, `/trade-plan/[symbol]`
- `/paper-trading`
- `/alerts`
- `/algo`

### Charts
- `/chart`
- `/chart/advanced` (API)
- Advanced Chart 2 (TradingView) embedded in stock pages
- `/price-action/*` (16 sub-pages)

### Broker
- `/broker`, `/broker-analysis`
- `/m/broker-analysis`
- `/smart-money`, `/smart-money/broker/[id]`, `/smart-money/stock/[symbol]`
- `/broker-wise/[brokerCode]` (API)
- `/broker-flow/*` (API)
- `/broker-history/*` (API)

### Floorsheet / Accumulation
- `/floorsheet`, `/floorsheet-live`, `/m/floorsheet-live`
- `/accumulation`, `/accumulation/[symbol]`, `/accumulation/[symbol]/broker/[broker]`
- `/real-floorsheet` (API)

### IPO / Share Apply
- `/ipo`
- `/ipo/issues`, `/ipo/issues/[id]`, `/ipo/calendar`, `/ipo/allotment-check` (API)

### Analytics / Scanners / Engines
- `/ai-analysis`
- `/analysis` (API)
- `/scanner`, `/bullish-scanner`, `/breakout`
- `/mercury`, `/venus`
- `/mfi-intelligence`, `/rsi-intelligence`
- `/probability`, `/relative-strength`
- `/sector-rotation`, `/orderflow`
- `/earth`
- `/level-trading`, `/level-trading/[symbol]`
- `/fundamental/*` (5 pages)
- `/data-analysis`, `/data-name`
- `/axion/*` (API)
- `/engines/*` (API)

### Other
- `/news`, `/chat-room`, `/connect`, `/profile`, `/u/[id]`
- `/login`, `/signup`, `/terms`
- `/demo`, `/about`, `/venus`
- `/notifications`, `/push`

## 2. Data Source Inventory

### External providers
- MeroLagani (stock market data; failed 2026-12-28 12:24 NPT; now has failover)
- Official NEPSE direct board (321 symbols; used as fallback)
- ShareHub (intraday 1-minute candles)
- Floorsheet sources (broker trades)
- Broker history sources
- IPO sources (CDSC/MeroShare-style)
- Firebase Realtime DB (chat)
- Supabase (auth, storage)

### Internal data layer
- `src/lib/dual-source.ts` (MeroLagani + NEPSE merge)
- `src/lib/live-sync.ts` (live sync cron)
- `src/lib/charting/intraday-accumulate.ts` (1-min candles)
- `src/lib/charting/udf.ts` (chart history)
- `src/lib/gateway/market-gateway.ts` (WS/SSE)
- `src/lib/useMarketStream.ts` (client)
- `src/lib/market/board-fallback.ts` (new failover helpers)

### Cron jobs (28)
- `live-sync` (*/2 session)
- `intraday-accumulate` (*/5 session)
- `intraday-eod` (09:25 UTC)
- `daily-archive` (13:00 UTC)
- `daily-catchup` (02:30 UTC)
- `broker-sync`, `floorsheet-sync`
- `ipo-collect`
- `company-fundamentals`
- `indicator-compute`
- `alert-evaluator`, `notify`
- `axion-scan`, `breakout-scan`, `scan-execute`
- `auto-trade`, `auto-trader`, `auto-trader/tick`
- `engine-paper`, `trade-monitor`
- `signal-snapshot`, `signal-backtest`
- `health-check`
- `retention`, `apify-import`, `push-news`

### Sockets / live connections
- WS server (`src/lib/gateway/market-gateway.ts`) — runs only on long-lived Node process; on Cloudflare client uses SSE.
- Client: `useMarketStream` (SSE on Workers).
- No per-component external sockets found in audit (single gateway pattern).

## 3. Database Tables (103, grouped)

Market core: `stocks`, `market_live`, `live_ohlc`, `live_ticks`, `intraday_candles`, `index_daily`, `ohlcv_daily`, `ohlcv_intraday`, `ohlcv_cleaned`, `stock_daily_ohlcv`, `market_status_raw`, `home_index_raw`, `home_page_raw`, `atharv_market_snapshot`, `sync_logs`, `live_sync_state`, `data_quality`.

Broker: `broker_daily_summary`, `broker_daily_agg`, `broker_flow_cache`, `merolagani_broker_daily`, `floorsheet_trades`, `floorsheet_push_log`.

IPO: `ipo_issues`, `ipo_allotment_lookups`.

Fundamental: `company_fundamentals`, `corporate_actions`, `symbols`, `stock_sector_mapping`, `market_calendar`, `nepali_calendar_cache`.

Signals/engines: `signal_daily_snapshot`, `signal_performance_summary`, `indicator_daily_signal`, `probability_forecasts`, `probability_overview_store`, `level_picks`, `level_scans`, `breakout0_signals`, `filtered_signal`.

Paper trading: `paper_*`, `earth_paper`, `mercury_paper`, `venus_paper`, `engine_paper_*`.

Chat/auth: `users`, `sessions`, `otps`, `chat_*`, `fcm_tokens`, `push_subscriptions`, `user_terms_acceptance`, `chart_watchlist`, `user_chart_layouts`, `chart_club_*`.

Admin/ops: `job_runs`, `error_logs`, `healer_log`, `healer_config`, `pipeline_run_log`, `source_snapshots`, `archive` (via `collected_data`), `trade_monitor_*`, `trade_lifecycle_event`, `trade_plan_ledger`, `auto_trade_log`, `algo_*`, `backtest_*`, `agent_*`, `ai_verdict_ledger`, `featured_item_raw`, `sent_news`, `company_news`, `notifications` (via `user_alerts`).

## 4. Known Verified Findings (from prior market-data audit)

- MeroLagani stopped returning stock data at 12:24:48 NPT on 2026-12-28. Root cause: `buildCheckedDailyBars()` returned early and discarded the NEPSE direct board (321 symbols). This froze `stocks`, `live_ohlc`, `intraday_candles`. Fixed by S1-S9 (failover, fast tick, intraday fallback, staleness by value, health view).
- NEPSE Alpha: no permitted public API/socket; robots disallows `/api/*`, `/rest/v1/*`, `/trading/*`. Official data is paid. Kept disabled.
- Daily close 2557.56 vs last minute 2558.28 = same event (incomplete session).

## 5. Per-Section Status (first pass)

Status legend: Verified = checked against a live source with evidence. Partial = partially checked. Not Verified = not yet checked. Unknown = no data found.

| Section | Data Source | Update Method | Status | Notes |
|---|---|---|---|---|
| Dashboard | stocks/market_live | SSE + cron | Partial | Market data path fixed; not re-verified live (market closed). |
| Market Overview | market_live | SSE | Partial | Same. |
| NEPSE Index | index_daily/live_ohlc | cron | Partial | 2026-12-28 row verified. |
| Sensitive/Float/Sector Indices | index_daily | cron | Not Verified | Not checked individually. |
| Live Market | market_live | SSE | Partial | |
| Stock Market Table | stocks | SSE | Partial | |
| Stock Details | stocks + chart | SSE + API | Partial | |
| Watchlist | stocks | SSE | Partial | |
| Portfolio | paper_* + stocks | API + SSE | Not Verified | |
| Gainers/Losers/Turnover/Volume/Transactions | stocks | SSE/API | Partial | Derived from stocks; verify ranking. |
| Market Depth | API | polling | Not Verified | |
| Broker Information | broker_* | cron | Not Verified | |
| Broker-wise Data | broker_flow_* | cron | Not Verified | |
| Share Apply / IPO | ipo_issues | cron (ipo-collect) | Not Verified | |
| Historical Market Data | ohlcv_daily | cron + backfill | Partial | Coverage audited earlier. |
| Historical OHLCV | ohlcv_* | cron | Partial | |
| Intraday Charts | intraday_candles | cron (accumulate) | Partial | lastMinuteAt/incomplete added. |
| Daily Charts | ohlcv_daily | cron | Partial | |
| Advanced Chart 2 | udf history | API | Partial | |
| Analytics | various | API | Not Verified | |
| VSA Sensor | ohlcv | compute | Not Verified | Methodology must not change. |
| Technical Indicators | indicator_daily_signal | cron (indicator-compute) | Not Verified | |
| Floorsheet | floorsheet_trades | cron | Not Verified | |
| Floorsheet Live | floorsheet_trades | polling/SSE | Not Verified | |
| Accumulation | broker_flow | cron | Not Verified | |
| Smart Money | smart-money API | cron | Not Verified | |
| Signals | signal_* | cron | Not Verified | |
| Strategies | algo_* | cron | Not Verified | |
| Paper Trading | paper_* | cron + API | Not Verified | |
| Alerts | user_alerts | cron (alert-evaluator) | Not Verified | |
| AI Analysis | ai_verdict_ledger | API | Not Verified | |
| Mercury / Venus / Earth | mercury/venus/earth_paper | API/cron | Not Verified | |
| MFI / RSI Intelligence | API | API | Not Verified | |
| Probability / Relative Strength | probability_* | cron/API | Not Verified | |
| Level Trading | level_* | cron | Not Verified | |
| Breakout / Scanner | breakout0_signals | cron | Not Verified | |
| Fundamental | company_fundamentals | cron (company-fundamentals) | Not Verified | |
| News | company_news/sent_news | cron (push-news) | Not Verified | |
| Chat Room | chat_* (Firebase) | realtime | Not Verified | |
| Auth / Profile / Terms | users/sessions | API | Not Verified | |

Mobile pages (`/m/*`) mirror desktop equivalents; same status.

## 6. Root Cause Report (known)

- MeroLagani outage froze market data (fixed).
- NEPSE Alpha not usable (disabled).
- Many sections not yet verified against a live source; status "Not Verified" means unknown, not necessarily broken.

## 7. Recommended Next Steps (approval needed)

No further code changes until approved. Proposed order:

1. Deep-audit high-impact sections first: Dashboard, Market Overview, Live Market, Stock Table, Stock Details, Watchlist, Indices, Historical OHLCV, Intraday/Advanced Chart, VSA, Broker, IPO.
2. For each: verify source, last update, DB write, frontend refresh, cross-section consistency.
3. Then lower-impact sections (scanners, engines, paper trading, chat, auth).
4. Produce final verification matrix.

Approval question: should I proceed with deep audit of the high-impact sections first, or audit all sections in one pass (slower, larger report)?

## 8. Rules Followed

- Read-only. No code, schema, or data changes in this step.
- No new collectors, no duplicate services.
- Existing architecture preserved.
- Unknowns marked as "Not Verified"/"Unknown", not guessed.
