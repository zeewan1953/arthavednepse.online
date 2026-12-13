# ACTION NEPSE — API Documentation

**Project:** ACTION NEPSE  
**Audit Phase:** Phase 1 — Inspect, Document & Report Only  
**Status:** READ-ONLY inspection. No files were modified.

---

## API Endpoint Summary

| Category | Endpoint Count |
|----------|---------------|
| Market Data | ~12 |
| Stock Data | ~10 |
| Floorsheet Data | ~8 |
| Broker Data | ~12 |
| Historical Data | ~6 |
| Portfolio Data | ~3 |
| Watchlist Data | 0 (localStorage only) |
| Signals | ~6 |
| News | ~2 |
| Notifications | ~2 |
| User Authentication | 0 (client-side only) |
| System/Admin | ~10 |
| Other | ~15 |
| **Total** | **~90+** |

---

## Frontend API Routes (`src/app/api/`)

### Market Data Endpoints

| # | Method | Endpoint | Purpose | Frontend Consumer | Status |
|---|--------|----------|---------|-------------------|--------|
| 1 | GET | `/api/live` | Live market data (all stocks) | Dashboard, Market, Watchlist, Portfolio, AppHeader | ✅ Working |
| 2 | GET | `/api/nepse-summary` | NEPSE index summary with AI analysis | Dashboard | ✅ Working |
| 3 | GET | `/api/movers` | Top gainers/losers/turnover/volume | Dashboard MoversPanel | ✅ Working |
| 4 | GET | `/api/indices` | NEPSE index and sub-indices | Dashboard, AppHeader | ✅ Working |
| 5 | GET | `/api/market-status` | Market open/closed status | Dashboard, Portfolio, AppHeader | ✅ Working |
| 6 | GET | `/api/stock-summary` | Stock-wise broker summary | Broker Analysis Summary tab | ✅ Working |

### Stock Data Endpoints

| # | Method | Endpoint | Purpose | Frontend Consumer | Status |
|---|--------|----------|---------|-------------------|--------|
| 7 | GET | `/api/security/[symbol]` | Stock details, history, order book depth | Stock Detail page | ✅ Working |
| 8 | GET | `/api/stocks` | Stock list with search | StockSearchPopup | ✅ Working |
| 9 | GET | `/api/companies` | Company fundamental list | Fundamental page | ✅ Working |
| 10 | GET | `/api/company-detail/[symbol]` | Individual company detail | — | ✅ Working |
| 11 | GET | `/api/company-search` | Company search | — | ✅ Working |
| 12 | GET | `/api/fundamental-external/[symbol]` | External fundamental data | — | ✅ Working |
| 13 | GET | `/api/stock-wise` | Stock-wise floorsheet with CMF/MFI/Z-score | Broker Analysis Stock tab | ✅ Working |
| 14 | GET | `/api/fs-stock` | Floorsheet by stock | — | ✅ Working |

### Floorsheet Data Endpoints

| # | Method | Endpoint | Purpose | Frontend Consumer | Status |
|---|--------|----------|---------|-------------------|--------|
| 15 | GET | `/api/floorsheet` | Floorsheet data | Floorsheet page | ✅ Working |
| 16 | GET | `/api/floorsheet/analysis` | Floorsheet analysis | — | ✅ Working |
| 17 | GET | `/api/floorsheet/sync` | Sync floorsheet data | Broker Analysis sync button | ✅ Working |
| 18 | GET | `/api/fs-broker` | Floorsheet by broker | — | ✅ Working |
| 19 | GET | `/api/fs-date` | Floorsheet by date | — | ✅ Working |
| 20 | GET | `/api/real-floorsheet` | Real floorsheet data | — | ✅ Working |
| 21 | GET | `/api/save-broker-data` | Save broker data | — | ✅ Working |

### Broker Data Endpoints

