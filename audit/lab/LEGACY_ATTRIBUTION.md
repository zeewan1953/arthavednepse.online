# Agent 10 Legacy Attribution

Source table: `backtest_trade`, run `BT-1797651300002` (202 rows, 504 symbols). Dates: 2025-01-20 to 2026-12-11. Read-only. No row was updated or deleted.

The snapshot holds 3 complete 202-trade runs. Two are identical. The latest run is used here; the 20-trade run is a 50-symbol partial batch and is excluded.

## Telemetry coverage

| Field | Missing rows | Missing % |
| --- | --- | --- |
| sector | 202 | 100 |
| regime | 202 | 100 |
| engine_source | 202 | 100 |
| mae | 202 | 100 |
| mfe | 202 | 100 |
| cgt | 202 | 100 |
| rr_planned | 202 | 100 |
| rr_realized | 202 | 100 |
| exit_date | 202 | 100 |

Note: `agent_trade_telemetry` does not exist in this snapshot, so coverage applies to the legacy table. Missing values stay MISSING_TELEMETRY; none are imputed.

## Metrics (legacy engine, pre-fix)

- Trades: 202. Wins: 41. Losses: 161.
- Win rate: 20.3%. Precision (TP/(TP+FP)): 20.3%. Recall and F1: not computable (no labelled no-trade set). TN/FN: null.
- Expectancy: NPR -539.82/trade. Profit factor: 0.21. Net P&L: NPR -109043.5.
- Max drawdown: 100% (equity wiped; stored max drawdown currency NPR 104733.49). Recovery factor is not meaningful after ruin.
- Fee drag: 18.57% of gross move. Slippage drag: 3.95%. CGT: MISSING_TELEMETRY (legacy rows predate CGT accounting).

Cost split (rupees):

| Item | NPR |
| --- | --- |
| Raw price P&L | -75153.15 |
| Fees and taxes | 27944.40 |
| Slippage | 5945.80 |
| CGT | MISSING_TELEMETRY |
| Net P&L | -109043.50 |
- MAE/MFE: MISSING_TELEMETRY for all legacy rows.

## Top 5 loss causes

| Cause | N | Net ₹ | Share % |
| --- | --- | --- | --- |
| SL_HIT @ MISSING_TELEMETRY | 108 | -115561.88 | 83.3 |
| TIME_STOP @ MISSING_TELEMETRY | 53 | -23173.3 | 16.7 |

Regime, engine and sector splits all resolve to MISSING_TELEMETRY. By exit reason:

| Exit | N | Win % | PF | Exp ₹ | Net ₹ |
| --- | --- | --- | --- | --- | --- |
| SL_HIT | 117 | 7.69 | 0.01 | -973.29 | -113874.47 |
| TIME_STOP | 81 | 34.57 | 0.73 | -76.57 | -6202.22 |
| TP_HIT | 4 | 100 | n/a | 2758.3 | 11033.19 |

Worst 5 symbols by net P&L:

| Symbol | N | Net ₹ | Flags |
| --- | --- | --- | --- |
| NMBD87/88 | 3 | -3103.46 | LOW_SAMPLE |
| NMB | 3 | -2858.93 | LOW_SAMPLE |
| GBILD86/87 | 2 | -2739.8 | LOW_SAMPLE |
| EBL | 3 | -2615.08 | LOW_SAMPLE |
| BOKD86 | 3 | -2593.77 | LOW_SAMPLE |

## Caveat

These rows come from the old engine: same-bar signal fill, approximate fees, no CGT, no minimum notional. Use them for loss-pattern forensics only. The corrected engine results are in `REPORT.md`.