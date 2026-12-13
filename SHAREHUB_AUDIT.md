# ShareHub Technical Chart — audit and data check (2026-12-12)

Reference: https://sharehubnepal.com/technical-chart/NEPSE
Docs: https://sharehubnepal.com/data/nepse-data-documentation/

No existing file or database was changed for this audit. No ShareHub data was
copied into our database.

## 1. What the reference page shows

The page opens, but the chart is behind a subscription. A modal covers the chart:

> "Upgrade Your Share Hub Subscription — As low as Rs 208 / month"

The page itself shows `- NaN` for the symbol block and no candles. The sidebar
tool buttons are icon-only in the accessibility tree, so their names cannot be
read. Their function cannot be tested without a paid login.

Conclusion: the reference chart is **not testable** from outside. Its tool list,
timeframes, indicator list and drawing list must not be guessed.

## 2. How their data is served

Network log of the page (public calls only):

| Call | Status | Notes |
|---|---|---|
| `/live/api/v1/nepselive/market-status` | 200 | `{isOpen:"CLOSE", asOf:"2026-12-11T15:00:00"}` |
| `/live/api/v2/nepselive/home-page-data` | 200 | 182 KB: summary, indices, 4 indices, 13 sub-indices, 360 stocks |
| `/data/api/v1/nepse-data/index-charts/NEPSE` | **401** | needs API key or bearer token |
| `/data/api/v1/nepse-data/price-history/NABIL` | **401** | needs API key or bearer token |

The documentation confirms:

- the data API needs a paid licence, an account login and an **IP allow-list**;
- each licence has a per-minute and a per-day limit;
- intraday chart calls exist in their marketing only as part of the paid app, not
  as a documented public endpoint;
- documented chart endpoints are daily only (`price-history`, `index-charts`).

**Decision: we do not call the paid endpoints, do not bypass auth, and do not
import their data.** Their licence does not allow copying into our database
without a written agreement.

## 3. Data comparison (public data only)

ShareHub public snapshot vs our chart store, session 2026-12-11.

| Field | ShareHub | Action Nepse | Difference | Result |
|---|---|---|---|---|
| NEPSE index close | 2591.50 | 2591.50 | 0 | match |
| NEPSE change | -9.84 | -9.84 (2591.50 − 2601.34) | 0 | match |
| NEPSE turnover | 3,401,705,448.91 | 3,177,693,943.35 | −223.9 M (−6.6%) | **differs** |
| NEPSE transactions | 32,096 | 31,082 | −1,014 (−3.2%) | **differs** |
| NEPSE volume | 8,393,857 | 7,489,931 | −903,926 (−10.8%) | **differs** |
| NABIL close | 554.00 (12-11) | 555.30 (12-10) | different session | not comparable |
| ADBL close | 360.10 (12-11) | 364.70 (12-10) | different session | not comparable |
| NICL close | 411.10 (12-11) | 415.70 (12-10) | different session | not comparable |

Cause of the two kinds of difference:

1. **Session gap.** Our stock history stops at 2026-12-10. A re-run of the
   backfill for NABIL, ADBL and NICL on 2026-12-12 returned the same last date
   (687 bars written, no 12-11 bar). The NEPSE stock price-history endpoint has
   not published the 2026-12-11 session yet, while the NEPSE **index** endpoint
   already has it. This is a source lag, not a bug in our code.
2. **Turnover/volume/transactions.** Both sources agree exactly on the index
   value and change, but not on session totals. NEPSE's index history reports
   3.18 B turnover and 31,082 trades; ShareHub reports 3.40 B and 32,096. The
   likely reasons are a different capture time (their 15:00 close snapshot) and
   a different scrip set. We keep the NEPSE figure and label the source. We do
   not overwrite it with a second vendor's number.

Our own stock sum for 2026-12-10 (419 symbols) is 3,595,709,030 turnover and
36,189 trades; the NEPSE index row for the same day says 3,494,205,688 and
36,068. Small gaps also exist inside one source, so totals must always be shown
with their source name.

## 4. Feature comparison

| Area | ShareHub | Action Nepse | Status |
|---|---|---|---|
| Chart page with symbol/timeframe | exists (paywalled) | exists at `/dashboard`, Analysis section | working |
| Daily history | paid daily API | 93,750 stock bars + 231 index bars | working |
| Intraday history | part of paid app, not public | none captured yet | not available |
| Indicator search/add/settings | cannot verify (paywall) | 30 built, 7 marked "not built" | partial |
| Drawing tools | cannot verify (paywall) | 12 tools, create/undo/redo/delete | partial (no edit/drag) |
| Compare | cannot verify | percent-normalized lines, max 3 | working |
| Daily data refresh | their own capture | NEPSE backfill + index refresh job | working |
| Public data licence | paid, IP allow-list | our data from NEPSE | — |

## 5. What we can build without their API

1. **Our own intraday capture.** Poll the NEPSE live feed during market hours
   (11:00–15:00 NPT) and build 1m/5m/15m/30m/1h bars from real ticks. This is the
   only legal way to get intraday history that matches their product. It starts
   empty and fills forward; no backfill is possible.
2. **A separate chart route** that uses only our own APIs, so the current
   dashboard file is not touched.
3. **A second source check** for session totals, kept as a comparison report and
   never written over NEPSE values.

## 6. Blocked items

- ShareHub chart tools: paywalled, cannot be inspected or copied.
- ShareHub data: paid licence + IP allow-list; no import.
- Our 2026-12-11 stock bars: NEPSE has not published that session in the stock
  history endpoint yet. The index session exists.
