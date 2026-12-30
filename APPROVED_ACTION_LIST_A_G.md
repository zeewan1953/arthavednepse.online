# Exact Action List — Repair Groups A–G (Conditional, Not Yet Executed)

Date: 2026-12-29 (NPT). Status: ACTION LIST ONLY. No production data, code, schema, or UI has been changed. Each group requires separate explicit approval before execution.

Backups preserved (untouched): `D:/nepse/backups/project_20261229.tar.gz`, `D:/nepse/backups/db_20261229/main.sql`, `chart.sql` (both verified: 0 mismatches).

## Group A — Quarantine Invalid `index_daily` Rows (Working Copy First)

- **Tables:** `index_daily` (source, 182 rows), new `index_daily_quarantine` (working copy only).
- **Records:** 173 of 182 rows.
  - A1 Weekend: 42 rows (2026-12-12 Sat, 2026-12-13 Sun, 2026-12-19 Sat; 14 indices each).
  - A2 Flat: 31 rows (open=0, high=low=close; 9 on 12-11, 6 each on 12-22/23/28, 1 each on 12-15/16/17/18).
  - A3 OHLC-ordering: 100 rows (high<open 66, high<close 13, low>open 28, low>close 0).
- **Valid rows retained:** 9.
- **Proposed change:** INSERT the 173 rows into `index_daily_quarantine` with columns: indexName, tradeDate, open, high, low, close, change, perChange, volume, category (WEEKEND/FLAT/CLAMP), reason, quarantined_at, original_source = 'index_daily', proposed_clamped_high, proposed_clamped_low (unverified hint). Then DELETE those 173 rows from `index_daily` on the working copy only.
- **Price modification:** NONE. No value is changed.
- **Affected files:** working copy DB only. No source files.
- **Rollback:** Re-insert the 173 rows from `index_daily_quarantine` into `index_daily` (original values stored). Or restore from verified backup `main.sql`/`chart.sql`.
- **Approval needed:** Yes, per group.

## Group B — Quarantine Incomplete `ohlcv_daily` Rows

- **Tables:** `ohlcv_daily` (659,287 rows), new `ohlcv_daily_quarantine` (working copy only).
- **Records:** 209 rows.
  - OHLC all zero: 180 (source "nepse-direct").
  - O only: 15, OHL: 8, HL: 5, L only: 1 (source "sharehub").
- **Proposed change:** INSERT the 209 rows into `ohlcv_daily_quarantine` with symbol, trade_date, open, high, low, close, volume, source, missingFields, quarantined_at. Then DELETE from `ohlcv_daily` on the working copy only.
- **Price modification:** NONE.
- **Affected files:** working copy DB only.
- **Rollback:** Re-insert from quarantine, or restore from backup.
- **Approval needed:** Yes, per group.

## Group C — NEPSE Index October/November 2026 (6 Sunday Records + 16 Missing Dates)

- **Table:** `ohlcv_daily` where symbol = 'NEPSE INDEX', trade_date in 2026-10-01..2026-11-30 (33 rows present).
- **Records to verify:** 6 Sunday rows (2026-10-05, 10-12, 10-26, 11-02, 11-23, 11-30). Under the Mon-Fri era (from 6 Apr 2026) these are non-trading days → invalid.
- **Missing dates:** 16 Mon-Fri trading days with no row (2026-10-03, 10, 17, 20-24, 31; 2026-11-07, 10-12, 14, 21, 28). No data exists; will NOT be invented or interpolated.
- **Proposed change (verification only, no data write):** Document the 6 Sunday rows as invalid trading days (calendar-verified). Add them to a quarantine candidate list. For the 16 missing dates, record them as "data gap — source required" in the audit log; do not create placeholder rows.
- **Price modification:** NONE.
- **Affected files:** audit documentation only. No DB write until Group A/B-style quarantine is approved for this table.
- **Rollback:** N/A (read-only verification step).
- **Approval needed:** Yes, per group.

## Group D — NEPSE Index October/November 2025 (34 Close-Only Records)

- **Table:** `ohlcv_daily` where symbol = 'NEPSE INDEX', trade_date in 2025-10-01..2025-11-30 (34 rows).
- **Records:** 34 rows from source "github-index-history": open=high=low=close (flat), volume = null.
- **Proposed change (classification only, no price change):** Mark these 34 rows as "incomplete historical data — close-only, no volume" in the `data_quality` table (8,980 rows exist; no schema change) or in a sidecar classification file. Do not present them as genuine OHLC candles or real volume bars in the UI.
- **UI change (separate approval):** Display a "close-only / no volume" badge or exclude from candlestick rendering where range is zero. No fabricated OHLC or volume.
- **Price modification:** NONE.
- **Rollback:** Remove the classification entries from `data_quality` or delete the sidecar file.
- **Approval needed:** Yes, per group (data write) + separate approval for UI.

