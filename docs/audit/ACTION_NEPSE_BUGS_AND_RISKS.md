# ACTION NEPSE — Bugs, Missing Features & Risks

**Project:** ACTION NEPSE  
**Audit Phase:** Phase 1 — Inspect, Document & Report Only  
**Status:** READ-ONLY inspection. No files were modified.

---

## ⚠️ Important Rule

This report **documents problems only**. Nothing was fixed in this phase.

---

## Confirmed Problems (Verified from Source Code)

### 1. Security: Plaintext Passwords in localStorage

**File:** `src/lib/useAuth.tsx`  
**Severity:** HIGH  
**Description:** User passwords are stored in plaintext in browser localStorage under key `dari-sir-user`. The `UserProfile` type includes `password: string` and it is saved via `localStorage.setItem(KEY, JSON.stringify(u))`.  
**Risk:** Anyone with physical access to the browser can read all user passwords.  
**Location:** `src/lib/useAuth.tsx` lines 41-44, 58-59, 70-71, 84, 97

### 2. Security: No Backend Authentication

**File:** `src/app/api/auth/google/route.ts` (exists but unused)  
**Severity:** HIGH  
**Description:** All Next.js API routes are publicly accessible with no authentication middleware. The `/api/auth/google` route exists but the frontend uses client-side localStorage auth instead.  
**Risk:** Unauthorized access to all API endpoints including data collection, trade logging, and system status.  
**Location:** All `src/app/api/*/route.ts` files

### 3. Security: CORS Allow-All in Python Backend

**File:** `nepse-pipeline/api/main.py`  
**Severity:** MEDIUM  
**Description:** The Python FastAPI backend has `allow_origins=["*"]` which allows any origin to access the API.  
**Risk:** Cross-origin requests from malicious sites could access the backend API.  
**Location:** `nepse-pipeline/api/main.py` lines 35-40

### 4. Data: No Historical Floorsheet Access

**File:** `nepse-pipeline/api/main.py`  
**Severity:** MEDIUM  
**Description:** The NEPSE official source has no date picker — only today's floorsheet is available. Past dates not captured by the scheduler are permanently lost.  
**Risk:** Gaps in historical data if scheduler is down during market hours.  
**Location:** `nepse-pipeline/api/main.py` lines 74-82

### 5. Data: External API Dependency

**File:** Multiple API routes  
**Severity:** MEDIUM  
**Description:** The frontend relies heavily on MeroLagani (`merolagani.com`) and NEPSE (`nepalstock.com.np`) external APIs. If either is down, data falls back to stale database values or empty arrays.  
**Risk:** Application shows stale or no data when external APIs are unreachable.  
**Location:** `src/app/api/live/route.ts`, `src/app/api/movers/route.ts`, `src/app/api/nepse-summary/route.ts`

### 6. UI: Horizontal Scroll for Tables on Mobile

**File:** `src/app/globals.css`  
**Severity:** MEDIUM  
**Description:** Dense tables (10+ columns) use `overflow-x: auto` on mobile, which is poor UX.  
**Risk:** Poor mobile experience for broker analysis, portfolio, and floorsheet pages.  
**Location:** `src/app/globals.css` lines 466-470

### 7. UI: userScalable Disabled

**File:** `src/app/layout.tsx`  
**Severity:** LOW  
**Description:** `viewport` has `userScalable: false`, disabling pinch-to-zoom on mobile.  
**Risk:** Accessibility concern for users who need to zoom.  
**Location:** `src/app/layout.tsx` lines 33-38

---

## Suspected Problems (Not Fully Verified)

| # | Suspected Issue | Location | Why Suspected |
|---|----------------|----------|---------------|
| S1 | Python backend (FastAPI) not running | `nepse-pipeline/` | Python not installed on this machine; backend not tested |
| S2 | Turso remote DB not configured | `src/lib/db.ts` | `TURSO_DATABASE_URL` env var not set; falls back to local SQLite |
| S3 | Suraj API may be unreliable | `src/app/api/broker-analysis/route.ts` | External API `nepseapi.surajrimal.dev` is third-party with 8s timeout |
| S4 | News scraping may break | `src/app/api/news/route.ts` | HTML regex scraping of 5 news sites is fragile to site changes |
| S5 | localStorage data loss | `src/lib/useAuth.tsx`, `src/app/watchlist/page.tsx` | Clearing browser data deletes auth, watchlist, portfolio |
| S6 | No rate limiting | All API routes | No visible rate limiting on API endpoints |
| S7 | Build output committed | `.next/` directory | `.next` build cache appears to be in the repository |

