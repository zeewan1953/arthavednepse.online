# Total-Detail Audit — All Navigation Sections + NEPSE Index Historical (Oct/Nov)

Date: 2026-12-29 (NPT). Read-only. No code or data changes applied.
Companion: `APP_WIDE_AUDIT_FULL.md` (first pass). This document deepens it with DB evidence, per-section data flow, and the NEPSE Index Oct/Nov historical audit.

## 0. Backups (verified, unchanged)
- Project: `D:/nepse/backups/project_20261229.tar.gz` (306 MB).
- Main DB: `D:/nepse/backups/db_20261229/main.sql` (2,127,723 rows, 102 tables) — restored and verified, 0 mismatches.
- Chart DB: `D:/nepse/backups/db_20261229/chart.sql` (2,127,723 rows, 102 tables) — restored and verified, 0 mismatches.
- Main and chart DBs have identical row counts on every table (verified 2026-12-29).

## 1. Application Inventory (verified)
- Pages: 93 (incl. 7 under `/m/`).
- API routes: 299.
- Cron jobs declared (wrangler.jsonc): 5 triggers → `*/2 5-9`, `*/5 5-9`, `25 9`, `0 13`, `30 2` (UTC, Mon-Fri) → dispatch to 23 cron route handlers under `src/app/api/cron/*`.
- DB tables: 102 per DB (main + chart, identical schema).
- External providers: MeroLagani, NEPSE direct board, ShareHub, floorsheet sources, broker history, IPO sources, Firebase (chat), Supabase (auth/storage).

## 2. DB Evidence — Key Tables (main DB = chart DB)

| Table | Rows | Freshness (max) | Notes |
|---|---|---|---|
| stocks | 545 | updatedAt 1798494126558 (~2026-12-28) | 402 with LTP>0 |
| market_live | 361 | tradeDate 2026-12-28 | live board snapshot |
| live_ohlc | 411 | updatedAt 1798440066767 | intraday OHLC |
| intraday_candles | 337,634 | max ts 1798449240 | 1m candles |
| index_daily | 182 (14 indices × 13 days) | tradeDate 2026-12-11..2026-12-28 | 173/182 invalid (see §6) |
| ohlcv_daily | 659,287 | varies by symbol | 209 rows missing an OHLC field |
| stock_daily_ohlcv | 149,813 | tradeDate 2024-12-22..2026-12-28 | per-symbol daily |
| floorsheet_trades | 740,939 | tradeDate 2026-11-25..2026-12-23 | |
| broker_daily_agg | 213,588 | tradeDate 2026-11-25..2026-12-23 | |
| merolagani_broker_daily | 1,814 | tradeDate max 2026-12-23 | |
| ipo_issues | 149 | 93 closed, 56 upcoming | |
| signal_daily_snapshot | 2,807 | tradeDate max 2026-12-21 | |
| probability_forecasts | 2,235 | forecast_date max 2026-12-23 | |
| accumulation_daily_decision | 229 | tradeDate max 2026-12-21 | |
| filtered_signal | 513 | created_at max 1798426502468 | |
| breakout0_signals | 267 | created_at max 1797117104482 | |
| level_scans | 8 | created_at max 1798235558157 | |
| corporate_actions | 2,313 | fetched_at 2026-12-12 | |
| atharv_market_snapshot | 249 | generatedAt max 1798439878293 | |
| company_fundamentals | 0 | — | EMPTY |
| company_news | 0 | — | EMPTY |
| user_alerts | 0 | — | EMPTY |
| chat_messages | 0 | — | EMPTY |
| market_calendar | 0 | — | EMPTY |
| nepali_calendar_cache | 0 | — | EMPTY |
| ohlcv_cleaned | 0 | — | EMPTY (never populated) |
| ohlcv_quarantine | 0 | — | EMPTY |
| broker_daily_summary | 0 | — | EMPTY |
| live_ticks | 0 | — | EMPTY (not used) |
| sync_logs | 592 | status: success 443, error 133, failed 6, partial 2, skipped 2 | |
| pipeline_run_log | 9 | auto_trade completed 2; broker_ingest success 7 | |
| error_logs | 12 | max ts 1797501282729 | |

## 3. Navigation Sections — Data Flow Audit

