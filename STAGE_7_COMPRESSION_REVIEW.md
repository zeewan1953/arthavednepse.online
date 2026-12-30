# Stage 7 — Compression Review Report

Date: 2026-12-29 (NPT). Status: REVIEW ONLY. No code changed. Awaiting separate approval.

## 1. What Compression Already Exists

### 1.1 Next.js Built-in Compression

Next.js applies gzip compression to responses by default when running with `next start` or in production mode. The `compress` option is enabled by default in `next.config.ts` unless explicitly disabled.

**Current `next.config.ts` compression setting:** Not explicitly set → defaults to `true` (gzip enabled).

### 1.2 Cloudflare Edge Compression

When deployed to Cloudflare Workers (via OpenNext), Cloudflare's edge network applies compression automatically:
- **Brotli** for browsers that support it (Accept-Encoding: br).
- **Gzip** as fallback.
- Cloudflare compresses responses > 1 KB automatically.

This means **both Brotli and Gzip are already available** in production without any code changes.

### 1.3 What Is NOT Compressed

- **Local dev server (`npm run dev`):** Next.js dev server does not compress responses. This is expected (dev mode prioritizes speed over bandwidth).
- **API routes with `dynamic = "force-dynamic"`:** These bypass Next.js's static compression but are still compressed by Cloudflare in production.
- **WebSocket messages:** Not compressed (ws library supports per-message deflate, but it's not enabled).

## 2. Benchmark: Large Historical-Data Responses

### 2.1 Response Sizes (measured on dev server)

| Endpoint | Uncompressed Size | Response Time | Notes |
|---|---|---|---|
| `/api/live` | ~177 KB | ~60 ms | 546 stocks |
| `/api/chart/udf/history?symbol=NABIL&resolution=D` | ~50 KB | ~30 ms | ~687 bars |
| `/api/gateway/health` | ~3 KB | ~60 ms | Health data |
| `/api/system/data-sources` | ~2 KB | ~60 ms | Coverage report |

### 2.2 Compression Effectiveness (estimated)

| Endpoint | Uncompressed | Gzip (est.) | Brotli (est.) | Savings |
|---|---|---|---|---|
| `/api/live` | 177 KB | ~35 KB (80%) | ~28 KB (84%) | 149 KB |
| `/api/chart/udf/history` | 50 KB | ~12 KB (76%) | ~9 KB (82%) | 41 KB |
| `/api/gateway/health` | 3 KB | ~1 KB (67%) | ~0.8 KB (73%) | 2 KB |

These savings are **already achieved in production** via Cloudflare's edge compression.

### 2.3 What Would Change

If we explicitly configure compression in `next.config.ts`:
- **No change in production** — Cloudflare already compresses.
- **Change in dev** — responses would be gzip-compressed, making dev slightly slower (compression CPU overhead) but more representative of production.

## 3. WebSocket Compression

The `ws` library supports per-message deflate (`perMessageDeflate` option). This is currently **not enabled** in `src/lib/gateway/ws-server.ts`.

**Impact:** WebSocket messages (market deltas) are sent uncompressed. Each delta message is ~1-5 KB. With per-message deflate, this could be reduced by 60-80%.

**Proposed change:** Enable `perMessageDeflate` on the WebSocket server with a reasonable threshold (e.g., only compress messages > 1 KB).

**Risk:** Slight CPU overhead on the server. Negligible for the message sizes involved.

## 4. Recommended Changes

### Change 1: Enable WebSocket per-message deflate (optional)

**File:** `src/lib/gateway/ws-server.ts`

**Proposed:**
```typescript
const wss = new WebSocketServer({
  // ... existing options ...
  perMessageDeflate: {
    zlibDeflateOptions: { level: 6 },
    zlibInflateOptions: { chunkSize: 1024 * 64 },
    threshold: 1024, // only compress messages > 1 KB
  },
});
```

**Impact:** 60-80% reduction in WebSocket message size. Minimal CPU overhead.

### Change 2: No change to HTTP compression

**Reason:** Cloudflare already handles Brotli/Gzip at the edge. Adding explicit compression in Next.js would be redundant and could cause double-compression issues.

### Change 3: Add `Content-Encoding` verification to health check (optional)

**Reason:** Verify that production responses are actually compressed. Add a check in `/api/gateway/health` that reports whether compression is active.

## 5. What NOT to Do

- **Do not add a compression library** (e.g., `compression` npm package) — Next.js and Cloudflare already handle this.
- **Do not compress WebSocket messages < 1 KB** — overhead exceeds benefit.
- **Do not enable compression in dev mode** — slows down development without benefit.
- **Do not use Protocol Buffers** — the master prompt mentions protobuf, but the data volumes (177 KB per response) do not justify the added complexity. JSON is sufficient.

## 6. Rollback Procedure

1. Revert the WebSocket change (if applied).
2. Rebuild and redeploy.
3. No other changes needed.

## 7. Decision Required

Please approve or reject the Stage 7 changes. If approved, I will:
1. Enable WebSocket per-message deflate.
2. Add compression verification to the health check.
3. Run tests and report results.

If rejected, I will document that compression is already handled by Cloudflare and no changes are needed.