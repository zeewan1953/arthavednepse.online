# Complete App-Wide Data Audit (Read-Only)

Date: 2026-12-29 (NPT). No code or data changes in this step. Backups completed first (see Section 0).

## 0. Backups Created and Verified

- Project backup: `D:/nepse/backups/project_20261229.tar.gz` (306 MB, excludes node_modules/.next/.open-next/.wrangler/.vercel; reinstall with npm install).
- Main DB backup: `D:/nepse/backups/db_20261229/main.sql` (506 MB, 102 tables, 2,127,723 rows). Restored to a local SQLite file and verified: 0 count mismatches.
- Chart DB backup: `D:/nepse/backups/db_20261229/chart.sql` (89 MB, 102 tables, 2,127,723 rows). Restored and verified: 0 count mismatches.
- Counts metadata: `main_counts.json`, `chart_counts.json`.
- No production data or code was modified.

## 1. Application Inventory

- Pages: 93 (including 10 under `/m/`).
- API routes: 299.
- Cron jobs: 28.
- DB tables: 103 per database (main + chart, identical schema).
- External providers: MeroLagani, official NEPSE direct board, ShareHub, floorsheet sources, broker history, IPO sources, Firebase (chat), Supabase (auth/storage).
- Live connections: one gateway (`src/lib/gateway/market-gateway.ts`); WS on long-lived Node (port 3001), SSE on Cloudflare Workers. Client: `useMarketStream`.

## 2. Data Flow Summary

Source -> Provider adapter -> Validation/normalization -> DB (Turso main + chart) -> Internal gateway stream / API -> Frontend.

Cron schedule (UTC, Mon-Fri): live-sync */2 5-9, intraday-accumulate */5 5-9, intraday-eod 09:25, daily-archive 13:00, daily-catchup 02:30, plus broker/floorsheet/ipo/fundamentals/indicators/alerts/scans.

## 3. Section-by-Section Audit

Status legend: Verified = checked against a live source with evidence. Partial = partially checked. Not Verified = not yet checked. N/A = not applicable.

### 3.1 Market / Dashboard
| Section | Data Source | API | DB Table | Last Market Date | Last Updated | Live Conn | Hist Coverage | Auto Update | DB Status | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| Dashboard (/dashboard) | stocks, market_live, /api/nepse-summary, /api/indices, /api/movers, /api/news | SSE + polling | stocks, market_live, index_daily | 2026-12-28 | cron 2min + 60s poll | SSE (subscribeUnifiedStream) + 60s poll | N/A (live) | 60s poll + SSE | OK | Partial |
| Market Overview (/market) | /api/live, /api/market-all | polling | stocks, market_live | 2026-12-28 | 10s + 30s poll | None (polling only) | N/A | 10s/30s poll | OK | Partial |
| Live Market table | /api/live | polling | stocks | 2026-12-28 | 10s | None | N/A | 10s poll | OK | Partial |

