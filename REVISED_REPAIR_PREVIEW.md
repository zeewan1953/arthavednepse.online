# Revised Repair Preview — NEPSE Index Historical Data (Read-Only Until Approved)

Date: 2026-12-29 (NPT). Status: PREVIEW ONLY. No changes applied. Production databases remain read-only.

Supersedes the repair proposal in `APP_WIDE_AUDIT_FULL.md` §9 and `TOTAL_AUDIT_NAV_AND_INDEX.md` §9, which is hereby rejected as proposed.

## 0. User-Mandated Safeguards (all adopted)

1. Verify all 42 weekend records against the actual NEPSE trading calendar. Do not classify by weekday assumption alone.
2. Do not auto-delete the 31 flat OHLC records. Classify as warnings first; investigate; preserve original values.
3. Do not auto-clamp the 100 OHLC records. Compare each against its authorized source. Only source-verified corrections may be applied. If unverifiable, quarantine (do not modify prices).
4. Do not delete the 209 incomplete OHLCV records. Preserve and quarantine with symbol, date, missing fields, original values.
5. Apply repairs on a separate working copy first. Keep production databases read-only.
6. Apply and evaluate one repair category at a time. Report before/after counts, data-quality metrics, affected charts, regressions.
7. Preserve original records, create a complete change manifest, provide a rollback procedure.
8. No application code, production data, database schema, or chart logic changes without separate explicit approval.

## 1. Evidence Files (per-record)

- `REPAIR_EVIDENCE_INDEX_DAILY.csv` — all 182 index_daily rows (indexName, tradeDate, weekday, OHLCV, category, proposed clamped values for preview only, source-verification status, proposed action).
- `REPAIR_EVIDENCE_INCOMPLETE_OHLCV.csv` — all 209 ohlcv_daily rows (symbol, trade_date, OHLCV, source, missingFields, proposed action).
- Full DB backups already verified (see `TOTAL_AUDIT_NAV_AND_INDEX.md` §0).

## 2. Category A — Weekend Records (42 rows)

### 2.1 Affected records
- Dates: 2026-12-12 (Saturday), 2026-12-13 (Sunday), 2026-12-19 (Saturday).
- 14 indices × 3 dates = 42 rows.
- Full list: `REPAIR_EVIDENCE_INDEX_DAILY.csv` where category = "WEEKEND".

### 2.2 Calendar verification (source: external NEPSE calendar)
Sources consulted (2026-12-29):
- nepal-share.com: "NEPSE trades Monday to Friday. It moved to this week in April 2026... Before 6 April 2026: Sunday to Thursday. From 6 April 2026: Monday to Friday."
- sharehubnepal.com: confirms Monday-to-Friday from 23 Chaitra 2082 (≈6 April 2026).
- nepsetrading.com calendar (Dec 2026): lists Saturday and Sunday as non-trading; trading days Mon-Fri.
- Public holidays in window: 24 Dec 2026 (Udhauli/Yomari Punhi, Thursday), 25 Dec 2026 (Christmas, Friday). No index_daily rows exist for 24/25 Dec (gap 23→28 Dec), so no weekday-holiday row is stored.

### 2.3 Verdict
- 2026-12-12 (Sat), 2026-12-13 (Sun), 2026-12-19 (Sat) are all non-trading days under the Mon-Fri era. Confirmed against the NEPSE calendar, not weekday assumption alone.
- Proposed action: QUARANTINE all 42 rows into `index_daily_quarantine` with category "weekend-nontrading-day", original values preserved. No deletion.
- Risk: low. These rows are already filtered by charting code but still pollute storage and any unfiltered query.

## 3. Category B — Flat OHLC Records (31 rows)

### 3.1 Affected records
- Dates: 2026-12-11 (9 indices), 2026-12-15, 16, 17, 18 (1 each), 2026-12-22, 23, 28 (6 each).
- Pattern: open = 0, high = low = close (single value, no range). Volume may be 0 or a real number.
- Full list: `REPAIR_EVIDENCE_INDEX_DAILY.csv` where category = "FLAT".

### 3.2 Investigation status
- These are NOT auto-deleted. They are classified as warnings.
- Possible causes to investigate before any action: (a) partial ingest where only close was available; (b) index feed returned a single value; (c) placeholder written by an early sync.
- No free official source is available to verify the true OHLC for these dates.
- Proposed action: QUARANTINE into `index_daily_quarantine` with category "flat-placeholder", original values preserved, plus an investigation note. Charting code already filters these out, so no visual change expected. No price modification.

## 4. Category C — OHLC Ordering Records (100 rows)

### 4.1 Affected records
- 100 rows (non-weekend, non-flat) where high < open/close or low > open/close.
- Sub-breakdown: high < open (66), high < close (13), low > open (28), low > close (0). Rows can fail multiple conditions.
- Full list with original open/high/low/close and the proposed clamped values (preview only) in `REPAIR_EVIDENCE_INDEX_DAILY.csv` where category = "CLAMP".

