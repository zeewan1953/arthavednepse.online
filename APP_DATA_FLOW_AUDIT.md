# App-Wide Data Flow Audit — Existing Functions to Data Pipeline

Date: 2026-12-29 (NPT). Status: Audit only. No code changed. No new sections created.

## Purpose

Map every existing application function to its required data inputs. Identify why data is not reaching each function. Propose fixes using the existing pipeline (dual-source, gateway, live-sync). Do not create new user-facing sections.

## Existing Data Pipeline (already built)

```
Authorized Sources (MeroLagani, NEPSE direct, ShareHub public)
        |
        v
dual-source.ts (buildCheckedDailyBars — validation + reconciliation)
        |
        v
live-sync.ts (syncLiveOnce — writes to DB, hash-based change detection)
        |
        v
Database (stocks, market_live, stock_daily_ohlcv, index_daily, ohlcv_daily, intraday_candles, broker tables)
        |
        v
gateway/market-gateway.ts (tickMarketGateway — reads DB, publishes deltas via WebSocket/SSE)
        |
        v
Existing API routes (/api/live, /api/nepse-summary, /api/chart/udf/history, /api/broker-*, etc.)
        |
        v
Existing UI pages (Dashboard, Chart, Broker Analysis, etc.)
```

## Section 1: Dashboard

**Route:** `/dashboard`

**Required data:**
- NEPSE Index (current value, change, % change, high, low, prev close)
- Live stock prices (LTP, % change, volume, open, high, low)
- Top gainers/losers
- Sector indices
- Market summary (turnover, transactions)
- News

**Current data providers:**
- `/api/nepse-summary` → NEPSE direct feed → live-sync status → DB index_daily fallback
- `/api/movers` → stocks table
- `/api/indices` → index_daily table
- `/api/news` → company_news table (EMPTY — 0 rows)

**Update mechanism:** SSE (NEPSE tick) + 60s poll for movers, 10s poll for live

**Problems:**
1. NEPSE Index HUD falls to `index_daily` last row when market is closed. 173 of 182 index_daily rows are invalid (weekends, flat, wrong OHLC). HUD may show stale/invalid value.
2. `company_news` is empty (0 rows). News section has no backing data.
3. Stock detail page loads once, no auto-refresh during session (Group G).

**Proposed fix (using existing pipeline):**
- Apply Stage 5 HUD/DB fallback guard (validate rows in-memory before serving).
- Wire `/api/news` to an authorized source or mark as "Pending — source required".
- Add refresh to stock detail page.

---

## Section 2: Market Overview

**Route:** `/market`

**Required data:**
- Live stock prices (all symbols)
- Market status (open/closed)
- Sector data

**Current data providers:**
- `/api/live` → stocks table + market_live table (via gateway)
- `/api/market-all` → stocks table + ohlc map

**Update mechanism:** 10s poll (live), 30s poll (market-all)

**Problems:**
1. Polling only, no SSE/tick-level updates. Acceptable but not real-time.
2. `market_live` table has 361 rows (live board snapshot). Updated by live-sync.

**Proposed fix (using existing pipeline):**
- No changes needed. Existing polling + gateway SSE is sufficient.
- Ensure `market_live` is populated by live-sync (already done).

---

## Section 3: Advanced Chart

**Route:** `/chart`

**Required data:**
- Historical OHLCV candles (all timeframes: 1m, 2, 3, 5, 10, 15, 30, 45, 60, 1D, 1W, 1M)
- Live candles (1m during market hours)
- Volume
- Index data (for NEPSE INDEX symbol)

**Current data providers:**
- `/api/chart/udf/history` → `ohlcv_daily` table + `intraday_candles` table + `index_daily` table

**Update mechanism:** SSE + live ticks (via gateway)

**Problems:**
1. `index_daily` has 173 invalid rows. Chart may show invalid index candles.
2. Intraday candles (1m) only available for dates when collection ran. No backfill possible.
3. `intraday_candles` has 337,634 rows. Max ts 1798449240 (~2026-12-28). Stale when market closed.
4. `ohlcv_daily` has 209 incomplete rows (missing OHLC fields).

**Proposed fix (using existing pipeline):**
- Apply Stage 5 validation to `realDailyRows` filter in `udf.ts`/`store.ts`.
- Ensure intraday accumulation runs via cron (Stage 2 dispatch fix).
- Quarantine incomplete rows (Group B) when approved.

---

## Section 4: Broker Analysis

**Route:** `/broker-analysis`