Status legend: V = Verified against live source; P = Partial (DB present, not source-verified); N = Not Verified / empty DB; E = Empty DB (no data).

### 3.1 Dashboard group
| Nav item | Route | Primary API | DB table | Last update | Auto-update | Status |
|---|---|---|---|---|---|---|
| Dashboard | /dashboard | /api/nepse-summary, /api/movers, /api/indices, /api/news | stocks, market_live, index_daily | 2026-12-28 | SSE (NEPSE tick) + 60s poll | P |
| Market Overview | /market | /api/live, /api/market-all | stocks, market_live | 2026-12-28 | 10s + 30s poll | P |
| Top Gainers/Losers | /dashboard?focus=* | /api/movers | stocks | 2026-12-28 | 60s poll | P |
| Sector Analysis | /sectors | /api/indices, /api/sector-rotation | index_daily, stock_sector_mapping | 2026-12-28 | 60s poll | P |
| Index Chart | /chart?symbol=NEPSE | /api/chart/udf/history | index_daily, ohlcv_daily | 2026-12-28 (13 days) | live ticks | P (index data invalid) |
| 3D Universe | /dashboard?view=universe | /api/* (cosmic) | stocks | 2026-12-28 | poll | N |

### 3.2 Fundamental group
| Nav item | Route | Primary API | DB table | Last update | Auto-update | Status |
|---|---|---|---|---|---|---|
| Company Details | /fundamental?view=search | /api/security/[symbol], /api/company-detail/* | stocks, company_fundamentals (0) | — | on load | E/N (fundamentals empty) |
| All Companies | /fundamental?view=table | /api/stocks | stocks | 2026-12-28 | poll | P |
| Overview | /fundamental/overview | /api/fundamental/* | company_fundamentals (0) | — | — | E |
| Reports | /fundamental/reports | /api/* | — | — | — | N |
| Stock vs Industry | /fundamental/stock-vs-industry | /api/* | stock_sector_mapping | — | — | N |
| Compare | /fundamental/compare | /api/compare | stocks | — | — | N |
| Dividend Analysis | /fundamental/dividend-analysis | /api/* | corporate_actions (2,313) | fetched 2026-12-12 | — | P |

### 3.3 Broker Analysis group
| Nav item | Route | Primary API | DB table | Last update | Auto-update | Status |
|---|---|---|---|---|---|---|
| Stock Wise | /broker-analysis?tab=stock | /api/broker-analysis | broker_daily_agg, floorsheet_trades | 2026-12-23 | cron broker-sync/floorsheet-sync | P |
| Broker Wise | /broker-analysis?tab=broker | /api/broker/* | merolagani_broker_daily (1,814) | 2026-12-23 | cron broker-sync | P |
| Flow | /broker-analysis?tab=flow | /api/broker-flow/* | broker_flow_cache (2 rows) | 2026-12-11 | cron | P |
| Summary | /broker-analysis?tab=summary | /api/broker/* | broker_daily_summary (0) | — | — | E |
| Broker Accumulation | /broker-analysis?tab=accumulation | /api/accumulation/* | accumulation_daily_decision (229) | 2026-12-21 | cron? | P |
| Floorsheet Live Today | /broker-analysis?tab=floorsheet-live | /api/floorsheet-live | floorsheet_trades | 2026-12-23 | polling | P |
| Zero-Sum Floorsheet | /broker-analysis?tab=zero-sum | /api/* | floorsheet_trades | 2026-12-23 | — | P |
| Broker Favorite | /broker-analysis?tab=favorite | /api/* | — | — | — | N |
| Performance | /broker-analysis?tab=performance | /api/* | — | — | — | N |

### 3.4 Other top-level pages
| Nav item | Route | Primary API | DB table | Last update | Auto-update | Status |
|---|---|---|---|---|---|---|
| ABOUT STOCK | /about-stock | /api/about-stock/floorsheet | floorsheet_trades | 2026-12-23 | on load | P |
| Technical & Signals | /signals (perf) | /api/signals/* | signal_daily_snapshot (2,807) | 2026-12-21 | cron signal-snapshot | P |
| Breakout | /breakout | /api/breakout/overview | breakout0_signals (267) | created 1797117104482 | cron breakout-scan | P |
| Level Trading | /level-trading | /api/level-trading/* | level_scans (8), level_picks (0) | created 1798235558157 | cron? | P/N |
| Probability Watchlist | /probability | /api/probability/* | probability_forecasts (2,235) | forecast 2026-12-23 | — | P |
| Relative Strength | /relative-strength | /api/relative-strength | ohlcv_daily | — | — | N |
| Sector Rotation | /sector-rotation | /api/sector-rotation | index_daily | 2026-12-28 | — | P |
| TMS & Mero share (Orderflow) | /orderflow | /api/orderflow/analyze | floorsheet_trades | — | — | N |
| Trade Strategy (Algo) | /algo | /api/algo/* | algo_strategies (0) | — | cron auto-trade | E |
| Advanced Chart | /chart | /api/chart/udf/history | ohlcv_daily, intraday_candles, index_daily | 2026-12-28 | SSE + live ticks | P |
| RSI Intelligence | /rsi-intelligence | /api/rsi-intelligence | ohlcv_daily | — | — | N |
| MFI Intelligence | /mfi-intelligence | /api/mfi-intelligence | ohlcv_daily | — | — | N |
| Smart Money | /smart-money | /api/smart-money/* | broker_flow_cache | 2026-12-11 | — | P |
| Price Action | /price-action | /api/price-action/* | ohlcv_daily | — | — | N |
| Data Analysis | /data-analysis | /api/* | — | — | — | N |
| Floorsheet Live Today | /floorsheet-live | /api/floorsheet-live | floorsheet_trades | 2026-12-23 | polling | P |
| Broker Favorite | /broker-analysis?tab=favorite | (above) | — | — | — | N |
| Zero-Sum Floorsheet | /broker-analysis?tab=zero-sum | (above) | — | — | — | N |
| Performance | /broker-analysis?tab=performance | (above) | — | — | — | N |

### 3.5 Market group
| Nav item | Route | Primary API | DB table | Last update | Auto-update | Status |
|---|---|---|---|---|---|---|
| Live Market | /market | /api/live | stocks, market_live | 2026-12-28 | 10s poll | P |
| Sectors | /sectors | /api/indices | index_daily | 2026-12-28 | — | P |
| Floorsheet Live | /floorsheet-live | /api/floorsheet-live | floorsheet_trades | 2026-12-23 | polling | P |
| Scanner | /scanner | /api/scan/universe, /api/strategy-scan | — | — | — | N |
| Compare Stocks | /compare | /api/compare | stocks | — | — | N |

### 3.6 Watchlist group
| Nav item | Route | Primary API | DB table | Last update | Auto-update | Status |
|---|---|---|---|---|---|---|
| My Watchlist | /watchlist | /api/stocks? | stocks, chart_watchlist (0) | — | likely SSE | N |
| Alerts | /alerts | /api/alerts | user_alerts (0) | — | cron alert-evaluator | E |
| Compare | /compare | /api/compare | stocks | — | — | N |

### 3.7 Paper Trading group
| Nav item | Route | Primary API | DB table | Last update | Auto-update | Status |
|---|---|---|---|---|---|---|
| Trade History | /paper-trading?tab=history | /api/paper-trading/* | paper_trade_history (0), paper_order (60) | — | cron auto-trader | P |
| Performance | /paper-trading?tab=performance | /api/paper-trading/* | paper_* | — | — | P |
| Trade Plan | /trade-plan | /api/* | paper_trade_plan (45) | — | — | P |
| Portfolio (paper) | /portfolio | /api/portfolio/* | paper_holding (23) | — | — | P |

### 3.8 Portfolio group
| Nav item | Route | Primary API | DB table | Last update | Auto-update | Status |
|---|---|---|---|---|---|---|
| Holdings | /portfolio | /api/portfolio/* | paper_holding (23) | — | — | P |
| Portfolio Compare | /portfolio/compare | /api/* | — | — | — | N |
| Holding View | /holding | /api/* | — | — | — | N |
| Trade Plan | /trade-plan | /api/* | paper_trade_plan (45) | — | — | P |

### 3.9 IPO / FPO
| Nav item | Route | Primary API | DB table | Last update | Auto-update | Status |
|---|---|---|---|---|---|---|
| Open & Upcoming | /ipo?tab=open | /api/ipo/* | ipo_issues (149) | scraped max 1797899674533 | cron ipo-collect | P |
| Allotment Checker | /ipo?tab=allotment | /api/ipo/* | ipo_allotment_lookups (0) | — | — | E |
| Calendar | /ipo?tab=calendar | /api/ipo/* | — | — | — | N |

### 3.10 News & Updates
| Nav item | Route | Primary API | DB table | Last update | Auto-update | Status |
|---|---|---|---|---|---|---|
| Latest News | /news | /api/news | company_news (0), sent_news (30) | — | cron push-news | E (company_news empty) |
| AI Analysis | /ai-analysis | /api/ai-analysis/suggest | ai_verdict_ledger (79) | — | on demand | P |

### 3.11 Chat Room
| Nav item | Route | Primary API | DB table | Status |
|---|---|---|---|---|
| Chat Room | /chat-room | /api/chat-room/* | chat_* (all 0 except profiles 2, friend_requests 1) | E/N (no messages) |

### 3.12 Profile & Settings
| Nav item | Route | Primary API | DB table | Status |
|---|---|---|---|---|
| Profile | /profile | /api/profile | users (2), sessions (6) | P |
| Alerts | /alerts | /api/alerts | user_alerts (0) | E |
| Terms & Conditions | /terms | /api/terms/* | user_terms_acceptance (2) | P |

### 3.13 Mobile (/m/*)
7 mobile pages (dashboard, watchlist, + 5 more) mirror desktop counterparts and share the same data sources and status.

## 4. Auto-Update Architecture (verified)
- Production: Cloudflare Workers, crons in `wrangler.jsonc` (5 triggers). Always-on; does not depend on the user's laptop.
- Dev: `npm run dev` on localhost:3000 + WS on 3001. Stops when laptop closes. Not a production data path.
- Live board: cron `*/2 5-9` UTC → `/api/cron/live-sync` (MeroLagani + NEPSE direct board failover, S1-S9 deployed).
- Intraday candles: cron `*/5 5-9` → `/api/cron/intraday-accumulate`.
- EOD archive: `25 9` → `/api/cron/intraday-eod`; daily archive `0 13` → `/api/cron/daily-archive`; catchup `30 2` → `/api/cron/daily-catchup`.
- Broker/floorsheet/IPO/fundamentals/scans/alerts run via their own cron routes (broker-sync, floorsheet-sync, ipo-collect, company-fundamentals, scan-execute, alert-evaluator, etc.) — triggered by the same 5 cron slots via a dispatcher? NOTE: wrangler declares only 5 cron triggers; the 23 cron routes must be invoked by an external scheduler or a dispatcher route. This needs verification (see §7 item 4).

## 5. NEPSE Index — Today's Value vs Market
- Live HUD value (`nepseIndex`) source chain: NEPSE direct feed `getNepse().getNepseIndex()` (cached 8s) → live-sync status (if success <30s) → NEPSE direct feed (cached 10s) → (fallback) DB index_daily last row.
- `index_daily` has only 13 trading days (2026-12-11..2026-12-28) and 173/182 rows are invalid (weekends, flat placeholders, wrong OHLC ordering). So the DB fallback is unreliable.
- After market close, the NEPSE direct feed stops returning; the app falls to `index_daily` last close, which may be stale/invalid → HUD value does not match the last market close.
- Fix direction (pending approval): (a) quarantine invalid index_daily rows + clamp OHLC (already proposed in APP_WIDE_AUDIT_FULL §9); (b) make the HUD prefer the last valid market close from a verified source and stamp it with its real timestamp; (c) never invent prices.

## 6. NEPSE Index Historical Audit — October & November

### 6.1 Data sources found (ohlcv_daily, symbol = 'NEPSE INDEX')
| Source | Rows | Range | OHLC quality | Volume |
|---|---|---|---|---|
| github-index-history | 6,400 | 1997-07-20 .. 2025-12-14 | ALL flat (open=high=low=close) — close-only | null for all |
| nepse index history | 233 | 2025-12-10 .. 2026-12-16 | real OHLC range | real volume |
| sharehub:candle-history | 5 | 2026-12-17 .. 2026-12-23 | real OHLC range | real volume |

### 6.2 October/November specific findings
- Total Oct/Nov NEPSE INDEX rows: 1,030.
- Weekday distribution: Mon 204, Tue 207, Wed 206, Thu 50, Sat 162, Sun 201. → Saturday/Sunday rows exist in every year (invalid for the Mon-Fri era; Sunday was a trading day only before 2026-04-06).
- OHLC sanity: 0 bad (high < open/close or low > open/close), 0 high<low. So no OHLC ordering errors in the stored values themselves.
- Flat rows (open=high=low=close): 647 (all from github-index-history, close-only with null volume). → These are NOT real candles; they are close-price placeholders.
- Missing OHLC fields (any zero): 0 for NEPSE INDEX.
- Duplicate dates: 0.
- 2026 Oct/Nov: 33 rows, all from "nepse index history", real OHLC + volume. 16 Mon-Fri trading days missing (2026-10-03, 10, 17, 20-24, 31; 2026-11-07, 10-12, 14, 21, 28). Weekend rows present on Sun 2026-10-05, 10-12, 10-26, 11-02, 11-23, 11-30 (invalid post-Apr-6).
- 2025 Oct/Nov: 34 rows, all from github-index-history, all flat, volume null. Sunday rows (2025-10-13, 11-03, 11-10, 11-17, 11-24) are valid trading days pre-Apr-6; Saturday rows (2025-10-12, 10-19, 10-26, 11-02, 11-09, 11-16, 11-23, 11-30) are invalid.
- Timestamps: trade_date is a date string (YYYY-MM-DD); no separate timestamp column in ohlcv_daily. No UTC/NPT conversion issue at storage level. Chart layer must map trade_date → NPT midnight correctly (to verify in §8).
- Main vs chart DB: identical counts (verified).

### 6.3 Root cause of incorrect Oct/Nov NEPSE Index data
1. **Close-only history (github-index-history):** 6,400 rows (1997-2025) store a single close price as open=high=low=close with null volume. These render as flat doji candles with no volume bar — not real market data. This is the primary cause of "OHLC/Volume do not match official sources" for any pre-Dec-2025 period, including Oct/Nov 2025.
2. **Weekend rows:** Saturday rows (all eras) and post-Apr-6-2026 Sunday rows are invalid trading days but are stored. They create false candles on closed days.
3. **Missing trading days:** 16 Mon-Fri days missing in 2026 Oct/Nov (data not ingested). Must not be fabricated.
4. **Volume null:** github source provides no volume. Cannot reconstruct volume without a verified source.

### 6.4 What cannot be verified against an official source
- Official NEPSE historical data is not freely available (NEPSE Alpha is paid/disabled; NEPSE graph serves only today's session). No free API returns Oct/Nov 2025 OHLCV. Therefore the Oct/Nov audit cannot be compared row-by-row to an official source; findings above are internal-consistency and provenance findings only. Any repair of historical values requires a verified source (to be provided/approved).

## 7. Other High-Impact Problems (from audit)
1. index_daily: 173/182 rows invalid (weekends, flat placeholders, wrong OHLC ordering) — proposed quarantine+clamp (pending approval).
2. ohlcv_daily: 209 rows missing an OHLC field (all-zero or partial) — proposed quarantine (pending approval).
3. Stock detail page (/stock/[symbol]) loads once, no auto-refresh during session.
4. Market page uses polling only (10s/30s), no SSE — acceptable but no tick-level updates.
5. Many sections (broker, IPO, floorsheet, scanners, engines, paper trading, alerts, fundamentals) are Not Verified or have empty DB tables (company_fundamentals, company_news, user_alerts, chat_messages, market_calendar, nepali_calendar_cache, broker_daily_summary, level_picks, algo_strategies all 0).
6. company_fundamentals and company_news are EMPTY → Fundamental "Overview/Reports" and News sections have no backing data.
7. Cron trigger count (5) vs cron route count (23) — need to confirm dispatch mechanism; otherwise many cron jobs may never run in production.
8. NEPSE Alpha stays disabled (no permitted public API/socket) — no bypass.

## 8. Verification I Could Not Do (honest limits)
- Did not compare any value to an official external source (none freely available for historical dates).
- Did not run the app UI or take screenshots (read-only audit; dev server running at http://localhost:3000 but not exercised).
- Did not verify per-page fetch calls / render correctness (would require reading 93 page files; DB evidence used as proxy).
- Did not verify chart timestamp (UTC↔NPT) conversion in the TradingView datafeed beyond DB storage (trade_date is date-only; conversion happens in charting/udf — to be audited before any chart change).
- Did not verify cron dispatch (see §7 item 7).

## 9. Proposed Repair Plan (pending your explicit approval — nothing applied)
A. Index daily repair (already proposed in APP_WIDE_AUDIT_FULL §9): backup ✓ → quarantine invalid rows (weekend/flat) → clamp OHLC (high=max, low=min) → code safety net. No invented prices.
B. ohlcv_daily incomplete rows: quarantine (209 rows) — do not delete.
C. Oct/Nov NEPSE Index: do NOT fabricate missing OHLC/volume. If a verified source is provided, ingest via the existing pipeline with source provenance; otherwise mark those periods as "incomplete/verified-source-required" in the UI. Quarantine weekend rows.
D. HUD "today's index": prefer NEPSE direct feed → live-sync (fresh <30s) → last valid market close from index_daily with real timestamp; show "Pending/Unavailable" with timestamp when no live data. No fake value.
E. Empty backing tables (company_fundamentals, company_news, user_alerts, chat, calendar, broker_daily_summary, level_picks, algo_strategies): populate via existing cron pipelines or mark sections as "Pending" until data exists. No fake data.
F. Auto-update: production crons already handle this; verify dispatch mechanism (§7 item 7) before relying on it. Dev server is local-only.
G. Stock detail page: add refresh (poll/SSE) so it does not stay stale during a session.

## 10. Requested Decision
Please reply with one of:
- "Approve repair plan A–G as proposed"
- "Approve with changes" (specify)
- "Reject" (keep audit-only)

No implementation will occur without your explicit approval. Every repaired value must be traceable to a verified source; no historical prices will be invented.
## 11. Date-Wise NEPSE Index (2026 Oct/Nov) — DB Rows

| Date | Weekday | Open | High | Low | Close | Volume | Source | Status |
|---|---|---|---|---|---|---|---|---|
| 2026-10-01 | Wed | 2597.55 | 2605.72 | 2589.12 | 2599.15 | 11510653 | nepse index history | DB row present; official comparison unavailable |
| 2026-10-02 | Thu | 2592.26 | 2600.47 | 2582.36 | 2587.25 | 9635994 | nepse index history | DB row present; official comparison unavailable |
| 2026-10-05 | Sun | 2586.23 | 2586.23 | 2558.35 | 2566.76 | 7913330 | nepse index history | INVALID (weekend, post-2026-04-06 era) |
| 2026-10-06 | Mon | 2559.2 | 2581.58 | 2557.3 | 2578.73 | 8112978 | nepse index history | DB row present; official comparison unavailable |
| 2026-10-07 | Tue | 2578.16 | 2579.1 | 2565.22 | 2572.34 | 9106834 | nepse index history | DB row present; official comparison unavailable |
| 2026-10-08 | Wed | 2574.03 | 2575.34 | 2566.34 | 2574.65 | 10397067 | nepse index history | DB row present; official comparison unavailable |
| 2026-10-09 | Thu | 2578.2 | 2591.85 | 2569.08 | 2591.8 | 12129678 | nepse index history | DB row present; official comparison unavailable |
| 2026-10-12 | Sun | 2595.12 | 2603.72 | 2584.03 | 2595.81 | 11839991 | nepse index history | INVALID (weekend, post-2026-04-06 era) |
| 2026-10-13 | Mon | 2597.93 | 2600.95 | 2589.36 | 2599.93 | 12224382 | nepse index history | DB row present; official comparison unavailable |
| 2026-10-14 | Tue | 2607.14 | 2621.26 | 2592.15 | 2621.26 | 10807675 | nepse index history | DB row present; official comparison unavailable |
| 2026-10-15 | Wed | 2621.41 | 2630.57 | 2615.71 | 2625.93 | 12556543 | nepse index history | DB row present; official comparison unavailable |
| 2026-10-16 | Thu | 2626.41 | 2638.42 | 2622.78 | 2634.17 | 12722467 | nepse index history | DB row present; official comparison unavailable |
| 2026-10-26 | Sun | 2630.84 | 2637.65 | 2620.69 | 2629.82 | 9714622 | nepse index history | INVALID (weekend, post-2026-04-06 era) |
| 2026-10-27 | Mon | 2628.14 | 2631.22 | 2618.4 | 2630.76 | 14699666 | nepse index history | DB row present; official comparison unavailable |
| 2026-10-28 | Tue | 2626.86 | 2664.06 | 2626.86 | 2664.06 | 18619121 | nepse index history | DB row present; official comparison unavailable |
| 2026-10-29 | Wed | 2660.23 | 2695.63 | 2658.78 | 2695.6 | 21941524 | nepse index history | DB row present; official comparison unavailable |
| 2026-10-30 | Thu | 2693.55 | 2712.99 | 2681.58 | 2690.15 | 21571373 | nepse index history | DB row present; official comparison unavailable |
| 2026-11-02 | Sun | 2690.1 | 2691.1 | 2651.15 | 2657.5 | 18718355 | nepse index history | INVALID (weekend, post-2026-04-06 era) |
| 2026-11-03 | Mon | 2653.73 | 2664.13 | 2643.03 | 2664.13 | 13984380 | nepse index history | DB row present; official comparison unavailable |
| 2026-11-04 | Tue | 2668.4 | 2686.06 | 2660.64 | 2665.53 | 18432842 | nepse index history | DB row present; official comparison unavailable |
| 2026-11-05 | Wed | 2665.95 | 2671.17 | 2639.23 | 2652.58 | 10998303 | nepse index history | DB row present; official comparison unavailable |
| 2026-11-06 | Thu | 2650.23 | 2661.44 | 2647.11 | 2655.22 | 7822397 | nepse index history | DB row present; official comparison unavailable |
| 2026-11-13 | Thu | 2649.89 | 2656.23 | 2639.67 | 2648.89 | 7261149 | nepse index history | DB row present; official comparison unavailable |
| 2026-11-17 | Mon | 2640.06 | 2654.18 | 2628.35 | 2636.1 | 10024630 | nepse index history | DB row present; official comparison unavailable |
| 2026-11-18 | Tue | 2633.88 | 2638.07 | 2615.84 | 2625.05 | 9433424 | nepse index history | DB row present; official comparison unavailable |
| 2026-11-19 | Wed | 2624.29 | 2636.39 | 2617.48 | 2628.67 | 8940307 | nepse index history | DB row present; official comparison unavailable |
| 2026-11-20 | Thu | 2629 | 2635.33 | 2618.76 | 2621.29 | 9684066 | nepse index history | DB row present; official comparison unavailable |
| 2026-11-23 | Sun | 2617.02 | 2624.2 | 2607.99 | 2623.56 | 9918940 | nepse index history | INVALID (weekend, post-2026-04-06 era) |
| 2026-11-24 | Mon | 2625.13 | 2638.98 | 2623.5 | 2638.95 | 14007368 | nepse index history | DB row present; official comparison unavailable |
| 2026-11-25 | Tue | 2643.79 | 2656.57 | 2638.03 | 2647.65 | 15911395 | nepse index history | DB row present; official comparison unavailable |
| 2026-11-26 | Wed | 2650.77 | 2651.16 | 2632.2 | 2636.75 | 13798716 | nepse index history | DB row present; official comparison unavailable |
| 2026-11-27 | Thu | 2622.67 | 2639.24 | 2621.28 | 2628.17 | 12149605 | nepse index history | DB row present; official comparison unavailable |
| 2026-11-30 | Sun | 2630.88 | 2631.61 | 2606.8 | 2616.64 | 9451295 | nepse index history | INVALID (weekend, post-2026-04-06 era) |

### 2025 Oct/Nov summary
All 34 rows are from `github-index-history`: open=high=low=close (flat, close-only) with null volume. Saturday rows (8) are invalid in all eras; Sunday rows (5) are valid trading days pre-2026-04-06. No real OHLC range and no volume exists for this period in the DB. Official comparison unavailable (no free source).