| # | Method | Endpoint | Purpose | Frontend Consumer | Status |
|---|--------|----------|---------|-------------------|--------|
| 22 | GET | `/api/merolagani-broker` | Broker data from MeroLagani | Broker Analysis, Summary tab | ✅ Working |
| 23 | GET | `/api/broker-wise/[brokerCode]` | Broker-wise daily history | Broker Analysis Broker tab | ✅ Working |
| 24 | GET | `/api/broker/[code]` | Broker detail | Broker Favorite tab | ✅ Working |
| 25 | GET | `/api/broker-analysis` | Comprehensive broker analysis | Floorsheet page | ✅ Working |
| 26 | GET | `/api/broker-coverage` | Data coverage info | Broker Analysis header | ✅ Working |
| 27 | GET | `/api/broker-daily-summary` | Broker daily summary | — | ⚠️ Partial |
| 28 | GET | `/api/broker-history` | Broker historical data | — | ⚠️ Partial |
| 29 | GET | `/api/broker-history-db` | Broker history from DB | — | ⚠️ Partial |
| 30 | GET | `/api/broker-holding` | Broker holdings | — | ⚠️ Partial |
| 31 | GET | `/api/broker-live/[id]` | Live broker data | — | ✅ Working |
| 32 | GET | `/api/broker-performance` | Broker performance | — | ✅ Working |
| 33 | GET | `/api/broker-stocks` | Broker stocks | — | ✅ Working |

### Historical Data Endpoints

| # | Method | Endpoint | Purpose | Frontend Consumer | Status |
|---|--------|----------|---------|-------------------|--------|
| 34 | GET | `/api/history` | Historical price data | — | ✅ Working |
| 35 | GET | `/api/chart/history` | Chart history data | Chart page | ✅ Working |
| 36 | GET | `/api/chart/today-snapshot` | Today's chart snapshot | Chart page | ✅ Working |
| 37 | GET | `/api/chart/symbols` | Stock symbols for chart | Chart page | ✅ Working |
| 38 | GET | `/api/chart/symbol-info` | Symbol info for chart | Chart page | ✅ Working |
| 39 | GET | `/api/indicators/[symbol]/history` | Indicator history | Indicators page | ✅ Working |
| 40 | GET | `/api/indicators/matrix` | Indicators matrix | Indicators page | ✅ Working |
| 41 | GET | `/api/index-graph` | Index graph data | — | ✅ Working |

### Portfolio Data Endpoints

| # | Method | Endpoint | Purpose | Frontend Consumer | Status |
|---|--------|----------|---------|-------------------|--------|
| 42 | GET | `/api/portfolio/exposure` | Portfolio sector exposure | Portfolio page | ✅ Working |

### Signals Endpoints

| # | Method | Endpoint | Purpose | Frontend Consumer | Status |
|---|--------|----------|---------|-------------------|--------|
| 43 | GET | `/api/signals` | Trading signals | — | ✅ Working |
| 44 | GET | `/api/signals/sector` | Signals by sector | — | ✅ Working |
| 45 | GET | `/api/signals/performance` | Signal performance | Signals Performance page | ✅ Working |
| 46 | GET | `/api/signals/performance/history` | Signal performance history | — | ✅ Working |
| 47 | GET | `/api/relative-strength` | Relative strength | — | ✅ Working |

### News Endpoints

| # | Method | Endpoint | Purpose | Frontend Consumer | Status |
|---|--------|----------|---------|-------------------|--------|
| 48 | GET | `/api/news` | News aggregation (5 sources) | News page | ✅ Working |
| 49 | GET | `/api/news/article/[route]` | Individual news article | News page | ✅ Working |

### Notifications Endpoints