**Required data:**
- Floorsheet transactions (740,939 rows)
- Broker-wise buy/sell data (merolagani_broker_daily: 1,814 rows)
- Broker daily aggregation (broker_daily_agg: 213,588 rows)
- Broker flow calculations (broker_flow_cache: 2 rows, stale since 2026-12-11)
- Broker daily summary (broker_daily_summary: 0 rows — EMPTY)

**Current data providers:**
- `/api/broker-analysis` → broker_daily_agg, floorsheet_trades
- `/api/broker/*` → merolagani_broker_daily
- `/api/broker-flow/*` → broker_flow_cache
- `/api/accumulation/*` → accumulation_daily_decision

**Update mechanism:** cron broker-sync/floorsheet-sync (every 2 min during session via worker.ts)

**Problems:**
1. `broker_daily_summary` is empty (0 rows). The aggregation was never implemented.
2. `broker_flow_cache` is stale (2 rows, last updated 2026-12-11). The refresh cron may not be running (Stage 2 issue).
3. `merolagani_broker_daily` has 1,814 rows (last date 2026-12-23). Stale by 6 days.

**Proposed fix (using existing pipeline):**
- Wire `broker_daily_summary` aggregation into existing broker-sync cron.
- Fix broker-flow cache refresh (Stage 2 dispatch fix).
- Ensure broker-sync runs in production (Stage 2 dispatch fix).

---

## Section 5: VSA Sensor

**Route:** `/about-stock` (contains VSA analysis)

**Required data:**
- Historical OHLCV candles (via `/api/chart/udf/history`)
- Floorsheet data (via `/api/about-stock/floorsheet`)
- Stock metadata (via `/api/security/[symbol]`, `/api/stocks`)
- Scan universe (via `/api/scan/universe`)

**Current data providers:**
- Same as Chart (ohlcv_daily, intraday_candles) + floorsheet_trades + stocks

**Update mechanism:** On load (no auto-refresh)

**Problems:**
1. No auto-refresh during session. Data may be stale.
2. Depends on Chart data which has invalid index rows.

**Proposed fix (using existing pipeline):**
- Add auto-refresh (poll/SSE) to about-stock page.
- Apply Stage 5 validation to chart data.

---

## Section 6: Technical Analysis

**Route:** `/signals` (and related pages)

**Required data:**
- Historical OHLCV (ohlcv_daily)
- Technical indicator calculations
- Signal generation (signal_daily_snapshot: 2,807 rows)

**Current data providers:**
- `/api/signals/*` → signal_daily_snapshot, ohlcv_daily
- `/api/indicator-scan` → ohlcv_daily

**Update mechanism:** cron signal-snapshot (never dispatched — Stage 2 issue)

**Problems:**
1. Signal snapshot cron never runs in production (Stage 2 issue).
2. `signal_daily_snapshot` last date 2026-12-21 (stale by 8 days).
3. Technical indicators depend on OHLCV data which has 209 incomplete rows.

**Proposed fix (using existing pipeline):**
- Dispatch signal-snapshot cron (Stage 2).
- Quarantine incomplete OHLCV rows (Group B) when approved.

---

## Section 7: Signals

**Route:** `/signals/performance`

**Required data:**
- Signal daily snapshots
- Probability forecasts (2,235 rows)
- Breakout signals (267 rows)

**Current data providers:**
- `/api/signals/*` → signal_daily_snapshot
- `/api/probability/*` → probability_forecasts
- `/api/breakout/*` → breakout0_signals

**Update mechanism:** cron signal-snapshot, breakout-scan (never dispatched — Stage 2 issue)

**Problems:**
1. Signal and breakout crons never run in production.
2. Data is stale (last signal snapshot 2026-12-21).

**Proposed fix (using existing pipeline):**
- Dispatch signal-snapshot and breakout-scan crons (Stage 2).

---

## Section 8: Watchlist

**Route:** `/watchlist`

**Required data:**
- Live stock prices (via `/api/live`)
- Stock metadata (via `/api/stocks`)

**Current data providers:**
- `/api/live` → stocks table + market_live table
- `/api/stocks` → stocks table

**Update mechanism:** Likely SSE (needs verification)

**Problems:**
1. `chart_watchlist` table is empty (0 rows). Watchlist may use a different storage.
2. No auto-refresh verification.

**Proposed fix (using existing pipeline):**
- Verify watchlist data flow.
- Ensure `/api/live` is called and data is fresh.

---

## Section 9: Stock Details

**Route:** `/stock/[symbol]`

**Required data:**
- Stock metadata (via `/api/security/[symbol]`)
- Trade plan (via `/api/trade-plan/`)
- Live price (via `/api/live` or `/api/security/`)