### 3.2 Indices
| Section | Data Source | API | DB Table | Last Market Date | Last Updated | Live Conn | Hist Coverage | Auto Update | DB Status | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| NEPSE Index (dashboard) | /api/nepse-summary | polling | index_daily | 2026-12-28 | 60s poll | SSE (NEPSE row) | 2026-12-11..2026-12-28 (13 days) | 60s poll | 173/182 rows invalid (see index repair preview) | Partial |
| Sensitive/Float/Sector Indices | /api/indices | polling | index_daily | 2026-12-28 | 60s poll | None direct | 13 days each | 60s poll | Many flat/invalid rows | Not Verified |
| Dow Theory (/dow-theory) | /api/dow-theory/* | polling | ohlcv_daily | Not checked | Not checked | None | Not checked | Not checked | Not checked | Not Verified |

### 3.3 Stocks / Details
| Section | Data Source | API | DB Table | Last Market Date | Last Updated | Live Conn | Hist Coverage | Auto Update | DB Status | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| Stock detail (/stock/[symbol]) | /api/security/[symbol], /api/trade-plan/[symbol] | one-time fetch | stocks, ohlcv_daily | 2026-12-28 | on load only | None (no refresh) | Not checked | None (manual reload) | Not checked | Not Verified |
| Stock 360 (/stock-360) | /api/* | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not Verified |
| About stock (/about-stock) | /api/about-stock/floorsheet | Not checked | floorsheet_trades | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not Verified |
| Compare (/compare) | /api/compare | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not Verified |

### 3.4 Watchlist / Portfolio / Holdings
| Section | Data Source | API | DB Table | Last Market Date | Last Updated | Live Conn | Hist Coverage | Auto Update | DB Status | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| Watchlist (/watchlist) | /api/stocks? | Not checked | stocks | Not checked | Not checked | Likely SSE | Not checked | Not checked | Not checked | Not Verified |
| Portfolio (/portfolio) | paper_* + stocks | Not checked | paper_* | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not Verified |
| Holdings (/holding) | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not Verified |

### 3.5 Charts
| Section | Data Source | API | DB Table | Last Market Date | Last Updated | Live Conn | Hist Coverage | Auto Update | DB Status | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| Advanced Chart 2 (TradingView) | /api/chart/udf/history | SSE (datafeed bridge) | chart DB (ohlcv_daily, intraday_candles, index_daily) | 2026-12-28 | on load + live ticks | SSE (subscribeUnifiedStream) | Stocks: from earliest stored bar; Index: 2026-12-11..2026-12-28 | live ticks during session | 209 invalid ohlcv rows; index repair pending | Partial |
| Intraday charts (1m/5m/...) | intraday_candles | /api/chart/udf/history | intraday_candles | 2026-12-28 12:25 | cron */5 | SSE | today only | cron */5 | 336,093 rows | Partial |
| Daily charts | ohlcv_daily | /api/chart/udf/history | ohlcv_daily | varies | cron | SSE (today) | from earliest stored | cron daily | 209 invalid rows | Partial |

