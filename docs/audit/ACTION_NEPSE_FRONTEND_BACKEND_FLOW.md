# ACTION NEPSE — Frontend ↔ Backend Connection Map

**Project:** ACTION NEPSE  
**Audit Phase:** Phase 1 — Inspect, Document & Report Only  
**Status:** READ-ONLY inspection. No files were modified.

---

## ⚠️ Important Architecture Note

The project has **TWO independent data flows**:

1. **Frontend Flow** (Next.js → Next.js API Routes → External APIs + SQLite)
2. **Backend Pipeline Flow** (Python/FastAPI → PostgreSQL ← Playwright Scraper)

These flows are **not directly connected** — they operate in parallel. The frontend does not call the Python FastAPI backend, and the Python backend does not call the Next.js API routes.

---

## Data Flow 1: Frontend (Primary User Path)

### Overall Flow

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                         FRONTEND DATA FLOW                                    │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  USER ACTION                                                                │
│       │                                                                     │
│       ▼                                                                     │
│  React Component (page.tsx)                                                 │
│       │                                                                     │
│       │ usePoll / fetch()                                                   │
│       ▼                                                                     │
│  Next.js API Route (src/app/api/*/route.ts)                                 │
│       │                                                                     │
│       ├──────────────┬──────────────┬──────────────┐                       │
│       ▼              ▼              ▼              ▼                       │
│  External API   External API   Local DB       External API                │
│  (MeroLagani)   (NEPSE direct) (SQLite/libsql) (Suraj / News sites)      │
│       │              │              │              │                       │
│       └──────────────┴──────────────┴──────────────┘                       │
│       │                                                                     │
│       ▼                                                                     │
│  Processed JSON Response                                                    │
│       │                                                                     │
│       ▼                                                                     │
│  React Component renders UI                                                 │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

### Detailed Flow by Feature

#### A. Live Market Data

```
User opens /dashboard or /market
       │
       ▼
usePoll("/api/live", 30000ms)
       │
       ▼
GET /api/live ─────────────────────────────────────────┐
       │                                               │
       ▼                                               │
lib/nepse.ts → fetchMeroLaganiSummary()                │
       │ (https://merolagani.com/handlers/              │
       │  webrequesthandler.ashx?type=market_summary)   │
       │                                               │
       ├─ If success (50+ stocks) ──→ Return data      │
       │                                   │           │
       │                                   ▼           │
       │                          saveLiveSnapshot()   │
       │                          syncMeroOhlcv()      │
       │                                   │           │
       └─ If fail ──→ getNepse().getLiveMarket()        │
                         │                             │
                         ├─ If success ──→ Return data │
                         │                             │
                         └─ If fail ──→ DB fallback   │
                               (getAllStocks +         │
                                getOhlcMap)            │
                                                       │
                                                       ▼
                                               Response: { data, count, source }
                                                       │
                                                       ▼
                                               React component renders
                                               ticker, market stats, movers
```

**Refresh Interval:** 30 seconds (market open), 5 minutes (market closed)  
**Caching:** `cached("live", 3000, ...)` — 3 second server cache  
**LocalStorage:** Not used for live data (always fresh)

#### B. NEPSE Summary / AI Analysis

```
User opens /dashboard
       │
       ▼
usePoll("/api/nepse-summary", 60000ms)
       │
       ▼
GET /api/nepse-summary
       │
       ▼
fetchLive() ──→ MeroLagani stock data ──→ analyze()
       │                               │
       │                               ▼
       │                          Compute: up/down counts,
       │                          pivot points, RSI, MACD,
       │                          Fibonacci, recommendation
       │                               │
       ▼                               │
getNepse().getNepseIndex() ───────────┘
       │
       ▼
Response: Full summary with sentiment, recommendation, confidence
```

**Refresh Interval:** 60 seconds  
**AI Analysis:** Computed server-side (no external AI API used for summary)

#### C. Stock Detail Page

```
User navigates to /stock/[symbol]
       │
       ▼
fetch("/api/security/[symbol]", { cache: "no-store" })
       │
       ▼
1. Try NEPSE API:
   - resolveSecurityId(symbol)
   - getSecurityDetailsById(id)
   - getPriceHistoryById(id, 1000)
   - getMarketDepth(symbol)
       │
       ├─ If success ──→ Return { details, history, depth }
       │
       └─ If fail ──→ Fallback:
          - buildHistoryFromDb(symbol) [SQLite]
          - buildDetailsFromMero(symbol) [MeroLagani]
                         │
                         ▼
                  Return { details, history, depth: null }
```

**Refresh Interval:** 5 second cache (`cached("security:${symbol}", 5000, ...)`)  
**Synthetic Data:** If fewer than 22 historical candles, `generateSyntheticCandles()` augments data

#### D. Broker Analysis

```
User opens /broker-analysis
       │
       ▼
Multiple parallel fetches:
       │
       ├─ GET /api/merolagani-broker ──→ Broker list (91 brokers)
       ├─ GET /api/broker-coverage ──→ Data coverage info
       └─ GET /api/stock-wise ──→ Stock-wise floorsheet data
                                                        │
                                                        ▼
                                              classifyTrades() [tick-rule]
                                              computeCMF(), computeMFI(),
                                              computeVolumeZScore()
                                                        │
                                                        ▼
                                              Response: stocks with
                                              estBuyVolume, estSellVolume,
                                              estNetVolume, cmf, mfi, volZ
```

**Refresh Intervals:**  
- Broker list: 5 seconds (keep-alive)  
- Stock-wise data: 30 seconds (auto-refresh)  
- Broker-wise data: 5 seconds (per broker)

#### E. Portfolio (Client-Side)

```
User opens /portfolio
       │
       ▼
useLots() / useSetups() ──→ localStorage (dari-sir-user, watchlist)
       │
       ▼
usePoll("/api/live", 2000ms when open) ──→ LTP map
       │
       ▼
Compute WACC per holding, P/L, allocation
       │
       ▼
fetch("/api/security/[symbol]") ──→ Per-holding signals (RSI, MACD, etc.)
       │
       ▼
fetch("/api/portfolio/exposure") ──→ Sector exposure with concentration warnings
```

**Storage:** localStorage (client-side only, no backend API for portfolio CRUD)  
**Refresh:** 2 seconds when market open, 30 seconds when closed

#### F. News

```
User opens /news
       │
       ▼
usePoll("/api/news", 600000ms)  [10 minutes]
       │
       ▼
GET /api/news ──→ fetchNews()
       │
       ├─ fetchMeroLagani() ──→ merolagani.com/NewsList.aspx
       ├─ fetchShareSansar() ──→ sharesansar.com
       ├─ fetchCorporateKhabar() ──→ corporatekhabar.com
       ├─ fetchNepaliPaisa() ──→ nepalipaisa.com/api/GetNewsList
       └─ fetchArthaSansar() ──→ arthasansar.com
                     │
                     ▼
          Deduplicate by title, sort by time, limit 30
                     │
                     ▼
          Response: { news[], updatedAt }
```

**Refresh Interval:** 10 minutes  
**Sources:** 5 independent news websites (scraped or JSON API)

---

## Data Flow 2: Backend Python Pipeline (Independent)

### Overall Flow

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                      PYTHON BACKEND PIPELINE FLOW                            │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  SCHEDULER (APScheduler)                                                    │
│  Runs every 15 min, 11:00-15:00 NPT (market hours)                         │
│       │                                                                     │
│       ▼                                                                     │
│  Playwright Scraper (nepse_scraper.py)                                      │
│  │  Adapters: NepseAlphaAdapter / NepseOfficialAdapter                      │
│  │  Source: nepsealpha.com OR nepalstock.com.np                             │
│       │                                                                     │
│       ▼                                                                     │
│  Change Detector (pipeline/change_detector.py)                             │
│  │  Hash-based diff per day — skips DB write if unchanged                   │
│       │                                                                     │
│       ▼                                                                     │
│  Rule-based Validator (pipeline/cleaner.py)                                │
│  │  Types, ranges, broker codes, duplicates                                 │
│       │                                                                     │
│       ▼                                                                     │
│  AI Validator (pipeline/ai_validator.py) — OPTIONAL                        │
│  │  Claude API — only reviews flagged rows                                  │
│       │                                                                     │
│       ▼                                                                     │
│  PostgreSQL (nepse_db)                                                      │
│  Tables: floorsheet_trades, scrape_log, search_cache                        │
│       │                                                                     │
│       ▼                                                                     │
│  FastAPI (api/main.py) — Port 8000                                          │
│  Endpoints: /floorsheet/{date}, /search, /health, /status/{date}           │
│       │                                                                     │
│       ▼                                                                     │
│  (Not consumed by Next.js frontend — independent system)                    │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## API Calling Methods Summary

| Method | Usage | Locations |
|--------|-------|-----------|
| `fetch(url, { cache: "no-store" })` | Direct API calls from client components | All pages |
| `usePoll(url, intervalMs)` | Polling hook with loading/error state | Dashboard, Market, Portfolio, Watchlist, etc. |
| `usePersistentPoll(url, intervalMs)` | Polling with localStorage hydration | — |
| `cached(key, ttl, fn)` | Server-side caching wrapper | All API routes |
| `safeNepseCall(fn, context)` | NEPSE API call with 8s timeout | nepse.ts lib |
| `Promise.race([promise, timeout])` | Timeout wrapper | safeNepseCall, broker-analysis |

---

## Real-Time Update Mechanisms

| Mechanism | Implementation | Interval |
|-----------|---------------|----------|
| Polling | `usePoll` hook | 30s (open), 5min (closed) |
| Persistent Polling | `usePersistentPoll` with localStorage | Market-hours aware |
| Auto-refresh | `setInterval` in components | 5-30 seconds |
| Server Cache | `cached()` with TTL | 3s-3600s |
| localStorage Hydration | `usePersistentPoll` | On mount |

---

## Error Handling

| Pattern | Implementation |
|---------|---------------|
| Try/catch with fallback | Every API endpoint has multiple fallback sources |
| `safeNepseCall` | 8-second timeout, network error detection |
| Empty array fallbacks | All fetch calls return `[]` on failure |
| Error toasts | `NotificationContext` + toast overlay in AppHeader |
| Silent failures | Background fetches (cron keep-alive) catch and ignore errors |

---

## Caching Mechanisms

| Cache Type | Location | TTL | Purpose |
|------------|----------|-----|---------|
| Server cache | `cached()` wrapper | 3s-3600s | Reduce external API calls |
| Client poll cache | `usePoll` state | Poll interval | Avoid re-fetching on navigation |
| localStorage cache | `usePersistentPoll` | Indefinite | Survive page refresh |
| Next.js route cache | `dynamic: "force-dynamic"` | None | All API routes are dynamic |
| Live cache | `liveCache` variable | 60 seconds | Stock-wise floorsheet cache |

---

## Pagination

| Endpoint | Pagination Method |
|----------|------------------|
| `/api/stock-wise` | PAGE_SIZE=500, MAX_PAGES=20 (floorsheet pages) |
| `/api/companies` | page, dir, sort query params |
| `/api/news` | Limit 30 (hardcoded) |
| `/api/stocks` | Search query `q` |
| Most others | No pagination (return all) |

---

## Search and Filtering Logic

| Feature | Implementation | Location |
|---------|---------------|----------|
| Global search (floorsheet) | String includes filter on broker/stock | `/floorsheet` page |
| Stock search (MoversPanel) | Tab-based (gainers/losers/volume) | `/dashboard` |
| Broker search | Code or name includes filter | `/broker-analysis` |
| Stock search (popup) | Symbol or name includes filter | `StockSearchPopup` |
| Zero-sum search | Exact match first, then partial | `/floorsheet` |
| News filter | Category + text search | `/news` |
| Indicators filter | BUY/SELL signal grouping | `/indicators` |

---

## Frontend ↔ Backend Connection Gaps

| Gap | Description | Impact |
|-----|-------------|--------|
| Python backend not called by frontend | The FastAPI pipeline (`nepse-pipeline/`) is independent — frontend uses its own SQLite + external APIs | Floorsheet data from Python pipeline is not displayed in frontend |
| No backend auth | Client-side auth only, passwords in localStorage | Security risk |
| No WebSocket/SSE | All real-time data via polling | Higher latency, more requests |
| Duplicate data systems | SQLite (frontend) + PostgreSQL (backend) are separate | Data inconsistency risk |

---

**ACTION NEPSE — Frontend ↔ Backend Connection Map Report Complete.**  
Two independent data flows identified  
No source files or connections were modified.