## Group E — HUD and DB Fallback (Code Change)

- **Goal:** Invalid or unverified historical records must never be shown as verified live or historical index data. Preserve the last verified value and its actual market date. Show stale/unavailable status when needed.
- **Affected files (proposed, not yet edited):**
  - `src/app/api/nepse-summary/route.ts` — `fetchIndex()` fallback chain (NEPSE direct → live-sync → DB index_daily). Add a guard so DB fallback only uses rows not quarantined and with valid OHLC; otherwise return "unavailable" with timestamp.
  - `src/lib/charting/udf.ts` / `src/lib/charting/store.ts` — ensure `realDailyRows` filter excludes quarantined rows (already filters invalid OHLC; verify quarantine awareness).
  - `src/lib/gateway/market-gateway.ts` — freshness fields already present; ensure `lastSuccessAt` and `lastIndex` carry the real market date.
- **Proposed change:** Minimal edits to prefer verified values, stamp with real market date, return "Pending/Unavailable" + timestamp when no verified data. No new features.
- **Rollback:** Revert the edited files via git.
- **Approval needed:** Yes, separate approval for code changes (per user condition 8).

## Group F — Empty/Unverified Application Sections

- **Sections affected:** Fundamentals, Broker Analysis, IPO, News, Alerts, Chat, Calendar, Paper Trading, and others marked Not Verified/Empty.
- **Tables involved (counts):** company_fundamentals (0), company_news (0), user_alerts (0), chat_messages (0), market_calendar (0), nepali_calendar_cache (0), broker_daily_summary (0), level_picks (0), algo_strategies (0).
- **Proposed change (plan only, no data write):** Prepare a separate repair plan per section listing: data source, cron job, ingest route, last run, failure reason, and the smallest fix to populate from the existing pipeline. No fabricated data. Sections with no available source are marked "Pending — source required" in the UI.
- **Affected files:** none yet. Plans to be written as separate documents.
- **Rollback:** N/A (documentation only at this stage).
- **Approval needed:** Yes, per section.

## Group G — Historical Data Provenance

- **Goal:** Every repaired value must have a traceable, authorized source and its original market date and timestamp.
- **Proposed change:** Quarantine tables include `original_source`, `source_verification_status`, `market_date`, and `quarantined_at` columns (working copy). The `data_quality` table (8,980 rows) is used to log classification events. No schema change to production tables without approval.
- **Affected files:** working copy DB schema (new quarantine tables only), audit documentation.
- **Rollback:** Drop the quarantine tables on the working copy.
- **Approval needed:** Yes, per group.

## Summary of Record Counts

| Group | Table | Records | Action |
|---|---|---|---|
| A1 | index_daily | 42 | Quarantine (weekend) |
| A2 | index_daily | 31 | Quarantine (flat, warnings) |
| A3 | index_daily | 100 | Quarantine (OHLC ordering, no clamp) |
| B | ohlcv_daily | 209 | Quarantine (incomplete) |
| C | ohlcv_daily (NEPSE INDEX) | 6 + 16 gap | Verify + document (no write) |
| D | ohlcv_daily (NEPSE INDEX) | 34 | Classify (no price change) |
| E | code (3 files) | — | Minimal fallback guard |
| F | 9 sections | — | Per-section plans |
| G | quarantine tables | — | Provenance columns |

**Total rows quarantined (if all approved):** 173 (index_daily) + 209 (ohlcv_daily) = 382. No rows deleted. No prices modified. No invented data.

## Conditions Honored

1. All existing backups and original records preserved. No overwrite or delete.
2. Oct/Nov 2026: 6 Sunday records verified against NEPSE calendar; 16 missing dates investigated, not invented.
3. Oct/Nov 2025: 34 close-only records preserved and classified as incomplete; not presented as genuine candles.
4. All 173 index_daily records investigated individually; quarantine for unverified, no auto-clamp.
5. HUD/DB fallback: safe correction prepared (Group E) to never show unverified data as verified; stale/unavailable status shown.
6. Empty sections: separate plans (Group F), no fabricated data.
7. Historical data: provenance required (Group G).
8. No destructive operations, schema changes, or unrelated changes without separate approval.

## Requested Decision

Please approve each group separately (A, B, C, D, E, F, G) or specify changes. I will not execute any group without your explicit per-group approval. Production databases remain read-only until then.