# Bonus-Adjusted Historical Backtest, Exit/MAE-MFE Lab & Venus Isolation

Generated 2026-12-19T20:22:19.373Z. Engine window 2020-01-01 to 2026-12-11. Capital NPR 100,000. Runtime 48.3s.

## 1. Corporate-action coverage

Actions total: 1449. Applied: 1381. Skipped missing ex-date: 46. Skipped zero action: 1.
Distinct action symbols: 242. Symbols in chart with actions: 229. Unmapped symbols: 8 (KSLY, NABILPNP, NADDF, NFCF, NIBLSF, NMBSBF, SLK, SSIS).

Dividend handling rule: each historical_market.db row is a 'dividend' with bonus % (stock dividend) and cash NPR/share (cash dividend). Backward adjustment for bars before book_closure_date: price = (price - cash) / (1 + bonus/100); volume *= (1 + bonus/100). Rows without book_closure_date are skipped and logged as MISSING_DATA (not imputed). Applied newest-to-oldest so multiple events compound. Source DBs not mutated.

## 2. Cohort comparison (unadjusted vs adjusted)

| Cohort | N (unadj) | Win% (unadj) | PF (unadj) | Net (unadj) | DD% (unadj) | N (adj) | Win% (adj) | PF (adj) | Net (adj) | DD% (adj) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| COMBINED | 58 | 41.38 | 1.00 | 98.86 | 17.09 | 61 | 39.34 | 1.04 | 1327.13 | 16.23
| MERCURY | 58 | 41.38 | 1.00 | 98.86 | 17.09 | 61 | 40.98 | 1.05 | 1450.42 | 16.13
| VENUS | 274 | 25.55 | 0.56 | -65962.9 | 70.93 | 260 | 28.08 | 0.59 | -59741.66 | 65.61

## 3. SL_HIT @ BULLISH_TREND before vs after adjustment

Unadjusted: SL_HIT @ BULLISH_TREND = 31. Adjusted: 29. Delta -2.
Losing stop-outs unadjusted: 24 (>=0.25R: 14, >=0.5R: 6, >=1R: 3; avg MFE 0.295R, MAE 1.054R).
Losing stop-outs adjusted: 22 (>=0.25R: 13, >=0.5R: 8, >=1R: 3; avg MFE 0.365R, MAE 1.056R).

## 4. Exit management ablation (adjusted baseline)

| Variant | N | Win % | PF | Exp Rs | Exp R | Max DD % | Net Rs | Delta Net Rs | Flag |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Adjusted Baseline (no exit change) | 61 | 39.34 | 1.04 | 21.76 | 0.0167 | 16.23 | 1327.13 | 0 | ok
| Break-even at +0.5R (no further trail) | 65 | 30.77 | 1.12 | 51.65 | 0.0708 | 15.55 | 3357.02 | 2029.89 | ok
| Break-even at +1.0R (no further trail) | 61 | 37.7 | 1.14 | 71.2 | 0.0672 | 15.27 | 4343.39 | 3016.26 | ok
| Partial TP 50% at +1R + runner trail | 61 | 42.62 | 0.93 | -31.81 | -0.0493 | 14.39 | -1940.63 | -3267.76 | ok
| Time stop 10 bars | 62 | 32.26 | 1.00 | 1.83 | 0.0093 | 14.79 | 113.36 | -1213.77 | ok

Widening ATR/structure SL buffers was NOT tested (prior run degraded PF to 0.41 / DD 29.55%).

## 5. Venus isolation

Venus quarantined (Mercury-only shadow): N 61, Win 40.98%, PF 1.05, DD 16.13%.
Combined consensus (Mercury+Venus agree): N 61, Win 39.34%, PF 1.04, DD 16.23%.

Venus audit (adjusted):
- Trades 260, unique symbols 125, top symbol MEGA (7) (2.69% of trades).
- Avg holding duration 8.37 bars. Fee drag 19.33%, slippage drag 4.42%.
- Regime cells:

| Regime | N | Win % | PF | Net Rs |
| --- | --- | --- | --- | --- |
| BULLISH_TREND | 142 | 28.17 | 0.54 | -38434.56
| BREAKOUT_TRANSITION | 118 | 27.97 | 0.66 | -21307.1

## 6. Walk-forward and Monte Carlo (adjusted combined)

OVERFIT_RISK: YES.

| Window | IS N | IS PF | OOS N | OOS PF | Overfit |
| --- | --- | --- | --- | --- | --- |
| W1 | 12 | 29.46 | 4 | 0.07 | YES
| W2 | 16 | 6.43 | 20 | 0.06 | YES
| W3 | 23 | 0.07 | 16 | 0.38 | no

Monte Carlo: 1000 shuffles, p50 max DD 8.5%, p95 max DD 13.16%, worst 17.08%, ruin 0%.

## 7. Promotion gates (adjusted combined)

| Cohort | Verdict | Failed gates |
| --- | --- | --- |
| COMBINED (adjusted) | KEEP_BLOCKED | PF <= 1.25; DD >= 15%
| MERCURY (adjusted) | KEEP_BLOCKED | PF <= 1.25; DD >= 15%
| VENUS (adjusted) | KEEP_BLOCKED | PF <= 1.25; expectancy <= 0; DD >= 15%

## 8. Telemetry

Append-only rows written this run: 0 (ADJUSTED_DATA). Total rows now: 772 (adjusted rows: 382). Location: audit/lab/telemetry.db.

## 9. Limitations

- Engine reads at most 500 daily bars per symbol, so effective history is ~2 years even though the window starts 2020.
- Higher timeframes 4H/1H/15m/5m not stored; only D and 1m.
- Cash dividend adjustment uses NPR/share as declared (percentage of face value 100); no exchange calendar, so ex-dates use book_closure_date where present.
- Partial TP is approximated as a 50/50 blended exit price; fees charged once on full quantity.
- Stored historical calls (probability_forecasts, breakout0_signals) are unevaluable (single session, zero evaluated).