# Gate Attribution, SMC Factor Frequency & Holdout Sizing

Generated 2026-12-19T22:30:34.310Z. Window 2020-01-01 to 2026-12-11. Holdout 2025-07-01 to 2026-12-11. Read-only.

## 1. Gate attribution (base Mercury candidates)

Base candidates: 167.

### Individual gate drop
| Gate | Candidates | Pass | Drop | Drop % |
| --- | --- | --- | --- | --- |
| A | 167 | 167 | 0 | 0.00% |
| B | 167 | 147 | 20 | 11.98% |
| C | 167 | 163 | 4 | 2.40% |
| D | 167 | 151 | 16 | 9.58% |
| E | 167 | 166 | 1 | 0.60% |
| F | 167 | 167 | 0 | 0.00% |

### Cumulative survivor count (A -> F)
| Gate | Before | After | Dropped | Drop % |
| --- | --- | --- | --- | --- |
| A | 167 | 167 | 0 | 0.00% |
| B | 167 | 147 | 20 | 11.98% |
| C | 147 | 146 | 1 | 0.68% |
| D | 146 | 131 | 15 | 10.27% |
| E | 131 | 131 | 0 | 0.00% |
| F | 131 | 131 | 0 | 0.00% |

Full-gate survivors (A-E, F is stop rule): 131. Gate F does not reject; it sets the ATR stop.

## 2. SMC factor frequency

| Factor | Pass | Drop | Freq % | Drop % |
| --- | --- | --- | --- | --- |
| FVG within 1.5% | 27 | 140 | 16.17% | 83.83% |
| Fresh unmitigated FVG | 27 | 140 | 16.17% | 83.83% |
| ATR compression | 16 | 151 | 9.58% | 90.42% |
| Volume drop >15% | 11 | 156 | 6.59% | 93.41% |

### Score bands
| Score | Count |
| --- | --- |
| <60 | 165 |
| 60-74 | 2 |
| 75-81 | 0 |
| >=82 | 0 |

Score >=82 survivors: 0 (0.00%). Score <82 drop rate: 100.00%.
Entry band 0.5%-1.5%: 22 candidates. Overshoot >1.5%: 140 candidates (invalidated).

## 3. Ops replay delta (shadow signal + sync overlay)

| Overlay | Signals |
| --- | --- |
| Base (no overlay) | 167 |
| Broker net accumulation >0 (5d) | 0 |
| Fundamental EPS+PE present | 0 |
| Both overlays | 0 |

Delta vs full-history base: broker -167, fundamental -167, both -167. Broker date coverage: 12 dates (2026-11-25 to 2026-12-11). Fundamental symbols: 0.

Overlap window only (2026-11-25 to 2026-12-11): base 4, broker-positive 0, both 0.
Broker and fundamental overlays are sparse; a full-history delta is not meaningful. Read the overlap window.

## 4. Holdout ablation (A-F, one gate removed at a time)

| Variant | N | Win% | PF | Exp Rs | Net Rs | Max DD% | LOW_SAMPLE |
| --- | --- | --- | --- | --- | --- | --- | --- |
| base (A-F) | 30 | 16.67 | 0.23 | -545.52 | -16365.56 | 17.14% | no |
| drop trendAlign | 30 | 16.67 | 0.23 | -545.52 | -16365.56 | 17.14% | no |
| drop regimeFilter | 29 | 17.24 | 0.24 | -535.15 | -15519.21 | 16.30% | YES |
| drop liquidityGate | 30 | 16.67 | 0.23 | -545.52 | -16365.56 | 17.14% | no |
| drop volumeConfirm | 34 | 11.76 | 0.17 | -625.22 | -21257.6 | 21.03% | no |
| drop consensus | 30 | 16.67 | 0.23 | -545.52 | -16365.56 | 17.14% | no |
| drop trendAlign+liquidityGate | 30 | 16.67 | 0.23 | -545.52 | -16365.56 | 17.14% | no |
| drop regimeFilter+volumeConfirm | 34 | 11.76 | 0.17 | -621.17 | -21119.68 | 20.89% | no |

## 5. Tiered sizing proxy (holdout)

Full gate size 1.0 (N=30), medium (one gate short) size 0.5 (N=9), soft (two gates short) size 0.25 (N=2).
Tiered: N=41, Win%=12.2, PF=0.19, Exp=-494.29, Net=-20265.94, DD=21%.
Proxy note: sizing is applied to base-lane trades after the fact, not as live position sizing.

## 6. Dynamic score bands (holdout)
| Band | N | Win% | PF | Max DD% |
| --- | --- | --- | --- | --- |
| base | 30 | 16.67 | 0.23 | 17.14% |
| score >=75 | 0 | 0 | n/a | 0.00% |
| score >=82 | 0 | 0 | n/a | 0.00% |
Dropped at 75: 30. Dropped at 82: 30.

## 7. Verdict

KEEP_BLOCKED / SHADOW_ONLY. Attribution and sizing are research-only. No promotion. REAL_BROKER_EXECUTION = false.

## 8. Limitations

- Broker/fundamental overlays are sparse and local; coverage is reported, not filled.
- Tiered sizing is a retrospective proxy, not live sizing.
- 500-bar cap and daily bars only.
- No synthetic metrics; missing values are left as n/a.