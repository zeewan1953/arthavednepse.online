# ACTION NEPSE — System Overview

**Project:** ACTION NEPSE  
**Full Form:** Advanced Computing & Trading Intelligence Optimization Network for Nepal Stock Exchange  
**Description:** An intelligent Nepal Stock Exchange (NEPSE) analytics and trading research platform for market data collection, historical data analysis, floorsheet intelligence, broker analysis, technical indicators, market signals, portfolio insights, and data-driven decision support.

**Audit Phase:** Phase 1 — Inspect, Document & Report Only  
**Status:** READ-ONLY inspection. No files were modified.

---

## 1. Project Architecture

### High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                           ACTION NEPSE                                    │
├─────────────────────────────────────────────────────────────────────────┤
│                                                                         │
│  FRONTEND (Next.js 16 + React 19 + Tailwind CSS)                       │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────────┐    │
│  │ Pages       │  │ Components  │  │ Lib / Utilities             │    │
│  │ (~40 routes)│  │ (~18 UI comp)│  │ (~50 TS modules)            │    │
│  └─────────────┘  └─────────────┘  └─────────────────────────────┘    │
│                           │                                            │
│                           │ fetch() API calls                          │
│                           ▼                                            │
│  BACKEND API (Next.js Route Handlers)                                 │
│  (~90+ API endpoints in src/app/api/)                                 │
│                           │                                            │
│         ┌───────────────┼───────────────┐                              │
│         │               │               │                              │
│         ▼               ▼               ▼                              │
│  Local SQLite         Python Backend   External APIs                   │
│  (libsql/Turso)       (FastAPI)        (MeroLagani, NEPSE, Suraj)     │
│  darisir.db           (nepse-pipeline/)                                │
│                                                                         │
└─────────────────────────────────────────────────────────────────────────┘
```

### Technology Stack

| Layer | Technology | Version | Purpose |
|-------|-----------|---------|---------|
| Frontend Framework | Next.js | 16.2.7 | App Router, SSR/SSG, API routes |
| UI Library | React | 19.2.4 | Component framework |
| Styling | Tailwind CSS | v4 | Utility-first CSS |
| Language | TypeScript | 5.x | Type safety |
| Backend API | Next.js Route Handlers | — | Serverless API endpoints |
| Python Backend | FastAPI | 0.115.0 | Floorsheet pipeline (nepse-pipeline/) |
| Python DB | SQLAlchemy | 2.0.35 | ORM for PostgreSQL |
| Python Scraper | Playwright | 1.47.0 | Web scraping (floorsheet) |
| Python Scheduler | APScheduler | 3.10.4 | Automated data collection |
| Frontend DB | @libsql/client | — | SQLite (local) or Turso (remote) |
| Backend DB | PostgreSQL | — | Floorsheet trades storage |
| Fonts | Geist Sans / Geist Mono | — | Via next/font |
| Icons | Font Awesome 6.5.0 | — | Via CDN |
| Charts | lightweight-charts | 5.2.0 | TradingView charting engine |
| Auth | Custom (localStorage) | — | Client-side auth |

---

## 2. Deployment Targets

| Target | Configuration File | Status |
|--------|-------------------|--------|
| Vercel | `vercel.json` | Configured |
| Localhost | `next dev` (port 3000) | Working |
| Python Backend | `uvicorn api.main:app` | Not yet tested locally |

---

## 3. Key Design Decisions Observed

1. **Multi-source data fetching**: Every API endpoint tries multiple data sources with fallbacks (MeroLagani → NEPSE direct → Suraj API → local DB → static fallback).
2. **Client-side polling**: `usePoll` hook polls APIs every 30s (market open) or 5 min (market closed).
3. **localStorage persistence**: Auth, watchlist, portfolio, poll data all persist in browser localStorage.
4. **Dual database systems**: Frontend uses SQLite/libsql (`darisir.db`), backend pipeline uses PostgreSQL.
5. **No build-time data**: All data is fetched at runtime from external APIs.

---

## 4. Verified Running State (as of audit)

- **Frontend dev server:** Running at `http://localhost:3000` ✅
- **Dashboard page:** Loads successfully with real NEPSE data ✅
- **NEPSE Index:** Displays 2,598.08 (+0.06%) ✅
- **Market data:** Live data from MeroLagani ✅
- **Broker Analysis page:** Loads successfully ✅
- **Backend Python pipeline:** Not yet running (Python not yet installed on this machine) ⏳

---

**ACTION NEPSE — System Overview Report Complete.**  
No source files were modified during this inspection.