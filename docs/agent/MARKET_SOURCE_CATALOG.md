# Market source catalog

Checked on 2026-12-14 with a plain HTTP GET and each site's robots.txt.

| Source | Access | robots.txt | Datasets we can use | Evidence |
|---|---|---|---|---|
| MeroLagani | public | no robots file (404 page) | daily bars, market summary, indices, fundamentals, broker summary | `GET /MarketSummary.aspx` → 200, 64 KB HTML |
| ShareHub Nepal | restricted API | `Disallow: /api/`, `page=`, `sort=` | daily bars and trades from **HTML pages only** | root → 200; robots rule read directly |
| NEPSE (official) | auth required | no readable rule | daily bars, indices (existing direct calls) | `/api/nots/market-summary` → 401 |
| NepseTrading | public | `Allow: /` (chart assets blocked) | market summary, indices | root → 200, 768 KB HTML |
| NEPSE Alpha | restricted API | `Disallow: /api/*`, `/rest/v1/*`, `/trading/*` | daily bars, fundamentals from HTML pages | robots rule read directly |

## Rules

- A source is used only for a dataset listed above.
- A path that robots.txt disallows is never requested by the new intelligence layer.
- The existing collectors are unchanged. Their older ShareHub API calls are recorded here as a known conflict.
- Authority order for daily bars: NEPSE, MeroLagani, NEPSE Alpha, ShareHub, NepseTrading.

## Not available without a new agreement or token

- Official intraday trade feed.
- Official floorsheet API.
- Any dataset behind a login or CAPTCHA.
