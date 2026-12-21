# ARTHAVEDA NEPSE — Full Historical Backtest Audit (Consolidated)

Generated 2026-12-19. Strict offline. No live-market calls. No source DB mutation. REAL_BROKER_EXECUTION = false.

## 1. Data provenance
- chart.db: 643 symbols, 328,799 daily rows, 1997-2026. Equity filter applied; delisted kept (no survivorship bias).
- historical_market.db: 1,449 corporate-action rows, 242 symbols, 1046 with bonus. 1,381 applied in-memory; 46 skipped (missing ex-date); 8 unmapped.
- darisir.db: 225,389 one-minute bars from 2026-08-19. Higher timeframes (5m/15m/1H/4H) not stored.
- Stored calls (probability_forecasts 792, breakout0_signals 267) are single-session 2026-12-11 and unevaluated. Backtest uses engine-generated calls over audited OHLCV.

## 2. Engine rules
- Anti-lookahead: signal at bar t close fills at bar t+1 open (next_open default). Circuit filter skips >10% gap. SL-first inside a candle.
- Costs: broker commission (min NPR 50, 0.3%/<500k, 0.15%/>=500k), SEBON 0.015%, DP NPR 25 on sell, CGT 7.5% on positive gain, slippage 0.1% per side, min notional NPR 5,000.
- MAE/MFE/R-multiple tracked. Regime/ATR/turnover metadata per trade.
- 500-bar cap per symbol (~2 years effective history).

## 3. Cohort results (unadjusted vs adjusted)
| Cohort | N (unadj) | Win% | PF | Net Rs | DD% | N (adj) | Win% | PF | Net Rs | DD% |
| COMBINED | 58 | 41.38 | 1.00 | 99 | 17.09 | 61 | 39.34 | 1.04 | 1327 | 16.23 |
| MERCURY | 58 | 41.38 | 1.00 | 99 | 17.09 | 61 | 40.98 | 1.05 | 1450 | 16.13 |
| VENUS | 274 | 25.55 | 0.56 | -65963 | 70.93 | 260 | 28.08 | 0.59 | -59742 | 65.61 |

Venus: quarantined/shadow-only (structural drag: fee drag 19.33%, slippage 4.42%, avg hold 8.37 bars, no single-symbol concentration).

## 4. Confluence stack (MERCURY, Venus quarantined, adjusted)
| Variant | N | Win% | PF | Net Rs | DD% |
| Baseline | 61 | 40.98 | 1.05 | 1450 | 16.13 |
| + BE @ +1.0R static | 61 | 39.34 | 1.15 | 4493 | 15.15 |
| + Liquidity floor | 59 | 40.68 | 1.09 | 2684 | 16.28 |
| BE@1.0R + liquidity (stack) | 59 | 38.98 | 1.20 | 5941 | 15.20 |
| Trailing after +1.0R | 59 | 40.68 | 1.09 | 2684 | 16.28 |

## 5. Break-even plateau
14/14 cells (0.7R-1.5R, with/without fee buffer) have PF > 1.10 and DD < 16%. SPIKE_RISK: NO. Fee-buffered reaches PF 1.35 at 1.2R/1.5R.

## 6. Fee-buffered walk-forward (best: 1.2R)
| Variant | Pooled OOS PF | Max DD% | MC p95 DD% | W1 OOS PF | W2 OOS PF | W3 OOS PF | OVERFIT |
| 1.0R fee-buffered | 1.24 | 14.92 | 10.94 | 0.08 | 0.06 | 0.57 | YES |
| 1.2R fee-buffered | 1.35 | 14.91 | 10.26 | 0.08 | 0.06 | 1.02 | YES |
| 1.5R fee-buffered | 1.35 | 15.04 | 10.22 | 0.08 | 0.06 | 1.04 | YES |

Sector cap (cap 2/3) lowers PF and N. Leave-one-sector-out: dropping Commercial Banks kills edge (PF 0.82). Top 3 sectors (Banks, Hydro, Microfinance) = 67.8%.

## 7. W1/W2 diagnostic
W1 OOS: 4 trades (1 win). W2 OOS: 20 trades (1 win). Losses spread across sectors, not one crash. Monthly breadth mostly >60%. Banking has strong IS edge but fails OOS on tiny samples. Non-Banking has no edge in any window. Conclusion: small-sample variance + IS/OOS mismatch. No parameter change recommended.

## 8. Shadow profile
Profile `MERCURY_LIQ_BE12_FEEBUF_SHADOW` defined in src/lib/shadow/profiles.ts + telemetry.ts. REAL_BROKER_EXECUTION = false. Opt-in, shadow-only, no broker orders. Default lane untouched. Tests 3/3 pass.

## 9. Telemetry
audit/lab/telemetry.db: 951 idempotent rows (390 CACHED_NOT_LIVE + 561 ADJUSTED_DATA). Zero duplicate IDs, zero null required columns. App DB untouched.

## 10. Promotion gates
All candidates: KEEP_BLOCKED.
- COMBINED/MERCURY: PF <= 1.25 or DD >= 15%.
- Fee-buffered 1.2R: pooled OOS PF 1.35 but OVERFIT_RISK YES (W1/W2 OOS PF 0.08/0.06) and W1 sample N=4.
- VENUS: PF 0.59, expectancy negative, DD 65.61%.

70-80% accuracy is an unverified hypothesis. No candidate promotes to paper shadow.

## 11. Files created/touched
- src/lib/backtest/corporateActions.ts
- src/lib/backtest/engine.ts (sector cap, exit params)
- src/lib/backtest/exit.ts (exit policies, BE trigger, fee buffer, trail)
- src/lib/shadow/profiles.ts, telemetry.ts
- tests/backtest/bonus_adjusted_lab.run.test.ts
- tests/backtest/confluence_lab.run.test.ts
- tests/backtest/feebuf_walkforward.run.test.ts
- tests/backtest/w1w2_diagnostic.run.test.ts
- tests/shadow/profile.test.ts
- audit/lab reports: BONUS_ADJUSTED.md, CONFLUENCE_LAB.md, FEEBUF_WALKFORWARD.md, W1W2_DIAGNOSTIC.md, SHADOW_PROFILE.md, FULL_AUDIT.md, plus summary JSONs and telemetry.db

## 12. Verification
- research.test.ts 15/15 pass; gaps.test.ts 5/5 pass; shadow 3/3 pass; lab runs pass.
- npm run build exit 0.
- No source DB mutation. REAL_BROKER_EXECUTION false.