### 4.2 Source-verification status
- `index_daily` has NO source column. The original ingest source for these rows is not recorded.
- No free official NEPSE source provides historical index OHLC for these dates (NEPSE Alpha is paid/disabled; NEPSE graph serves only today's session).
- Therefore source-verification is NOT possible with current data. Per user mandate #3, auto-clamping is rejected.

### 4.3 Proposed action (revised)
- Do NOT modify any price.
- QUARANTINE all 100 rows into `index_daily_quarantine` with category "ohlc-ordering-invalid", original values preserved, plus proposed clamped values stored as a non-authoritative suggestion (clearly labeled "unverified").
- If the user later provides a verified source (e.g., NEPSE Alpha export, broker statement), re-evaluate each row against it and apply only source-verified corrections via a separate approved change.
- Charting code already filters these rows (realDailyRows), so quarantining them changes stored data only, not the chart.

## 5. Category D — Incomplete OHLCV Records (209 rows in ohlcv_daily)

### 5.1 Affected records
- 209 rows in `ohlcv_daily` missing at least one of open/high/low/close (zero value).
- Pattern breakdown: OHLC all zero (180, source "nepse-direct"), O only (15), OHL (8), HL (5), L only (1).
- Source breakdown: nepse-direct 180, sharehub 29.
- Full list: `REPAIR_EVIDENCE_INCOMPLETE_OHLCV.csv` (symbol, trade_date, OHLCV, source, missingFields).

### 5.2 Proposed action
- Do NOT delete or fill prices.
- QUARANTINE all 209 rows into `ohlcv_daily_quarantine` with symbol, trade_date, missingFields, original values, source.
- Charting code already filters these (realDailyRows), so no visual change.

## 6. Working-Copy Procedure (production stays read-only)

1. Copy production DBs to a working directory (already have verified backups at `D:/nepse/backups/db_20261229/`).
2. Restore both backups to local SQLite files: `work_main.db`, `work_chart.db` (already done during backup verification — reuse).
3. Create quarantine tables in the working copy only:
   - `index_daily_quarantine` (same columns + category, reason, quarantined_at, original_source).
   - `ohlcv_daily_quarantine` (same columns + missingFields, category, quarantined_at).
4. Apply each category (A→B→C→D) to the working copy only.
5. Run verification queries and chart render tests against the working copy.
6. Present before/after evidence to the user.
7. Only after explicit approval, apply the same operations to production via a controlled migration script with transaction + rollback.

## 7. One-Category-at-a-Time Evaluation Plan

| Step | Category | Action on working copy | Report |
|---|---|---|---|
| 1 | A (weekend, 42) | Quarantine 42 rows | before/after count, affected dates, chart continuity check |
| 2 | B (flat, 31) | Quarantine 31 rows (warnings) | before/after count, warning list, chart check |
| 3 | C (clamp, 100) | Quarantine 100 rows (no price change) | before/after count, affected charts, regressions |
| 4 | D (incomplete, 209) | Quarantine 209 rows | before/after count, per-symbol impact |

After each step: verify chart renders, no duplicate candles, no gaps introduced, DB count deltas, data-quality metric (valid-row ratio). Stop and report before proceeding to the next category.

## 8. Change Manifest and Rollback

- Every operation is recorded in a manifest table `repair_manifest` (working copy) with: manifest_id, category, table, primary_key (indexName+tradeDate or symbol+trade_date), action, original_values_json, new_values_json (empty for quarantine), timestamp, operator.
- Quarantine is reversible: `INSERT INTO index_daily SELECT ... FROM index_daily_quarantine WHERE ...` restores originals exactly (no price change occurred, so restore is byte-identical).
- Rollback procedure: for any category, delete the quarantined rows from the live table's quarantine and re-insert originals (they were never removed from live until approved; in working copy, reverse the INSERT/DELETE within the same transaction).
- Production rollback: restore from the verified backup (`main.sql`/`chart.sql`) — full restore tested and verified with 0 mismatches.

## 9. What Is NOT Changed

- No application code, no chart logic, no schema changes, no production data, no deletion, no price modification, no fabricated values.
- `ohlcv_daily_quarantine` and `index_daily_quarantine` tables are new (created only on working copy; production schema unchanged until approved).
- NEPSE Alpha stays disabled.

## 10. Requested Decision

Please reply with one of:
- "Approve revised repair preview as proposed" (proceed with working-copy Category A first).
- "Approve with changes" (specify).
- "Reject" (keep audit-only).

No changes will be applied to production or working copy without your explicit approval. Every repaired value (if any) must be traceable to a verified source. No historical prices will be invented.