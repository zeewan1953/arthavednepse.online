# ACCEPTANCE GATE — AXION Multi-Timeframe Engine

Frozen 2026-12-19, before any code change. Do not edit after this point.

## Pass conditions (all must hold)

| # | Gate | Rule |
| --- | --- | --- |
| 1 | Sample | N >= 150 closed trades |
| 2 | History | 5 years if data allows; if not, report the real span and mark low-confidence |
| 3 | Costs | Brokerage + SEBON + DP + CGT + slippage included in every trade |
| 4 | Win rate | >= 60.0% |
| 5 | Profit factor | >= 1.30 |
| 6 | Max drawdown | <= 20.0% |
| 7 | Walk-forward | At least 3 of 4 windows with PF > 1.10 |

## Rules

- Every tested config is logged and counted. No silent trials.
- No parameter is tuned to hit a win-rate number.
- If the gate fails, the verdict is FAIL -> KEEP_BLOCKED. Report the numbers as they are.
- Paper/shadow only. `REAL_BROKER_EXECUTION = false`.
- `chart.db` and `historical_market.db` are read-only.
- NEPSE circuit is 15% (since 2026-04-20). No 10% limit is hard-coded.
- A stock locked at lower circuit cannot be sold. Model the exit at the next available open.
- Long only. No short selling. No intraday round-trip.

## Verdict rule

- All 7 gates pass -> PASS -> SHADOW_ONLY for 3 months of paper trading.
- Any gate fails -> FAIL -> KEEP_BLOCKED.
