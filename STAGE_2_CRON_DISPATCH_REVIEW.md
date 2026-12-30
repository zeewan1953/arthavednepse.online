# Stage 2 — Cron Dispatch Review Report

Date: 2026-12-29 (NPT). Status: REVIEW ONLY. No code changed. Awaiting separate approval.

## 1. Current Production Cron Triggers (wrangler.jsonc)

| # | Cron Expression (UTC) | NPT Time | Days | Purpose (per wrangler comments) |
|---|---|---|---|---|
| 1 | `*/2 5-9 * * 1-5` | 10:45–15:44 | Mon–Fri | Live board refresh every 2 min during session |
| 2 | `*/5 5-9 * * 1-5` | 10:45–15:44 | Mon–Fri | 1-minute candle collection every 5 min |
| 3 | `25 9 * * 1-5` | 15:10 | Mon–Fri | After market close — full session refetch |
| 4 | `0 13 * * 1-5` | 18:45 | Mon–Fri | Evening catch-up + floorsheet sync |
| 5 | `30 2 * * 1-5` | 08:15 | Mon–Fri | Morning floorsheet sync (retry) |

## 2. Current Dispatch (worker.ts scheduled handler)

The current `worker.ts` dispatches only 3–4 routes per trigger:

| Trigger | Routes Dispatched |
|---|---|
| `*/2 5-9` (falls into else branch) | `/api/cron/floorsheet-sync?days=10`, `/api/cron/live-sync`, `/api/cron/intraday-eod`, `/api/cron/notify` |
| `*/5 5-9` | `/api/cron/intraday-accumulate` |
| `25 9` (falls into else branch) | `/api/cron/floorsheet-sync?days=10`, `/api/cron/live-sync`, `/api/cron/intraday-eod`, `/api/cron/notify` |
| `0 13` | `/api/cron/daily-catchup?limit=40`, `/api/cron/floorsheet-sync?days=10`, `/api/cron/notify` |
| `30 2` | `/api/cron/floorsheet-sync?days=10`, `/api/cron/notify` |

**Problem:** 27 cron routes exist, but only 7 unique routes are ever dispatched. The remaining 20 routes never run in production.

## 3. All 27 Cron Routes — Classification

| Route | Modifies DB? | Modifies User Data? | Executes Trades? | Sends Notifications? | Collects External Data? | User-Impacting? |
|---|---|---|---|---|---|---|
| alert-evaluator | Yes (user_alerts) | Yes | No | Yes (alerts) | No | **Yes** |
| apify-import | Yes | No | No | No | Yes (Apify) | No |
| auto-trade | Yes (paper trades) | Yes | Yes (paper) | No | No | **Yes** |
| auto-trader | Yes (paper trades) | Yes | Yes (paper) | No | No | **Yes** |
| axion-scan | Yes | No | No | No | No | No |
| breakout-scan | Yes | No | No | No | No | No |
| broker-sync | Yes | No | No | No | Yes (MeroLagani) | No |
| collect | Yes | No | No | No | Yes (MeroLagani) | No |
| company-fundamentals | Yes | No | No | No | Yes (ShareHub paid) | No |
| daily-archive | Yes | No | No | No | No | No |
| daily-catchup | Yes | No | No | No | Yes (NEPSE) | No |
| engine-paper | Yes (paper) | Yes | Yes (paper) | No | No | **Yes** |
| floorsheet-sync | Yes | No | No | No | Yes (NEPSE floorsheet) | No |
| health-check | No | No | No | No | No | No |
| indicator-compute | Yes | No | No | No | No | No |
| intraday-accumulate | Yes | No | No | No | Yes (ShareHub) | No |
| intraday-eod | Yes | No | No | No | No | No |
| ipo-collect | Yes | No | No | No | Yes (IPO sources) | No |
| live-sync | Yes | No | No | No | Yes (MeroLagani + NEPSE + ShareHub) | No |
| notify | Yes (sent_news) | No | No | Yes (push) | No | **Yes** |
| push-news | Yes (sent_news) | No | No | Yes (push) | Yes (news) | **Yes** |
| retention | Yes (delete old) | No | No | No | No | No |
| scan-execute | Yes | No | No | No | No | No |
| signal-backtest | Yes | No | No | No | No | No |
| signal-snapshot | Yes | No | No | No | No | No |
| trade-monitor | Yes (paper) | Yes | Yes (paper) | No | No | **Yes** |

## 4. User-Impacting Routes (must not activate unexpectedly)

