# Backtest accuracy lab

Offline research harness. It reads the local audit snapshot only. It does not
place orders and does not change live engines.

## Run

```bash
LAB=1 npx vitest run tests/backtest/lab.run.test.ts          # full 397-symbol universe
LAB=1 LAB_SYMBOLS=60 npx vitest run tests/backtest/lab.run.test.ts  # quick smoke run
```

The harness needs `data/audit_local.db` (set `AUDIT_DB` to use another file).
It opens the file read-only.

## Files

- `src/lib/backtest/attribution.ts` - metrics, confusion matrix, segments, top loss causes.
- `src/lib/backtest/ablation.ts` - one-variable comparison and promotion gates.
- `src/lib/backtest/walkforward.ts` - IS/OOS windows, OVERFIT_RISK, seeded Monte Carlo.
- `src/lib/backtest/param_sweep.ts` - coarse neighbourhood stability check.
- `tests/backtest/research.test.ts` - fast unit tests for the four modules (run in `npm test`).
- `tests/backtest/lab.run.test.ts` - the harness (skipped unless `LAB=1`).

## Outputs

- `REPORT.md` - the full ablation report.
- `LEGACY_ATTRIBUTION.md` - Agent 10 attribution of the legacy `backtest_trade` run, with MISSING_TELEMETRY coverage.
- `summary.json` - all metrics as data.
- `raw_baseline_train.json`, `raw_venus_train.json`, `raw_baseline_test.json` - trades.
- `tests.log`, `build.log` - raw check output.

## Engine changes

`src/lib/backtest/engine.ts` now:

- fills at bar t+1 open (default `fillTiming: "next_open"`), never at the signal close;
- applies the NEPSE 10% circuit check before entry;
- charges exact SEBON + broker + DP fees, 0.1% slippage per side, and 7.5% CGT on positive gains;
- rejects positions below NPR 5,000 notional (fixed fees dominate smaller positions);
- records regime, ATR, 20-day turnover, MAE/MFE and R-multiple per trade;
- supports independent filters A-F and the drawdown throttle through `BacktestOptions`.

All new engine behaviour is opt-in or corrects a bias. No live engine, DB schema,
API contract or UI component was changed.
