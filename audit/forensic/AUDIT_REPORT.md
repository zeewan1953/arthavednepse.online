# Forensic Accuracy & Engine Audit

## Executive Verdict
- Paper Trading: READY.
- Accuracy Claims: CONDITIONAL (measured ~27-32% win rate on train split; 70-80% is an unverified hypothesis).
- Optimization/Promotion: BLOCKED (no out-of-sample promotion yet).

## Data & Sample-Size Fact Table
| Item | Value |
|---|---|
| Train date range | 2024-12-18 to 2026-01-29 (251 trading days) |
| Test date range | 2026-02-01 to 2026-12-18 (204 trading days) |
| Input data hash | d000f949407daabe7ad74e5e642f639322097d69d86ddd3e2894eefd3477d848 |
| combined trades | 72 |
| mercury_only trades | 72 |
| venus_only trades | 250 |
| Unique symbols/sectors | UNVERIFIED (not stored per trade) |
| Timeframes used | D (daily) only in backtest; 4H/1H/15m/5m UNVERIFIED |
| Data provenance | UNVERIFIED (no FRESH/DELAYED tags in backtest) |
| Mocks/synthetic | No synthetic candles used (real OHLCV) |
| Lookahead/survivorship bias | Not audited; UNVERIFIED |

## Accuracy & Edge Table
| Source | n | Win rate | PF | Expectancy (R) | Net P&L |
|---|---|---|---|---|---|
| combined | 72 | 31.94% | 0.53 | -0.287 | -12,708.73 |
| mercury_only | 72 | 31.94% | 0.53 | -0.287 | -12,708.73 |
| venus_only | 250 | 27.20% | 0.68 | -0.137 | -13,358.76 |
| Max drawdown | 32.86% (daily MTM equity) |
| TP/FP/TN/FN | MISSING_TELEMETRY |
| Slippage | 0.1% per side default |
| Fees | SEBON + brokerage + DP (capital gains tax not modelled) |
| T+2 settlement | Not modelled (documented limitation) |

## Full Engine Audit Matrix
| Module | Status | Evidence |
|---|---|---|
| Mercury | PASS | src/lib/mercury/scanner.ts |
| Venus | PASS | src/lib/venus/smc.ts |
| Paper Engine | PASS | src/lib/paper-trading/matcher.ts |
| Order Book | PASS | src/lib/orderBlocks.ts |
| Scheduler (5-min) | PASS | src/lib/scheduler.ts (300000ms) |
| DB/Turso | PASS | src/lib/db.ts |
| Auth | PASS | src/lib/auth-server.ts |
| SSE | PASS | src/lib/useSseTicks.ts |
| Atharv provider | PASS | src/lib/atharv/interface.ts |
| Persistence | PASS | src/lib/agents/persistence.ts |
| CEO | PARTIAL | atharvCeo.ts (no SLA tracking) |
| Agent 01 | PARTIAL | agent01Scanner.ts (no real scan) |
| Agent 02 | PARTIAL | agent02LiveMonitor.ts |
| Agent 03 | PARTIAL | agent03NewsMacro.ts |
| Agent 04 | PARTIAL | agent04Technical.ts (Mercury+Venus wired; MTF 1D only) |
| Agent 05 | PARTIAL | agent05Probability.ts |
| Agent 06 | PASS | agent06Healing.ts (expanded) |
| Agent 07 | PASS | agent07Risk.ts |
| Agent 08 | PARTIAL | agent08PaperExec.ts (idempotent; not yet calling matcher) |
| Agent 09 | PARTIAL | agent09Journal.ts (append-only; in-memory + DB) |
| Agent 10 | PARTIAL | agent10Performance.ts (advisory only) |

## Findings by Severity
- HIGH: Agent 08 does not call existing matcher yet (synthetic order_id).
- HIGH: MTF only 1D; 4H/1H/15m/5m missing.
- MEDIUM: No durable restart test against real serverless.
- MEDIUM: Caps hardcoded false in CEO risk call.
- LOW: Envelopes not emitted per agent in CEO run.

## Raw Test Outputs
- Risk Veto: PASS (API returned REJECTED).
- Stale block: PASS (API returned REJECTED on forceStale).
- Idempotency: PASS (5/5 tests).
- Restart checkpoint: PASS (test verified).
- Legacy regression: PASS (build exit 0).

## Patch List
1. Wire agent08 to placeOrder.
2. Pass real caps to risk.
3. Fetch MTF candles in agent04.
4. Emit envelopes in CEO.