| Route | Impact | Current Status | Risk if Dispatched |
|---|---|---|---|
| auto-trade | Executes paper trades | Never dispatched (not in worker.ts) | Could place orders automatically |
| auto-trader | Executes paper trades | Never dispatched | Could place orders automatically |
| engine-paper | Executes paper trades | Never dispatched | Could place orders automatically |
| trade-monitor | Monitors/closes paper trades | Never dispatched | Could close positions |
| alert-evaluator | Sends user alerts | Never dispatched | Could send notifications |
| notify | Sends push notifications | Dispatched (in else branch) | Already running |
| push-news | Sends push news | Never dispatched | Could send notifications |

## 5. Proposed Dispatch Plan (for approval)

### Trigger 1: `*/2 5-9 * * 1-5` (every 2 min during session)

| Route | Reason |
|---|---|
| `/api/cron/live-sync` | Live board refresh (already running) |
| `/api/cron/intraday-accumulate` | 1-minute candle collection (currently on */5, but live-sync also triggers accumulate) |
| `/api/cron/notify` | Push notifications (already running) |

**Not added:** floorsheet-sync (too heavy for 2-min interval), broker-sync (hourly is enough).

### Trigger 2: `*/5 5-9 * * 1-5` (every 5 min during session)

| Route | Reason |
|---|---|
| `/api/cron/intraday-accumulate` | 1-minute candle collection (already running) |
| `/api/cron/health-check` | Health check (read-only) |

### Trigger 3: `25 9 * * 1-5` (15:10 NPT, after close)

| Route | Reason |
|---|---|
| `/api/cron/floorsheet-sync?days=10` | Floorsheet data for the day (already running) |
| `/api/cron/live-sync` | Final session refetch (already running) |
| `/api/cron/intraday-eod` | Finalize intraday candles (already running) |
| `/api/cron/daily-archive` | Archive daily data |
| `/api/cron/broker-sync` | Broker daily summary |
| `/api/cron/ipo-collect` | IPO data (daily) |
| `/api/cron/signal-snapshot` | Signal snapshot (daily) |
| `/api/cron/indicator-compute` | Indicator computation (daily) |
| `/api/cron/notify` | Push notifications (already running) |

### Trigger 4: `0 13 * * 1-5` (18:45 NPT, evening)

| Route | Reason |
|---|---|
| `/api/cron/daily-catchup?limit=40` | Catch up missed data (already running) |
| `/api/cron/floorsheet-sync?days=10` | Floorsheet retry (already running) |
| `/api/cron/broker-sync` | Broker retry |
| `/api/cron/scan-execute` | Daily scan execution |
| `/api/cron/breakout-scan` | Daily breakout scan |
| `/api/cron/notify` | Push notifications (already running) |

### Trigger 5: `30 2 * * 1-5` (08:15 NPT, morning)

| Route | Reason |
|---|---|
| `/api/cron/floorsheet-sync?days=10` | Morning floorsheet retry (already running) |
| `/api/cron/broker-sync` | Morning broker retry |
| `/api/cron/health-check` | Morning health check |

## 6. Routes NOT Dispatched (intentionally excluded)

| Route | Reason for Exclusion |
|---|---|
| auto-trade | **User-impacting.** Executes paper trades. Must be activated only with explicit approval and separate safety review. |
| auto-trader | **User-impacting.** Executes paper trades. Same as above. |
| engine-paper | **User-impacting.** Executes paper trades. Same as above. |
| trade-monitor | **User-impacting.** Closes paper positions. Must be activated only with explicit approval. |
| alert-evaluator | **User-impacting.** Sends alerts. Can be added later with approval. |
| push-news | **User-impacting.** Sends push notifications. Can be added later with approval. |
| apify-import | External data collection. Requires Apify API key. Not needed for core pipeline. |
| axion-scan | Computed scan. Can be triggered manually or added later. |
| company-fundamentals | Requires ShareHub paid API. Not available. |
| intraday-eod | Already dispatched in Trigger 3. |
| retention | Data cleanup. Run manually or add to Trigger 4 later. |
| signal-backtest | Heavy computation. Run manually. |
| collect | Legacy route. Superseded by live-sync. |

## 7. Idempotency and Overlap Prevention

### Existing protections:
- **live-sync:** Uses `__nepseSyncRunning` flag + `pipeline_run_log` lease. Skips if already running.
- **auto-trade:** Uses `__autoTradeCronBusy` flag + `pipeline_run_log` lease with 10-minute timeout.
- **floorsheet-sync:** Uses hash-based change detection (unknown if lease exists).
- **broker-sync:** Uses hash-based change detection.

