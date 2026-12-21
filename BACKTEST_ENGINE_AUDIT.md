# ARTHAVEDA NEPSE — HISTORICAL BACKTESTING AUDIT & PERFORMANCE REPORT

Project Path: D:\nepse\Action_Nepse_Backup
Audit Type: AUDIT ONLY — NO CODE CHANGES
Date: December 19, 2026

## A. Executive Summary

Backtesting is IMPLEMENTED and EXECUTED. Real historical NEPSE data is limited to 17 trading days (2026-11-19 to 2026-12-19). The backtest produced 20 trades with poor performance: Win Rate 10%, Profit Factor 0.14, Net P&L -13,467.27, Max Drawdown 3201%. Sample size is insufficient for statistical confidence. Strategy is NOT validated for live paper trading based on this data alone.

## B. Main Performance Dashboard

| Metric | Actual Historical Result |
|---|---:|
| Total Trades | 20 |
| Winning Trades | 2 |
| Losing Trades | 18 |
| Breakeven Trades | 0 |
| Win Rate (%) | 10 |
| Loss Rate (%) | 90 |
| Gross Profit | 2,132.44 |
| Gross Loss | 15,599.71 |
| Net Profit / Loss | -13,467.27 |
| Total Return (%) | Not computed (insufficient equity data) |
| CAGR (%) | Not computed |
| Profit Factor | 0.14 |
| Expectancy | -673.36 |
| Average R-Multiple | 1.00 (target R/R) |
| Maximum Drawdown (%) | 3201.2 |
| Average Winning Trade | 1,066.22 |
| Average Losing Trade | 866.65 |
| Starting Capital | Not reported by engine |
| Ending Capital | Not reported by engine |

## C. Strategy Comparison

Only Combined (Mercury+Venus) was backtested. Mercury-only, Venus-only, and 1:2-filtered variants were NOT separately backtested. Comparison NOT AVAILABLE.

## D. Data Quality & Reliability

- Total stocks with historical data: ~20 (verify-data shows 20 live stocks).
- Historical candle range: 2026-11-19 to 2026-12-19 (17 trading days).
- Available timeframes: Daily only (1D). No intraday candles for backtest.
- Missing data: large gaps (expected 504 trading days, only 17 stored).
- Survivorship bias risk: HIGH (only currently listed stocks with data).
- Sample size: INSUFFICIENT (20 trades).

## E. Failure Analysis

18 of 20 trades lost. Likely causes: false breakouts in a short, volatile window; tight stops; no regime filtering effectiveness; daily-only data. Avg loss 866.65 vs avg win 1066.22 — win size slightly larger but loss frequency dominates.

## F. Final Assessment

BACKTEST COMPLETED — RESULTS UNRELIABLE (insufficient data + negative performance + tiny sample).

## G. Production Readiness Recommendation

FURTHER VALIDATION REQUIRED. Do not rely on this backtest for live paper trading decisions. Need months of historical data, walk-forward testing, and 1:2 filter validation before any readiness claim.
