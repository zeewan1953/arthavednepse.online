# ACTION NEPSE — Database & Data Storage Map

**Project:** ACTION NEPSE  
**Audit Phase:** Phase 1 — Inspect, Document & Report Only  
**Status:** READ-ONLY inspection. No files were modified.

---

## ⚠️ Critical Finding: Dual Database System

The project uses **TWO separate database systems**:

1. **Frontend (Next.js):** SQLite/libsql database (`darisir.db`) — local file or Turso remote
2. **Backend Pipeline (Python/FastAPI):** PostgreSQL database (`nepse_db`)

These are **independent** and do not share data directly.

---

## Database 1: Frontend SQLite/libsql (`darisir.db`)

**Location:** `src/lib/db.ts`  
**Library:** `@libsql/client`  
**Path:** `data/darisir.db` (local) or `/tmp/darisir.db` (Vercel)  
**Remote Option:** Turso (`TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN` env vars)

### Tables

| # | Table Name | Purpose | Key Fields |
|---|-----------|---------|------------|
| 1 | `users` | User accounts | id, email, mobile, name, passwordHash, verified, createdAt |
| 2 | `sessions` | User sessions | token, userId, expiresAt, createdAt |
| 3 | `otps` | OTP verification | email, codeHash, purpose, expiresAt, attempts, createdAt |
| 4 | `password_resets` | Password reset | email, codeHash, expiresAt, attempts, createdAt |
| 5 | `stocks` | Synced stock list | symbol, name, lastTradedPrice, percentageChange, totalTradeQuantity |
| 6 | `stock_daily_ohlcv` | Daily OHLCV candles | symbol, tradeDate, open, high, low, close, volume |
| 7 | `indicator_daily_signal` | Daily indicator signals | symbol, indicator_name, trade_date, raw_value, signal |
| 8 | `stock_sector_mapping` | Symbol to sector mapping | symbol, sector |
| 9 | `live_snapshots` | Live market snapshots | — |
| 10 | `floorsheet_trades` | Floorsheet trade records | — |

### Seed Data

| File | Path | Description |
|------|------|-------------|
| Seed DB | `seed/darisir.db` | Pre-seeded database copied to /tmp on Vercel cold start |

---

## Database 2: Backend PostgreSQL (`nepse_pipeline`)

**Location:** `nepse-pipeline/db/models.py`  
**Library:** SQLAlchemy 2.0 + psycopg2-binary  
**Default URL:** `postgresql+psycopg2://nepse_user:nepse_pass@localhost:5432/nepse_db`  
**Config:** Via `.env` file (`DATABASE_URL`)

### Tables

| # | Table Name | Purpose | Key Fields |
|---|-----------|---------|------------|
| 1 | `floorsheet_trades` | Individual floorsheet trade contracts | id, trade_date, symbol, buyer_broker, seller_broker, quantity, rate, amount, contract_no, trade_time, status, flag_reason, ai_verdict, ai_explanation, scraped_at |
| 2 | `scrape_log` | Scrape tracking per date | trade_date (PK), row_hash, data_version, row_count, flagged_count, first_scraped_at, last_checked_at, last_changed_at |
| 3 | `search_cache` | On-demand search cache | id, query_key, resolved, created_at, resolved_at |

### Table Details

#### floorsheet_trades
```sql
CREATE TABLE IF NOT EXISTS floorsheet_trades (
    id              SERIAL PRIMARY KEY,
    trade_date      DATE NOT NULL,
    symbol          VARCHAR(20) NOT NULL,
    buyer_broker    VARCHAR(10) NOT NULL,
    seller_broker   VARCHAR(10) NOT NULL,
    quantity        INTEGER NOT NULL,
    rate            DOUBLE PRECISION NOT NULL,
    amount          DOUBLE PRECISION NOT NULL,
    contract_no     VARCHAR(50),
    trade_time      VARCHAR(10),
    status          VARCHAR(20) DEFAULT 'clean',
    flag_reason     TEXT,
    ai_verdict      VARCHAR(30),
    ai_explanation  TEXT,
    scraped_at      TIMESTAMP DEFAULT NOW(),
    CONSTRAINT uq_trade_date_contract UNIQUE (trade_date, contract_no)
);
CREATE INDEX ix_symbol_date ON floorsheet_trades (symbol, trade_date);
CREATE INDEX ix_buyer_broker_date ON floorsheet_trades (buyer_broker, trade_date);
CREATE INDEX ix_seller_broker_date ON floorsheet_trades (seller_broker, trade_date);
```

#### scrape_log
```sql
CREATE TABLE IF NOT EXISTS scrape_log (
    trade_date          DATE PRIMARY KEY,
    row_hash            VARCHAR(64) NOT NULL,
    data_version        INTEGER DEFAULT 1,
    row_count           INTEGER DEFAULT 0,
    flagged_count       INTEGER DEFAULT 0,
    first_scraped_at    TIMESTAMP DEFAULT NOW(),
    last_checked_at     TIMESTAMP DEFAULT NOW(),
    last_changed_at     TIMESTAMP DEFAULT NOW()
);
```

#### search_cache
```sql
CREATE TABLE IF NOT EXISTS search_cache (
    id           SERIAL PRIMARY KEY,
    query_key    VARCHAR(200) UNIQUE NOT NULL,
    resolved     BOOLEAN DEFAULT FALSE,
    created_at   TIMESTAMP DEFAULT NOW(),
    resolved_at  TIMESTAMP
);
```

---

## Static Data Files (`public/`)

