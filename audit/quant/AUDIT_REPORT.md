# Full Engine + Accuracy Audit Report

## Executive Verdict
- Paper Trading: CONDITIONAL (scaffolding solid; agent integrations partial; no durable persistence).
- Optimization: CONDITIONAL (no real metrics yet; plan provided).

## Part A — Audit Matrix

### Legacy & Infra
| Component | Status | Evidence |
|---|---|---|
| Mercury engine | PASS | src/lib/mercury/scanner.ts (scanMercury) |
| Venus engine | PASS | src/lib/venus/smc.ts (analyzeVenus) |
| Paper Trading Engine | PASS | src/lib/paper-trading/matcher.ts (placeOrder) |
| Order Book | PASS | src/lib/orderBlocks.ts |
| 5-min scheduler | PASS | src/lib/scheduler.ts (setInterval 300000) |
| DB schema | PASS | src/lib/db.ts (Turso/libsql) |
| Auth | PASS | src/lib/auth-server.ts (getSessionUser) |
| SSE ticks | PASS | src/lib/useSseTicks.ts |
| Dashboard/Stock/Broker | PASS | src/app/dashboard/page.tsx etc. |
| Atharv data provider | PASS | src/lib/atharv/interface.ts (isDataFresh) |
| REAL_BROKER_EXECUTION | PARTIAL | No flag/kill switch in code; only paper orders exist |

### 11 Agents
| # | Status | Evidence | Gaps |
|---|---|---|---|
| CEO | PARTIAL | atharvCeo.ts | No SLA/health/checkpoints; in-memory |
| 01 Scanner | PARTIAL | agent01Scanner.ts | No real Mercury scan |
| 02 Live Monitor | PARTIAL | agent02LiveMonitor.ts | No real positions |
| 03 News/Macro | PARTIAL | agent03NewsMacro.ts | Pass-through |
| 04 Technical | PARTIAL | agent04Technical.ts | Now calls Mercury+Venus; MTF only 1D |
| 05 Probability | PARTIAL | agent05Probability.ts | No real backtest metrics |
| 06 Healing | PARTIAL | agent06Healing.ts | Limited anomaly checks |
| 07 Risk Veto | PASS | agent07Risk.ts | Caps hardcoded false in CEO |
| 08 Paper Exec | PARTIAL | agent08PaperExec.ts | Synthetic order_id; not adapter |
| 09 Journal | PARTIAL | agent09Journal.ts | In-memory only |
| 10 Performance | PARTIAL | agent10Performance.ts | Advisory only, no metrics |

## Adversarial Tests
1. Risk Veto rr=1 -> VETO. PASS (API verified).
2. Stale-data block -> block_new_entries; CEO returns REJECTED + monitors. PARTIAL.
3. Idempotency replay -> SKIP. PASS (in-memory).
4. Restart recovery -> FAIL (no persistence).
5. Legacy regression -> PASS (build passes, no legacy files changed).

## Findings by Severity
- HIGH: Agent 08 fabricates order_id; Agent 04 MTF incomplete; no durable idempotency/journal.
- MEDIUM: /api/agents/run no auth; caps hardcoded false; healing incomplete.
- LOW: envelope not emitted per agent in CEO run.

## Part B — Accuracy Improvement Plan

### Root-cause hypotheses (to validate with data)
1. Single-bar triggers without MTF alignment -> false breakouts.
2. Low liquidity NEPSE symbols -> slippage/whipsaw.
3. Macro shocks (NRB/policy) unfiltered.
4. Premature stop-outs from noise.
5. Low sample sizes -> overfit.

### Phased roadmap
- Phase 1 (diagnose): Segment Agent 09 journal by regime/liquidity/timeframe; compute precision/recall/expectancy/PF/MDD per segment. Gate: report written.
- Phase 2 (signal quality): MTF alignment + liquidity filter + macro gate + sample-size gate. Gate: backtest improvement on train split, no test leakage.
- Phase 3 (execution): ATR-aware SL, structure trailing, realistic slippage/fees. Gate: paper cohort >= 30 trades.
- Phase 4 (promotion): Walk-forward + out-of-sample + human sign-off. Gate: owner approval.

### Improvement table
| Hypothesis | Agents | Change | Metric | Gate | Rollback |
|---|---|---|---|---|---|
| MTF alignment reduces false breakouts | 01,04,05 | Require higher-TF trend + lower-TF trigger | Precision, FP rate | Train backtest + walk-forward | Revert config |
| Liquidity filter | 01 | min turnover/volume | Slippage, win rate | Paper cohort | Revert |
| Macro gate | 03 | Block trades on high-impact events | Drawdown | Backtest | Revert |
| ATR SL | 07 | ATR-based invalidation | Expectancy | Paper cohort | Revert |

## Patch List
1. Add REAL_BROKER_EXECUTION env flag + kill switch (default false).
2. Persist journal + idempotency to DB (append-only).
3. Wire agent08 to placeOrder matcher.
4. Add auth guard to /api/agents/run.
5. Emit envelopes per agent in CEO.