| # | Method | Endpoint | Purpose | Frontend Consumer | Status |
|---|--------|----------|---------|-------------------|--------|
| 50 | GET | `/api/notifications` | User notifications | Notification system | ✅ Working |
| 51 | GET | `/api/notifications/[id]` | Individual notification | — | ✅ Working |
| 52 | GET | `/api/push` | Push notifications | — | ✅ Working |
| 53 | POST | `/api/push/subscribe` | Subscribe to push | — | ✅ Working |
| 54 | POST | `/api/push/unsubscribe` | Unsubscribe from push | — | ✅ Working |

### Authentication Endpoints

| # | Method | Endpoint | Purpose | Status |
|---|--------|----------|---------|--------|
| 55 | POST | `/api/auth/google` | Google OAuth | ⚠️ Not used (client-side auth instead) |

### System/Admin Endpoints

| # | Method | Endpoint | Purpose | Status |
|---|--------|----------|---------|--------|
| 56 | GET | `/api/health-check` | System health | ✅ Working |
| 57 | GET | `/api/health/data-completeness` | Data completeness check | ✅ Working |
| 58 | GET | `/api/system/status` | System status | ✅ Working |
| 59 | GET | `/api/debug-env` | Debug environment | ⚠️ Dev only |
| 60 | GET | `/api/verify-data` | Data verification | ✅ Working |
| 61 | GET | `/api/healer-log` | Self-healer logs | ⚠️ Partial |
| 62 | GET | `/api/trade-log` | Trade log | ✅ Working |
| 63 | POST | `/api/trade-log/submit` | Submit trade log | ✅ Working |
| 64 | GET | `/api/data-collector` | Data collection trigger | ⚠️ Partial |
| 65 | GET | `/api/backfill` | Historical backfill | ⚠️ Partial |

### IPO Endpoints

| # | Method | Endpoint | Purpose | Status |
|---|--------|----------|---------|--------|
| 66 | GET | `/api/ipo/issues` | IPO issues list | ✅ Working |
| 67 | GET | `/api/ipo/issues/[id]` | Individual IPO issue | ✅ Working |
| 68 | GET | `/api/ipo/calendar` | IPO calendar | ✅ Working |
| 69 | POST | `/api/ipo/allotment-check` | Check IPO allotment | ✅ Working |

### Cron/Scheduled Endpoints

| # | Method | Endpoint | Purpose | Status |
|---|--------|----------|---------|--------|
| 70 | GET | `/api/cron/collect` | Data collection cron | ⚠️ Partial |
| 71 | GET | `/api/cron/alert-evaluator` | Alert evaluation cron | ⚠️ Partial |
| 72 | GET | `/api/cron/auto-trader` | Auto-trader cron | ⚠️ Partial |
| 73 | GET | `/api/cron/auto-trader/tick` | Auto-trader tick cron | ⚠️ Partial |
| 74 | GET | `/api/cron/broker-sync` | Broker sync cron | ⚠️ Partial |
| 75 | GET | `/api/cron/company-fundamentals` | Fundamentals cron | ⚠️ Partial |
| 76 | GET | `/api/cron/health-check` | Health check cron | ⚠️ Partial |
| 77 | GET | `/api/cron/indicator-compute` | Indicator compute cron | ⚠️ Partial |
| 78 | GET | `/api/cron/ipo-collect` | IPO collect cron | ⚠️ Partial |
| 79 | GET | `/api/cron/retention` | Data retention cron | ⚠️ Partial |
| 80 | GET | `/api/cron/signal-backtest` | Signal backtest cron | ⚠️ Partial |
| 81 | GET | `/api/cron/signal-snapshot` | Signal snapshot cron | ⚠️ Partial |

### Other Endpoints