**Current data providers:**
- `/api/security/[symbol]` → stocks table
- `/api/trade-plan/` → paper_trade_plan table

**Update mechanism:** Loads once, no auto-refresh (Group G issue)

**Problems:**
1. No auto-refresh during session. Data stays stale.
2. Trade plan data may be stale if auto-trader doesn't run.

**Proposed fix (using existing pipeline):**
- Add auto-refresh (poll/SSE) to stock detail page.
- Ensure auto-trader runs (Stage 2, with separate approval).

---

## Section 10: Portfolio

**Route:** `/portfolio`

**Required data:**
- Holdings (paper_holding: 23 rows)
- Live prices (via `/api/live`)
- Market status

**Current data providers:**
- `/api/portfolio/*` → paper_holding table
- `/api/live` → stocks table
- `/api/market-status` → market hours

**Update mechanism:** Unknown (needs verification)

**Problems:**
1. Holdings may show stale prices if `/api/live` is not refreshed.
2. `paper_holding` is a paper trading table, not real portfolio.

**Proposed fix (using existing pipeline):**
- Verify portfolio data flow.
- Ensure `/api/live` refreshes.

---

## Section 11: Paper Trading

**Route:** `/paper-trading`

**Required data:**
- Paper orders (paper_order: 60 rows)
- Paper history (paper_trade_history: 0 rows)
- Paper performance
- Live prices (via `/api/live`, `/api/market-all`)

**Current data providers:**
- `/api/paper-trading/*` → paper_* tables
- `/api/live` → stocks table
- `/api/market-all` → stocks table

**Update mechanism:** cron auto-trader (never dispatched — Stage 2 issue)

**Problems:**
1. Auto-trader never runs in production (Stage 2 issue).
2. `paper_trade_history` is empty (0 rows).
3. Paper trading is a DEMO feature (badge: "DEMO").

**Proposed fix (using existing pipeline):**
- Dispatch auto-trader cron (Stage 2, with separate approval — user-impacting).
- Do not activate without explicit approval.

---

## Section 12: Other Data-Dependent Sections

| Section | Route | Required Data | Current Provider | Update Mechanism | Problem |
|---|---|---|---|---|---|
| IPO | `/ipo` | ipo_issues (149 rows) | ipo-collect cron | cron never dispatched | Data stale |
| News | `/news` | company_news (0 rows) | push-news cron | no authorized source | Empty |
| Alerts | `/alerts` | user_alerts (0 rows) | alert-evaluator cron | user-driven | Empty (expected) |
| Chat | `/chat-room` | chat_* (0 rows) | Firebase | user-driven | Empty (expected) |
| Calendar | `/ipo?tab=calendar` | market_calendar (0) | none | no source | Empty |
| Fundamental | `/fundamental` | company_fundamentals (0) | company-fundamentals cron | no authorized source | Empty |
| Scanner | `/scanner` | scan results | scan-execute cron | cron never dispatched | No data |
| Breakout | `/breakout` | breakout0_signals (267) | breakout-scan cron | cron never dispatched | Stale |
| Level Trading | `/level-trading` | level_scans (8), level_picks (0) | scan-execute cron | picks not generated | Incomplete |
| Relative Strength | `/relative-strength` | ohlcv_daily | on load | no auto-refresh | Stale |
| Sector Rotation | `/sector-rotation` | index_daily | on load | invalid index data | Stale |
| Smart Money | `/smart-money` | broker_flow_cache (2, stale) | broker-flow cron | cron not running | Stale |
| Price Action | `/price-action` | ohlcv_daily | on load | no auto-refresh | Stale |
| RSI/MFI Intelligence | `/rsi-intelligence`, `/mfi-intelligence` | ohlcv_daily | on load | no auto-refresh | Stale |
| Algo | `/algo` | algo_strategies (0) | auto-trader cron | cron never dispatched | Empty |

---

## Data Flow Map: Existing Function → Data Input → Provider → Problem → Fix