| # | File | Path | Type | Purpose |
|---|------|------|------|---------|
| 1 | Broker Summary Latest | `public/data/broker-summary-latest.json` | JSON | Latest broker summary (91 brokers, source: merolagani) |
| 2 | Broker Summary 2026-06-26 | `public/data/broker-summary-2026-06-26.json` | JSON | Historical broker summary snapshot |
| 3 | Service Worker | `public/sw.js` | JavaScript | PWA service worker |
| 4 | Logo SVG | `public/axion-logo.svg` | Image | Project logo |
| 5 | Various SVG icons | `public/*.svg` | Image | UI icons |

### broker-summary-latest.json Structure
```json
{
  "date": "2026-06-26",
  "source": "merolagani",
  "brokers": [
    {
      "brokerCode": "58",
      "brokerName": "Naasa Securities Co. Ltd.",
      "purchaseAmt": 172483102.4,
      "sellAmt": 240997839.2,
      "netAmt": -68514736.8,
      "totalAmt": 413480941.6
    },
    ...
  ]
}
```
Contains 91 broker records with purchase/sell/net/total amounts.

---

## Data Storage Mapping by Feature

| Feature | Storage System | Table/File | Read by API | Displayed on Page |
|---------|---------------|------------|-------------|-------------------|
| NEPSE market data | External API (MeroLagani) | — | `/api/live` | Dashboard, Market, AppHeader |
| Stock prices | External API + SQLite | `stocks`, `stock_daily_ohlcv` | `/api/stocks`, `/api/security` | Stock Detail, Market |
| Historical prices | SQLite | `stock_daily_ohlcv` | `/api/chart/history` | Chart page |
| Floorsheet records | PostgreSQL | `floorsheet_trades` | Python FastAPI `/floorsheet/{date}` | Broker Analysis, Floorsheet |
| Broker transactions | External (MeroLagani) + PostgreSQL | `merolagani_broker_daily` | `/api/broker-wise` | Broker Analysis |
| Broker summaries | Static JSON | `public/data/broker-summary-*.json` | — | Broker Analysis |
| Company fundamentals | Seed JSON + SQLite | — | `/api/companies` | Fundamental page |
| Technical indicators | SQLite | `indicator_daily_signal` | `/api/indicators` | Indicators page |
| Portfolio records | localStorage (client-side) | — | — | Portfolio page |
| Watchlists | localStorage (client-side) | — | — | Watchlist page |
| User information | SQLite | `users` | — | Login/Signup |
| Signals | SQLite + computed | `indicator_daily_signal` | `/api/signals` | Dashboard, Stock Detail |
| News | External APIs (5 sources) | — | `/api/news` | News page |
| Notifications | localStorage + API | — | `/api/notifications` | NotificationBell |

---

## Data Freshness / Cache Strategy

| Endpoint | Cache TTL | Source | Notes |
|----------|-----------|--------|-------|
| `/api/live` | 3 seconds | MeroLagani → NEPSE → DB | Very short cache |
| `/api/nepse-summary` | 60 seconds | MeroLagani + NEPSE | Market summary |
| `/api/movers` | 8 seconds | MeroLagani → NEPSE → DB | Movers data |
| `/api/indices` | 8 seconds | NEPSE → Vercel → Static | Sub-indices |
| `/api/market-status` | 10 seconds | NEPSE → Calculated | Market open/close |
| `/api/security/[symbol]` | 5 seconds | NEPSE → DB + MeroLagani | Stock detail |
| `/api/stock-wise` | 60 seconds | NEPSE floorsheet → DB | With CMF/MFI/Z-score |
| `/api/broker-wise/[code]` | No cache | PostgreSQL | Broker daily history |
| `/api/news` | 600 seconds (10 min) | 5 news sources | News aggregation |

---

## External Data Sources

| # | Source | URL | Data Type | Used By |
|---|--------|-----|-----------|---------|
| 1 | MeroLagani | `https://merolagani.com` | Live market, broker data, news | Primary source for most endpoints |
| 2 | NEPSE Official | `https://nepalstock.com.np` | Index, securities, floorsheet | Fallback / primary for some endpoints |
| 3 | Suraj API | `https://nepseapi.surajrimal.dev` | Floorsheet, live market | Floorsheet fallback |
| 4 | ShareSansar | `http://www.sharesansar.com` | News | News aggregation |
| 5 | CorporateKhabar | `https://corporatekhabar.com` | News | News aggregation |
| 6 | NepaliPaisa | `https://nepalipaisa.com` | News (JSON API) | News aggregation |
| 7 | ArthaSansar | `https://arthasansar.com` | News | News aggregation |
| 8 | Vercel Indices | `https://nepse-data-sand.vercel.app` | Index data | Indices fallback |

---

## Data Integrity Notes

1. **No foreign key relationships** between frontend SQLite tables and backend PostgreSQL tables — they are completely separate systems.
2. **Passwords stored in plaintext** in localStorage (client-side auth only).
3. **No backend authentication** — `/api/auth/google` exists but is unused.
4. **Floorsheet data** in PostgreSQL is only as current as the last successful scrape (scheduler runs every 15 min during market hours).
5. **NEPSE official API has no date picker** — only today's floorsheet is available; historical data must be captured by the scheduler while live.

---

**ACTION NEPSE — Database & Data Storage Map Report Complete.**  
Total tables: **13+** (frontend + backend)  
Total static data files: **2 JSON + service worker**  
Total external data sources: **8**  
No source files or database records were modified.