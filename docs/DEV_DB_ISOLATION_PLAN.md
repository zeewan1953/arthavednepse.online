# Development Database Isolation Plan

## Current State
- `.env.local`: `TURSO_DATABASE_URL` and `CHART_TURSO_DATABASE_URL` both point to production Turso instance `libsql://nepali-bajar-zeewan1953.aws-ap-south-1.turso.io`.
- Cloudflare Worker secrets (not in repo) hold the same production URLs.
- There is no separate development database.

## Goal
- Local development uses a separate Turso database (or local SQLite).
- Production credentials are never in development config.
- No fallback to production when dev config is missing (fail fast).

## Exact Commands (NOT EXECUTED — for review)

### 1. Create Dev Turso Database
```bash
turso db create nepali-bajar-dev
turso db show nepali-bajar-dev --url   # get dev URL
turso db tokens create nepali-bajar-dev  # get dev token
```

### 2. Update .env.local (local only, never committed)
```bash
# Replace production URLs with dev URLs
TURSO_DATABASE_URL=libsql://nepali-bajar-dev-<org>.turso.io
TURSO_AUTH_TOKEN=<dev-token>
CHART_TURSO_DATABASE_URL=libsql://nepali-bajar-dev-<org>.turso.io
CHART_TURSO_AUTH_TOKEN=<dev-token>
```

### 3. Seed Dev Database (schema only, no production data copy)
```bash
# Apply chart schema
node -e "require('./src/lib/charting/store').migrate().then(r=>console.log(r))"
# Apply app schema (floorsheet/broker tables)
node -e "require('./src/lib/db').migrate().then(r=>console.log(r))"
```

### 4. Optional: Seed with recent subset (read-only export from prod)
```bash
# Export last 30 days of ohlcv_daily from prod (read-only SELECT)
# Insert into dev DB (no prod writes)
# Script: scripts/seed-dev-subset.mjs (to be written, not yet created)
```

### 5. Fail-Fast Guard (code change, not yet implemented)
Add to `src/lib/charting/store.ts` `init()`:
```js
if (process.env.NODE_ENV === "development" && !process.env.CHART_TURSO_DATABASE_URL?.includes("dev")) {
  throw new Error("Dev environment must use dev database, not production.");
}
```

### 6. Cloudflare Secrets (production only, unchanged)
- Production secrets remain in Cloudflare dashboard.
- Dev uses `.env.local` only.

## Rollback
- Restore `.env.local` from `.env.local.bak` (create before change).
- No production data touched.

## What Is NOT Changed
- No production database writes.
- No schema migrations on production.
- No Cloudflare secret changes.
- No deployment.

## Verification After Implementation
1. `chartDbTarget()` returns dev URL in local dev.
2. No fallback to production when dev config missing (app fails to start).
3. All existing tests pass against dev DB.
4. Production behavior unchanged.
