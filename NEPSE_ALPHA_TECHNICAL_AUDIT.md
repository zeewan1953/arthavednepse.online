# NEPSE Alpha Technical Audit

Date: 2026-12-28. Read-only. No account, no paid access, no bypass.

## 1. What was checked

| Check | Result | Evidence |
|---|---|---|
| Public site reachable | Yes | `https://nepsealpha.com/live-market` → HTTP 200, 177 KB |
| Chart page | Yes | `/nepse-chart` → HTTP 200, 41 KB (shell only) |
| Price export page | Yes | `/nepse-data` → HTTP 200, 257 KB, but 0 `<tr>` rows and no symbol JSON: table is built in the browser |
| `robots.txt` | **Restricted** | `Disallow: /api/*`, `/rest/v1/*`, `/trading/1/*`, `/trading/0/*`, `/trading-menu/*`, `/admin/*`, `/force-url-key` |
| Server-rendered quotes | **No** | no `symbol` key in the HTML, no `__NEXT_DATA__` block with rows |
| Documented public API | **No** | no public API docs. A 2023 Nepse Alpha post offers a **paid data API**: services include live market data, live floorsheet, market summary, closing prices, index/sub-index, financials; contact `info@nepsealpha.com` |
| Public WebSocket | **Not found / not permitted** | live streaming sits under the chart/trading paths. Those paths are disallowed by robots, and no documented stream protocol exists |
| Widgets | Offered | `https://nepsealpha.com/widgets/guide` says iframe embeds need no key. That is an embed, not a data feed. Direct fetch from this server returned 403 (bot wall) |
| Terms | Commercial data is sold | the 2023 post is the only stated channel for redistribution. Scraping is not authorized |

## 2. Conclusion

1. NEPSE Alpha has **no free, documented, permitted interface** for automated live or historical candles.
2. The only data the app can legally use from NEPSE Alpha today is:
   - the **paid API** (email `info@nepsealpha.com`), or
   - **iframe widgets** on a page (no data in the app's own database), or
   - normal public HTML pages, which contain no quote rows for our parser.
3. A WebSocket does **not** exist in any usable form for us. Any claim of a "NEPSE Alpha live socket" would be false.

## 3. What already exists in the codebase

| Item | File | State |
|---|---|---|
| NEPSE Alpha HTML ingester | `src/lib/ingest/nepsealpha.ts` | present, off by default (`NEPSEALPHA_ENABLED=1` turns it on). Reads only `/live-market` HTML, never `/api` or `/rest/v1`. Returns `blocked: true` on a bot wall |
| Worker | `src/lib/ingest/runner.ts` | present, 5 s timer, single flight, writes `market_live(source=nepsealpha)` |
| Gateway channel | `src/lib/gateway/market-gateway.ts` | `nepsealpha` channel exists and is merged into `unified` |
| Source registry | `src/lib/agent/intel/datasets.ts` | NEPSE Alpha marked `restricted-api`, HTML only |
| Robots policy | same file | `/api`, `/rest/v1`, `/trading` refused |

**Action taken: none.** Turning the ingester on needs the owner's decision, and with today's HTML it would find 0 rows.

## 4. What we need from the owner to use NEPSE Alpha as a real feed

1. Either a **paid API key** from `info@nepsealpha.com` (then we add a small adapter and one new source name in `market_live`; schema unchanged), or
2. Written permission to read a specific public page, or
3. Accept iframe widgets only (visual embed, no data in our DB).

Without one of these, NEPSE Alpha stays as an optional, disabled corroboration source. We do not bypass robots or generate an undocumented endpoint.