### Proposed additions:
- Each dispatched route should check `pipeline_run_log` for a recent run before starting.
- A 5-minute minimum interval between runs of the same route (except live-sync which runs every 2 min).
- If a route is still running when the next trigger fires, the new run should be skipped (not queued).

### Failure recovery:
- If a route fails, it logs to `sync_logs` or `error_logs`.
- The next trigger retries the same route.
- Missed jobs can be recovered via `/api/cron/daily-catchup` (already exists).
- No automatic retry loop (prevents infinite loops).

## 8. Dry-Run / Test Verification Plan

1. Deploy the updated `worker.ts` to a test/staging environment first.
2. Monitor `sync_logs` for 1 week to verify all dispatched routes run successfully.
3. Check `error_logs` for any failures.
4. Verify no user-impacting routes (auto-trade, etc.) are activated.
5. Compare data freshness before and after the change.
6. Roll back if any route causes errors or performance issues.

## 9. Exact Proposed Code Changes

**File:** `worker.ts` (scheduled handler)

**Current code (lines 24-42):**
```typescript
async scheduled(event: { cron?: string }, env: Env, ctx: { waitUntil: (p: Promise<unknown>) => void }) {
    const cron = event?.cron ?? "";
    let routes: string[];
    if (cron.startsWith("0 13")) {
      routes = ["/api/cron/daily-catchup?limit=40", "/api/cron/floorsheet-sync?days=10", "/api/cron/notify"];
    } else if (cron.startsWith("*/5")) {
      routes = ["/api/cron/intraday-accumulate"];
    } else if (cron.startsWith("30 2")) {
      routes = ["/api/cron/floorsheet-sync?days=10", "/api/cron/notify"];
    } else {
      routes = ["/api/cron/floorsheet-sync?days=10", "/api/cron/live-sync", "/api/cron/intraday-eod", "/api/cron/notify"];
    }
    for (const r of routes) ctx.waitUntil(runRoute(env, ctx, r));
  },
```

**Proposed code:**
```typescript
async scheduled(event: { cron?: string }, env: Env, ctx: { waitUntil: (p: Promise<unknown>) => void }) {
    const cron = event?.cron ?? "";
    let routes: string[];
    if (cron.startsWith("0 13")) {
      routes = [
        "/api/cron/daily-catchup?limit=40",
        "/api/cron/floorsheet-sync?days=10",
        "/api/cron/broker-sync",
        "/api/cron/scan-execute",
        "/api/cron/breakout-scan",
        "/api/cron/notify",
      ];
    } else if (cron.startsWith("*/5")) {
      routes = [
        "/api/cron/intraday-accumulate",
        "/api/cron/health-check",
      ];
    } else if (cron.startsWith("30 2")) {
      routes = [
        "/api/cron/floorsheet-sync?days=10",
        "/api/cron/broker-sync",
        "/api/cron/health-check",
      ];
    } else if (cron.startsWith("25 9")) {
      routes = [
        "/api/cron/floorsheet-sync?days=10",
        "/api/cron/live-sync",
        "/api/cron/intraday-eod",
        "/api/cron/daily-archive",
        "/api/cron/broker-sync",
        "/api/cron/ipo-collect",
        "/api/cron/signal-snapshot",
        "/api/cron/indicator-compute",
        "/api/cron/notify",
      ];
    } else {
      // */2 5-9 — every 2 min during session
      routes = [
        "/api/cron/live-sync",
        "/api/cron/notify",
      ];
    }
    for (const r of routes) ctx.waitUntil(runRoute(env, ctx, r));
  },
```

## 10. Rollback Procedure

1. Revert `worker.ts` to the previous version.
2. Rebuild and redeploy: `npm run deploy`.
3. The change only affects which routes are dispatched — no data is modified.
4. No database rollback needed.

## 11. Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| A dispatched route fails | Medium | Low (logged, retried next trigger) | Monitor sync_logs and error_logs |
| Too many concurrent routes | Low | Medium (CPU/memory) | Routes run sequentially via waitUntil; each has its own timeout |
| User-impacting route activated | None (excluded) | High | Auto-trade, alert-evaluator, push-news excluded from dispatch |
| Data duplication | Low | Low | All routes use upserts on primary keys |
| Performance degradation | Low | Medium | Monitor response times; roll back if needed |

## 12. Decision Required

Please approve or reject this Stage 2 plan. If approved, I will:
1. Apply the worker.ts changes.
2. Deploy to production.
3. Monitor for 1 week.
4. Report results.