### 3.6 Broker
| Section | Data Source | API | DB Table | Last Market Date | Last Updated | Live Conn | Hist Coverage | Auto Update | DB Status | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| Broker (/broker) | /api/broker/* | polling | broker_daily_summary | Not checked | Not checked | None | Not checked | cron (broker-sync) | Not checked | Not Verified |
| Broker Analysis (/broker-analysis) | /api/broker-analysis | Not checked | broker_flow_cache | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not Verified |
| Smart Money (/smart-money) | /api/smart-money/* | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not Verified |
| Broker Flow (/api/broker-flow/*) | floorsheet_trades | Not checked | floorsheet_trades, broker_flow_cache | Not checked | Not checked | Not checked | Not checked | cron (floorsheet-sync) | Not checked | Not Verified |

### 3.7 Floorsheet / Accumulation
| Section | Data Source | API | DB Table | Last Market Date | Last Updated | Live Conn | Hist Coverage | Auto Update | DB Status | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| Floorsheet (/floorsheet) | /api/floorsheet | polling | floorsheet_trades | Not checked | Not checked | None | Not checked | cron (floorsheet-sync) | Not checked | Not Verified |
| Floorsheet Live (/floorsheet-live) | /api/floorsheet-live | polling | floorsheet_trades | Not checked | Not checked | polling | Not checked | polling | Not checked | Not Verified |
| Accumulation (/accumulation) | /api/accumulation/* | Not checked | broker_flow_cache | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not Verified |

### 3.8 IPO / Share Apply
| Section | Data Source | API | DB Table | Last Market Date | Last Updated | Live Conn | Hist Coverage | Auto Update | DB Status | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| IPO (/ipo) | /api/ipo/* | polling | ipo_issues | Not checked | Not checked | None | Not checked | cron (ipo-collect) | Not checked | Not Verified |

### 3.9 Analytics / Scanners / Engines
| Section | Data Source | API | DB Table | Last Market Date | Last Updated | Live Conn | Hist Coverage | Auto Update | DB Status | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| AI Analysis (/ai-analysis) | /api/ai-analysis/suggest | on demand | ai_verdict_ledger | N/A | on demand | None | N/A | on demand | Not checked | Not Verified |
| Scanner (/scanner) | /api/scan/universe, /api/strategy-scan | polling | Not checked | Not checked | Not checked | None | N/A | Not checked | Not checked | Not Verified |
| Bullish Scanner | /api/bullish-scanner | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | cron (scan-execute?) | Not checked | Not Verified |
| Breakout (/breakout) | /api/breakout/overview | Not checked | breakout0_signals | Not checked | Not checked | Not checked | Not checked | cron (breakout-scan) | Not checked | Not Verified |
| Mercury (/mercury) | /api/mercury/* | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not Verified |
| Venus (/venus) | /api/venus/* | Not checked | venus_paper | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not Verified |
| Earth (/earth) | /api/earth/universe | Not checked | earth_paper | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not Verified |
| MFI Intelligence | /api/mfi-intelligence | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not Verified |
| RSI Intelligence | /api/rsi-intelligence | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not Verified |
| Probability | /api/probability/* | Not checked | probability_forecasts | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not Verified |
| Relative Strength | /api/relative-strength | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not Verified |
| Sector Rotation | /api/sector-rotation | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not Verified |
| Orderflow | /api/orderflow/analyze | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not Verified |
| Level Trading | /api/level-trading/* | Not checked | level_picks, level_scans | Not checked | Not checked | Not checked | Not checked | cron (level?) | Not checked | Not Verified |
| Fundamental | /api/fundamental/*, /api/company-detail/* | Not checked | company_fundamentals | Not checked | Not checked | None | Not checked | cron (company-fundamentals) | Not checked | Not Verified |
| Signals (/signals) | /api/signals/* | Not checked | signal_daily_snapshot, signal_performance_summary | Not checked | Not checked | Not checked | Not checked | cron (signal-snapshot) | Not checked | Not Verified |
| Strategies (/strategies) | /api/algo/* | Not checked | algo_strategies | Not checked | Not checked | Not checked | Not checked | cron (auto-trade) | Not checked | Not Verified |
| Paper Trading (/paper-trading) | /api/paper-trading/* | Not checked | paper_* | Not checked | Not checked | Not checked | Not checked | cron (auto-trader) | Not checked | Not Verified |
| Alerts (/alerts) | /api/alerts | Not checked | user_alerts | Not checked | Not checked | Not checked | Not checked | cron (alert-evaluator) | Not checked | Not Verified |
| Price Action (/price-action/*) | /api/price-action/* | Not checked | ohlcv_daily | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not Verified |
| Accumulation (detailed) | /api/accumulation/* | Not checked | accumulation_daily_decision | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked | Not Verified |

### 3.10 Other
| Section | Data Source | API | DB Table | Last Market Date | Last Updated | Live Conn | Hist Coverage | Auto Update | DB Status | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| News (/news) | /api/news | polling | company_news, sent_news | Not checked | Not checked | None | N/A | cron (push-news) | Not checked | Not Verified |
| Chat Room (/chat-room) | /api/chat-room/* | realtime | chat_* | N/A | realtime | Firebase | N/A | realtime | Not checked | Not Verified |
| Auth/Profile (/login, /signup, /profile) | /api/auth/*, /api/profile | on demand | users, sessions | N/A | on demand | None | N/A | on demand | Not checked | Not Verified |
| Terms (/terms) | /api/terms/* | on demand | user_terms_acceptance | N/A | on demand | None | N/A | on demand | Not checked | Not Verified |
| Notifications | /api/notifications, /api/push | polling/push | push_subscriptions, fcm_tokens | N/A | on demand | push | N/A | cron (notify) | Not checked | Not Verified |

Mobile pages (/m/*) mirror their desktop counterparts and share the same data sources and status.

## 4. A. High-Impact Problems

1. Index daily data is mostly invalid: 173 of 182 `index_daily` rows are non-trading days, flat placeholders, or have wrong OHLC ordering. This causes wrong candles and fallback to worse stored bars.
2. `ohlcv_daily` has 209 rows missing an OHLC field (open=0/high=0/low=0/close=0). They draw no candle but clutter storage.
3. Stock detail page (`/stock/[symbol]`) loads data once with no auto-refresh; stale during the session.
4. Market page polls `/api/live` every 10s and `/api/market-all` every 30s; no SSE. Acceptable but no live tick-level updates.
5. Dashboard uses SSE for NEPSE tick but 60s polling for summary/movers/indices; acceptable.
6. Many sections (broker, IPO, floorsheet, scanners, engines, paper trading, alerts, fundamentals) are Not Verified: their data sources, last update, and auto-update have not been checked against live sources.

## 5. B. Other Unverified or Outdated Sections

All sections in 3.4, 3.6, 3.7, 3.8, 3.9, 3.10 are marked Not Verified. Their APIs and DB tables are listed but not traced to a live source. Historical coverage, last update timestamps, and auto-update mechanisms are unverified.

## 6. C. Historical Missing Dates and Data Gaps

- `index_daily`: 13 trading days of NEPSE data (2026-12-11 to 2026-12-28). Many sector indices have flat/invalid rows on those days.
- `ohlcv_daily`: 659,287 rows. Invalid rows (209) have missing OHLC fields. Historical coverage per symbol not yet audited.
- Intraday candles: 336,093 rows, last write 2026-12-28 12:25 NPT (session ended early that day).
- `stocks`: 545 rows, 402 with LTP>0, last write 2026-12-28 12:26 NPT.
- Missing 12:26-15:00 on 2026-12-28 for all symbols (session stopped early). Cannot be recovered from free sources (they serve only the current session).

## 7. D. Root Causes

1. MeroLagani stopped returning stock data at 12:24:48 NPT on 2026-12-28; `buildCheckedDailyBars()` returned early and discarded the NEPSE direct board. Fixed by S1-S9 (deployed).
2. `index_daily` archive contains bad rows (weekends, flat placeholders, wrong OHLC ordering). The chart filters them but falls back to worse stored bars.
3. Many sections lack a verified data path; status unknown.
4. NEPSE Alpha has no permitted public API/socket; kept disabled.
5. No per-section verification has been done beyond market data.

## 8. E. Prioritized Repair Plan

1. (Pending your approval) Index daily repair: backup + quarantine + clamp + delete missing-field rows + code safety net (see separate preview in Section 9).
2. Deep-audit high-impact sections: Dashboard, Market, Stock detail, Watchlist, Portfolio, Indices, Historical OHLCV, Intraday/Advanced Chart, VSA, Broker, IPO.
3. For each: verify source, last update, DB write, frontend refresh, cross-section consistency.
4. Then lower-impact sections (scanners, engines, paper trading, chat, auth).
5. Final verification matrix.

No implementation without your explicit approval.

## 9. F. Index Repair Preview (Detailed)

### 9.1 Weekend rows (42)
These are `index_daily` rows dated on Saturday or Sunday (NEPSE closed in the Mon-Fri era since 2026-04-06). They should not exist.

Representative rows:
- NEPSE Index, 2026-12-12 (Saturday): open 0, high 2602.56, low 2588.02, close 2591.5
- NEPSE Index, 2026-12-13 (Sunday): open 0, high 2602.56, low 2588.02, close 2591.5 (duplicate of 12-12)
- Microfinance Index, 2026-12-12: open 0, high 0, low 0, close 4270.73
- (40 more similar sector-index rows on 12-12 and 12-13)

Full list available on request. Confirmed against NEPSE trading calendar: Saturday and Sunday are closed days in the Mon-Fri era (from 2026-04-06).

### 9.2 Flat-placeholder rows (31)
Rows where open=0 and high=low=close. These have no real OHLC range; they are placeholders.

Representative:
- Development Bank Index, 2026-12-11: open 0, high 5341.93, low 5341.93, close 5341.93
- Manufacturing And Processing, 2026-12-11: open 0, high 9974.3, low 9974.3, close 9974.3
- Microfinance Index, 2026-12-11: open 0, high 4257.36, low 4257.36, close 4257.36

Evidence of invalidity: open=0 (missing) and high=low (no range). A real index always has high>low on a trading day. These rows produce flat doji candles that are not real.

### 9.3 OHLC clamping rows (100)
Rows where high < open/close or low > open/close. Proposed fix: high = max(high, open, close); low = min(low, open, close). No prices invented; only reordering.

Representative (original -> proposed):
- Life Insurance, 2026-12-11: O 11422.17 H 11392.72 L 11392.72 C 11392.72 -> O 11422.17 H 11422.17 L 11392.72 C 11392.72
- Banking SubIndex, 2026-12-11: O 1610.46 H 1601.43 L 1601.43 C 1601.43 -> O 1610.46 H 1610.46 L 1601.43 C 1601.43
- Non Life Insurance, 2026-12-11: O 9302.58 H 9229.68 L 9229.68 C 9229.68 -> O 9302.58 H 9302.58 L 9229.68 C 9229.68
- Trading Index, 2026-12-11: O 2939.28 H 3008.08 L 3008.08 C 3008.08 -> O 2939.28 H 3008.08 L 2939.28 C 3008.08
- Mutual Fund, 2026-12-14: O 19.9 H 19.95 L 19.95 C 19.95 -> O 19.9 H 19.95 L 19.9 C 19.95

Full list (100 rows) available on request.

### 9.4 Incomplete OHLCV rows (209)
`ohlcv_daily` rows missing at least one OHLC field (open=0 or high=0 or low=0 or close=0).

Breakdown:
- 180 rows: all four fields zero (open=high=low=close=0), source "nepse-direct". These are placeholders.
- 10 rows: flat (open=0, high=low=close), source sharehub.
- 5 rows: open=0 but high>low (real range, missing open), source sharehub.
- 13 rows: high=0 (missing high), source sharehub.
- 1 row: low=0 (missing low), source sharehub.

Representative:
- GUFLPO, 2017-10-31: open 0, high 0, low 0, close 35, source sharehub
- HIDCL, 2016-07-12: open 0, high 359, low 328, close 359, source sharehub
- KRBL, 2024-12-01: open 772.3, high 846.6, low 0, close 814, source sharehub

These rows currently produce no candle (filtered by realDailyRows). They are harmless but clutter storage.

### 9.5 Impact of Proposed Changes

- Charts: index daily candles become valid (no more fallback to worse stored bars). Sector indices get real candles where data exists; gaps where data is missing (honest, no fake candles).
- Historical analytics: rows with corrected OHLC ordering improve accuracy. Deleted weekend/flat rows remove false data points.
- VSA Sensor: uses OHLCV; fewer false candles improves signal quality.
- Other sections: no direct impact (they read from stocks/ohlcv_daily filtered paths).

### 9.6 Safeguards

- No permanent deletion without approval. Proposed approach: quarantine (move to `index_daily_quarantine` / `ohlcv_daily_quarantine` tables) instead of delete, preserving originals.
- Backup already created and verified (see Section 0).
- Audit log: every proposed change recorded with original values.
- No invented prices: clamping only reorders existing values; missing fields are not filled.
- No code changes without separate approval.

### 9.7 Requested Decision

Please review the above and reply with one of:
- "Approve index repair as proposed" (quarantine + clamp + code safety net).
- "Approve with changes" (specify).
- "Reject" (keep as-is, only audit).

I will not implement anything until you explicitly approve.