| # | Method | Endpoint | Purpose | Status |
|---|--------|----------|---------|--------|
| 82 | GET | `/api/algo/strategies` | Algo strategies | ⚠️ Partial |
| 83 | GET | `/api/algo/strategies/[id]` | Individual algo strategy | ⚠️ Partial |
| 84 | GET | `/api/analyse/[symbol]` | Stock analysis | ⚠️ Partial |
| 85 | GET | `/api/auto-trader` | Auto-trader | ⚠️ Partial |
| 86 | GET | `/api/auto-trader/pnl` | Auto-trader P&L | ⚠️ Partial |
| 87 | GET | `/api/broker-flow/[symbol]/[date]` | Broker flow | ⚠️ Partial |
| 88 | GET | `/api/broker-flow/overview` | Broker flow overview | ⚠️ Partial |
| 89 | GET | `/api/categories` | Categories | — |
| 90 | GET | `/api/deep-research` | Deep research | ⚠️ Partial |
| 91 | GET | `/api/demo/prices` | Demo prices | ✅ Working |
| 92 | GET | `/api/datafeed` | Datafeed | ⚠️ Partial |
| 93 | GET | `/api/stream` | Stream data | ⚠️ Partial |
| 94 | GET | `/api/alerts` | Alerts | ⚠️ Partial |
| 95 | GET | `/api/alerts/[id]` | Individual alert | ⚠️ Partial |
| 96 | GET | `/api/paper-trading/portfolio` | Paper trading portfolio | ✅ Working |
| 97 | GET | `/api/paper-trading/orders` | Paper trading orders | ✅ Working |
| 98 | GET | `/api/paper-trading/orders/[id]` | Individual order | ✅ Working |
| 99 | GET | `/api/paper-trading/history` | Trade history | ✅ Working |
| 100 | GET | `/api/paper-trading/performance` | Performance | ✅ Working |
| 101 | POST | `/api/paper-trading/reset` | Reset portfolio | ✅ Working |

---

## Backend Python API (`nepse-pipeline/api/main.py`)

This is a **separate FastAPI backend** for the floorsheet pipeline. It runs independently of the Next.js API.

| # | Method | Endpoint | Purpose | Status |
|---|--------|----------|---------|--------|
| 1 | GET | `/health` | Health check | ✅ (Python backend) |
| 2 | GET | `/floorsheet/{trade_date}` | All trades for a date (cache-first from PostgreSQL) | ✅ (Python backend) |
| 3 | GET | `/floorsheet/{trade_date}/symbol/{symbol}` | Trades filtered by symbol | ✅ (Python backend) |
| 4 | GET | `/search` | On-demand search with cache-aside | ✅ (Python backend) |
| 5 | GET | `/status/{trade_date}` | Data version/polling status | ✅ (Python backend) |

**Note:** The Python FastAPI backend is **not currently running** (Python not installed on this machine). It is designed to run on port 8000.

---

## Data Source Priority (per API endpoint)

Most frontend API endpoints follow this fallback chain:

```
1. MeroLagani (primary - real NEPSE data)
   ↓
2. NEPSE direct API (@rumess/nepse-api)
   ↓
3. Suraj API (nepseapi.surajrimal.dev) - floorsheet fallback
   ↓
4. Local SQLite/libsql database (darisir.db)
   ↓
5. Static fallback values
```

---

## Authentication

**No backend authentication is implemented.** Authentication is entirely client-side:
- `src/lib/useAuth.tsx` — Auth provider using `localStorage`
- Users are stored in browser localStorage under key `dari-sir-user`
- Passwords are stored in plaintext in localStorage (security concern)
- `/api/auth/google` exists but is not used by the frontend

---

## API Calling Methods

- **Frontend → API:** `fetch()` with `cache: "no-store"` for real-time data
- **Polling:** Custom `usePoll` hook (30s during market hours, 5 min when closed)
- **Persistent Polling:** `usePersistentPoll` with localStorage hydration
- **Caching:** Next.js `cached()` wrapper with TTL (3s-3600s depending on endpoint)
- **Timeouts:** 8-second timeout on NEPSE API calls via `safeNepseCall`

---

**ACTION NEPSE — API Documentation Report Complete.**  
Total API endpoints identified: **~100+** (frontend + backend)  
No source files or API endpoints were modified.