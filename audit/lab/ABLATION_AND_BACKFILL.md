# Ablation Audit & Ops Backfill

Generated 2026-12-19T22:30:34.311Z. Read-only on source DBs. Ops DB isolated. REAL_BROKER_EXECUTION = false.

## 1. Ops backfill coverage

Ops DB: D:\nepse\Action_Nepse_Backup\audit\ops\arthaveda_ops.db
Broker rows: 138538 inserted, range 2026-11-25 to 2026-12-11 (12 dates).
Floorsheet rows: 496775 inserted.
Replay 2: broker inserted 0, updated 0; floorsheet inserted 0, updated 0.
Fundamentals: 0 rows, status MISSING.
Missing dates estimate: 1. Feed status: {"stale":0,"apiDrop":0,"missing":1}.
Source DB hashes unchanged: YES.

## 2. Parsed gate-removal ablation table

| Variant | N | Win% | PF | Net Rs | Max DD% |
| --- | --- | --- | --- | --- | --- |
| base (A-F) | 30 | 16.67 | 0.23 | -16365.56 | 17.14% |
| drop trendAlign | 30 | 16.67 | 0.23 | -16365.56 | 17.14% |
| drop regimeFilter | 29 | 17.24 | 0.24 | -15519.21 | 16.30% |
| drop liquidityGate | 30 | 16.67 | 0.23 | -16365.56 | 17.14% |
| drop volumeConfirm | 34 | 11.76 | 0.17 | -21257.6 | 21.03% |
| drop consensus | 30 | 16.67 | 0.23 | -16365.56 | 17.14% |
| drop trendAlign+liquidityGate | 30 | 16.67 | 0.23 | -16365.56 | 17.14% |
| drop regimeFilter+volumeConfirm | 34 | 11.76 | 0.17 | -21119.68 | 20.89% |

## 3. Bottleneck isolation (base N=167 candidates)

| Bottleneck | Survivors | Overlap | Kept N | Kept WR/PF/DD | Dropped N | Dropped WR/PF/DD |
| --- | --- | --- | --- | --- | --- | --- |
| score >= 82 gate | 0 | 0 | 0 | 0% / n/a / 0% | 30 | 16.67% / 0.23 / 17.14% |
| overshoot > 1.5% | 140 | 140 | 5 | 40% / 1.41 / 1.33% | 25 | 12% / 0.12 / 17.89% |
| FVG proximity <= 1.5% | 27 | 27 | 0 | 0% / n/a / 0% | 30 | 16.67% / 0.23 / 17.14% |
| ATR compression | 16 | 16 | 0 | 0% / n/a / 0% | 30 | 16.67% / 0.23 / 17.14% |
| volume drop <= 0.85x | 11 | 11 | 1 | 100% / n/a / 0% | 29 | 13.79% / 0.21 / 17.67% |

## 4. Tiered sizing degradation diagnosis

| Weight | N | Win% | PF | Max DD% | Overshoot % | Avg MFE | Avg MAE | Avg Hold |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 30 | 16.67 | 0.23 | 17.14% | 16.67% | 0.85 | 0.873 | 4.1 |
| 0.5 | 9 | 0 | 0.00 | 6.02% | 11.11% | 0.858 | 1.003 | 5.78 |
| 0.25 | 2 | 0 | 0.00 | 0.40% | 0.00% | -0.89 | 1.876 | 1.5 |

Measured: base overshoot 16.67%, medium 11.11%, soft 0%.
Medium tier: WR 0%, PF 0, avg MAE 1.003R. Soft tier: WR 0%, PF 0, avg MAE 1.876R.
Diagnosis: the 0.5 and 0.25 tiers hold only trades that the full gate rejected. Those trades are pure losers here (0% WR). The full gate rejected them correctly. The degradation is adverse selection on weak setups, not a sizing bug and not specifically overshoot: overshoot rate is not higher in the lower tiers.

## 5. Verdict

KEEP_BLOCKED / SHADOW_ONLY. Backfill is real local data only; fundamentals are MISSING. No promotion. REAL_BROKER_EXECUTION = false.

## 6. Limits

- Broker/floorsheet history exists only for 12 dates. Dates beyond are MISSING, not invented.
- Fundamentals are empty in the source; reported MISSING.
- Sizing and isolation metrics use holdout trades mapped to candidates.