| Existing Function | Required Data | Current Provider | Update Mechanism | Problem | Proposed Fix (Existing Pipeline) |
|---|---|---|---|---|---|
| Dashboard HUD | NEPSE Index | NEPSE direct → live-sync → index_daily | SSE + poll | Invalid index_daily rows (173/182) | Stage 5 validation guard |
| Dashboard Movers | Stock prices | stocks table | 60s poll | None | No change needed |
| Dashboard News | News articles | company_news (0 rows) | push-news cron | No authorized source | Mark "Pending — source required" |
| Market Overview | Live stock prices | stocks + market_live | 10s/30s poll | None | No change needed |
| Advanced Chart (all TFs) | OHLCV candles | ohlcv_daily + intraday_candles + index_daily | SSE + live ticks | Invalid index rows, incomplete OHLCV | Stage 5 + Group A/B |
| Broker Analysis (Stock Wise) | Floorsheet + broker agg | broker_daily_agg + floorsheet_trades | broker-sync/floorsheet-sync cron | Cron never dispatched | Stage 2 dispatch fix |
| Broker Analysis (Broker Wise) | Broker daily | merolagani_broker_daily | broker-sync cron | Cron never dispatched, stale (6 days) | Stage 2 dispatch fix |
| Broker Analysis (Flow) | Broker flow cache | broker_flow_cache (2 rows, stale) | broker-flow cron | Cron not running, stale 18 days | Stage 2 dispatch fix |
| Broker Analysis (Summary) | Broker daily summary | broker_daily_summary (0 rows) | none | Never implemented | Wire aggregation to broker-sync |
| VSA Sensor | OHLCV + floorsheet | ohlcv_daily + floorsheet_trades | On load | No auto-refresh, invalid index | Stage 5 + add refresh |
| Technical Analysis | OHLCV + signals | ohlcv_daily + signal_daily_snapshot | signal-snapshot cron | Cron never dispatched, stale 8 days | Stage 2 dispatch fix |
| Signals | Signal snapshots | signal_daily_snapshot | signal-snapshot cron | Cron never dispatched | Stage 2 dispatch fix |
| Breakout | Breakout signals | breakout0_signals | breakout-scan cron | Cron never dispatched | Stage 2 dispatch fix |
| Watchlist | Live stock prices | stocks + market_live | Likely SSE | Needs verification | Verify data flow |
| Stock Details | Stock metadata + trade plan | stocks + paper_trade_plan | On load (no refresh) | No auto-refresh, stale trade plan | Add refresh + Stage 2 |
| Portfolio | Holdings + live prices | paper_holding + stocks | Unknown | Needs verification | Verify data flow |
| Paper Trading | Paper orders + live prices | paper_* + stocks | auto-trader cron | Cron never dispatched | Stage 2 (with approval) |
| IPO | IPO issues | ipo_issues (149) | ipo-collect cron | Cron never dispatched | Stage 2 dispatch fix |
| Scanner | Scan results | scan results | scan-execute cron | Cron never dispatched | Stage 2 dispatch fix |
| Level Trading | Level scans + picks | level_scans (8), level_picks (0) | scan-execute cron | Picks not generated | Debug scan-to-picks |
| Smart Money | Broker flow cache | broker_flow_cache (stale) | broker-flow cron | Cron not running | Stage 2 dispatch fix |
| Algo | Algo strategies | algo_strategies (0) | auto-trader cron | Cron never dispatched | Stage 2 (with approval) |
| Fundamental | Company fundamentals | company_fundamentals (0) | company-fundamentals cron | No authorized source | Mark "Pending — source required" |
| News | Company news | company_news (0) | push-news cron | No authorized source | Mark "Pending — source required" |
| Calendar | Market calendar | market_calendar (0) | none | No authorized source | Mark "Pending — source required" |

---

## Consistency Requirement

All existing functions that use the same underlying stock or market data must receive consistent validated values from the shared data pipeline.

Currently:
- Dashboard uses `/api/nepse-summary` (NEPSE direct → live-sync → index_daily).
- Chart uses `/api/chart/udf/history` (ohlcv_daily + intraday_candles + index_daily).
- Watchlist uses `/api/live` (stocks + market_live).
- All three read from the same database but may serve different values due to different fallback chains and cache states.

Proposed fix (using existing pipeline):
1. Apply Stage 5 validation guard to all three fallback chains.
2. Ensure all three use the same "last valid market close" when market is closed.
3. Ensure cache TTLs are consistent (not serving stale data as current).

---

## What Is NOT Proposed

- No new user-facing sections or pages (except the internal `/monitoring` diagnostic page already created).
- No new databases or tables (except quarantine tables, pending approval).
- No new data providers or paid APIs.
- No changes to existing calculation formulas or business logic.
- No changes to existing navigation.
- No changes to existing chart components.

---

## Next Steps

1. Review this audit mapping.
2. Approve Stage 2 (cron dispatch) to fix the most impactful issue (20 routes never run).
3. Approve Stage 5 (HUD/DB fallback) to fix data correctness.
4. Approve Groups A–G (per group) to fix invalid historical data.
5. Verify end-to-end data flow to all existing functions.

**Waiting for your approval before implementing any changes.**