---

## Missing Features (Requested but Not Found)

| Requested Feature | Status | Notes |
|-------------------|--------|-------|
| Real-time WebSocket updates | Missing | All data via polling (30s-600s intervals) |
| User roles/permissions | Missing | No admin/moderator/user role system |
| Password reset flow | Partial | `/api/password-resets` table exists but no UI |
| Email verification | Partial | `otps` table exists but no email service |
| Social login | Partial | `/api/auth/google` exists but unused |
| Data export (CSV/Excel) | Missing | No export functionality found |
| Dark mode toggle | Present | `ThemeProvider` with dark/light themes |
| PWA offline mode | Partial | `sw.js` exists but limited caching |

---

## Duplicate Components

| Component | Files | Notes |
|-----------|-------|-------|
| `types.ts` | `src/lib/types.ts` (x2) | Listed twice in file inventory — need to verify if duplicate file or listing artifact |
| `Header` component | `src/components/Header.tsx` and `src/components/AppHeader.tsx` | Two header components; `AppHeader` is used in layout |
| Broker table variants | `BrokerTableWithChart.tsx`, `ProfessionalBrokerTable.tsx`, `BrokerStocksGrid.tsx` | Multiple overlapping broker table components |

---

## Unused or Partially Used Components

| Component | File | Status |
|-----------|------|--------|
| Header.tsx | `src/components/Header.tsx` | Not imported in layout (AppHeader is used instead) |
| TradingViewChart.tsx | `src/components/TradingViewChart.tsx` | Not imported in any page |
| AlertConfigModal.tsx | `src/components/AlertConfigModal.tsx` | Alerts page exists but modal not clearly connected |
| deep-research API | `src/app/api/deep-research/route.ts` | No frontend page found |
| datafeed API | `src/app/api/datafeed/route.ts` | No frontend page found |
| stream API | `src/app/api/stream/route.ts` | No frontend page found |

---

## Technical Risks

| # | Risk | Severity | Mitigation Status |
|---|------|----------|-------------------|
| R1 | External API rate limits | MEDIUM | No visible rate limiting handling |
| R2 | NEPSE API changes break scraping | HIGH | Selectors marked as "TODO: VERIFY SELECTOR" in scraper |
| R3 | Database schema drift | MEDIUM | Two separate DB systems (SQLite + PostgreSQL) |
| R4 | No database migration system | MEDIUM | Schema created on startup via `CREATE TABLE IF NOT EXISTS` |
| R5 | Build cache in repo | LOW | `.next/` directory appears to be tracked |
| R6 | Large bundle size | LOW | Many lib files (~50) not code-split |
| R7 | No error boundaries | MEDIUM | No React error boundaries found |
| R8 | No loading skeletons | LOW | Basic loading spinners only |

---

## Data Integrity Risks

| # | Risk | Description |
|---|------|-------------|
| D1 | Stale data | Frontend cache TTL up to 600s (news) means data may be stale |
| D2 | No data validation on write | Client-side portfolio/watchlist writes to localStorage with no validation |
| D3 | Orphaned data | `scrape_log` and `search_cache` tables may accumulate orphaned entries |
| D4 | Timezone issues | Market hours based on `Asia/Kathmandu` but server may be in different timezone |

---

## Separation: Confirmed vs Suspected

| Category | Count | Items |
|----------|-------|-------|
| **Confirmed Problems** | 7 | Items 1-7 above |
| **Suspected Problems** | 7 | Items S1-S7 above |
| **Missing Features** | 6 | WebSocket, roles, password reset, email verification, social login, export |
| **Duplicate Components** | 3 | types.ts, Header, broker tables |
| **Unused Components** | 6 | Header, TradingViewChart, AlertConfigModal, deep-research, datafeed, stream |

---

**ACTION NEPSE — Bugs & Risks Report Complete.**  
7 confirmed problems | 7 suspected problems | 6 missing features  
No source files were modified.