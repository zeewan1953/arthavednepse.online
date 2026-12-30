# Stage 6 — Incremental Update Improvements: Gap Analysis

Date: 2026-12-29 (NPT). Status: REVIEW ONLY. No code changed. Awaiting separate approval.

## 1. What Already Exists

### 1.1 Payload Hash (live-sync.ts)

The `live-sync.ts` module already implements payload hashing:

- **`stableHash()`** — SHA-256 hash of the payload (date, stock board, checked bars, rejected, index, broker).
- **`loadStoredHash()`** — Reads the hash from `live_sync_state` table (persistent across restarts).
- **`storeHash()`** — Writes the hash to `live_sync_state` table.
- **Hash check:** `if (hash === state.lastHash)` → skip write, return `{ changed: false }`.

This means the system **already** avoids re-writing identical data. The hash covers all persisted fields.

### 1.2 Diff-based Updates (market-gateway.ts)

The gateway already implements delta-based updates:

- **`diff(prev, next)`** — Compares previous and next boards, returns only changed fields.
- **`applyBoard()`** — Applies a board and publishes only the changed fields.
- **`replaySince(since)`** — Replays missed updates to reconnecting clients.
- **Buffer:** Last 400 updates retained for replay.

### 1.3 Incremental Historical Fetching

- **`fetchShareHubRecentDaily()`** — Fetches only recent daily rows (3 pages, 10 per page).
- **`fetchShareHubLatest()`** — Fetches only the latest row for a symbol.
- **`fetchShareHubLatestMany()`** — Batch fetch with concurrency cap.
- **`fetchShareHubIndexCandles()`** — Today's 1-minute candles only.
- **`fetchShareHubCompanyTicks()`** — Today's trade ticks only.

No full-history download occurs during live sync. Full history is only collected via `scripts/collect-sharehub-history2.mjs`.

### 1.4 Change Detection in Broker Sync

- **`computeHash()`** — Hashes broker data.
- **`getBrokerDailyHash()`** — Reads stored hash.
- Skip write if hash matches: `if (existingHash !== newHash) { brokerRows = await upsertBrokerDailySummary(...); }`.

### 1.5 Intraday Accumulation

- **`accumulateTodayIntraday()`** — Accumulates today's 1-minute candles.
- Runs at most once per minute: `if (Date.now() - state.lastAccumulateAt < 60_000) return;`.
- Idempotent upserts on (symbol, ts) primary key.

## 2. What Is Genuinely Missing

### 2.1 ETag / If-Modified-Since on API Responses

**Current state:** No API route sets `ETag` or `Last-Modified` headers. Clients cannot use conditional requests.

**Impact:** Every client request fetches the full response even if data hasn't changed. This wastes bandwidth but doesn't affect correctness.

**Proposed addition:** Add `ETag` header to responses from `/api/live`, `/api/chart/udf/history`, and `/api/nepse-summary`. The ETag would be derived from the `payloadHash` or the data's last-modified timestamp.

**Effort:** Low. Add a middleware or helper function.

### 2.2 Last-Processed Record ID / Cursor

**Current state:** The `live_sync_state` table stores only `payloadHash`. There is no cursor or last-processed record ID for incremental fetching.

**Impact:** When fetching historical data from ShareHub, the system fetches the latest page (page 1) and checks if the date matches today. There is no cursor to resume from a specific point.

**Proposed addition:** Add a `lastProcessedDate` column to `live_sync_state` to track the last date processed for incremental fetching.

**Effort:** Low. Schema change to `live_sync_state` (new column, not a production table).

### 2.3 Incremental Stock History Fetching

**Current state:** `fetchShareHubRecentDaily()` fetches the last 30 rows (3 pages × 10) for a symbol. It does not check if those rows already exist in the database.

**Impact:** Repeated calls fetch the same 30 rows even if they're already stored. This is wasteful but not incorrect (upserts prevent duplicates).

**Proposed addition:** Before fetching, check the latest stored date for the symbol. Only fetch rows newer than that date.

**Effort:** Medium. Requires a DB query before each fetch.

### 2.4 Compression of Large Historical Responses

**Current state:** No explicit compression on API responses. Next.js/Cloudflare may apply compression automatically, but it's not configured.

**Effort:** Covered in Stage 7.

## 3. Benchmark: Current vs Proposed

| Metric | Current | Proposed (with ETag) | Improvement |
|---|---|---|---|
| `/api/live` response size | ~177 KB | ~177 KB (first request), 0 KB (304 Not Modified) | Bandwidth savings on repeat requests |
| `/api/chart/udf/history` response size | ~50 KB | ~50 KB (first), 0 KB (304) | Bandwidth savings |
| `/api/nepse-summary` response size | ~5 KB | ~5 KB (first), 0 KB (304) | Minor |
| DB writes per tick (unchanged data) | 0 (hash check skips) | 0 (no change) | No difference |
| DB writes per tick (changed data) | ~546 stocks + 14 indices | Same | No difference |

## 4. Recommendation

The existing implementation is **already efficient** for the core use case:
- Payload hash prevents duplicate DB writes.
- Diff-based updates prevent duplicate WebSocket messages.
- Incremental fetching avoids full-history downloads.

The genuine gaps are:
1. **ETag/If-Modified-Since** on API responses (bandwidth savings for clients).
2. **Cursor tracking** for incremental historical fetching (avoids re-fetching known rows).

These are **performance optimizations**, not correctness fixes. They can be implemented without changing the data pipeline.

## 5. Proposed Changes (if approved)

### Change 1: Add ETag to `/api/live`
- Derive ETag from `payloadHash` or `lastSuccessAt` timestamp.
- Return 304 Not Modified if `If-None-Match` matches.

### Change 2: Add `lastProcessedDate` to `live_sync_state`
- New column (not a production table change — `live_sync_state` is a sync metadata table).
- Track the last date processed for incremental fetching.

### Change 3: Pre-fetch DB check in `fetchShareHubRecentDaily`
- Query `MAX(tradeDate)` for the symbol before fetching.
- Only fetch rows newer than the stored date.

## 6. Rollback Procedure

1. Revert the 3 changes.
2. Rebuild and redeploy.
3. No database rollback needed (ETag is response-only; `lastProcessedDate` column can be left in place).

## 7. Decision Required

Please approve or reject the Stage 6 improvements. If approved, I will:
1. Implement ETag on `/api/live` and `/api/nepse-summary`.
2. Add `lastProcessedDate` to `live_sync_state`.
3. Add pre-fetch DB check to `fetchShareHubRecentDaily`.
4. Run tests and report results.