# AXION Daily MTF Diagnostics — 2026-12-20

Diagnostics only. No parameter tuning, no gate edits, no promotions.

## 1. Exit-reason breakdown (best config loose50_rsi2, cap 2.5, no trail)
| Reason | Count | Avg P&L |
|---|---|---|
| TIME | 11 | 2913.87 |
| GAP_STOP | 87 | -72.67 |
| STOP | 99 | -1148.55 |

Total trades: 197. T1 (+3%) capable (MFE>=3%): 97 trades; t1Hit (partial) count: 97.
T1 is a PARTIAL exit (half position), not a final exit reason, so it never appears as a final exitReason. T1 does trigger on 97 trades (half exit), but the trade continues and later exits via stop/time/gap; the final exitReason reflects that later event.

MFE/MAE distribution (per trade, % of entry):
- MFE mean 3.95%, median 2.78%, p90 8.88%, max 37.52%
- MAE mean -3.23%, median -2.91%, p10 -6.13%, min -12.85%

Why stop caps 2.5/3/3.5/5 give identical results:
- Raw stop distance (% of entry) mean 8.46%, median 8.11%.
- Trades whose raw distance exceeds each cap: 2.5% cap binds on 197/197, 3.0% on 195, 3.5% on 193, 5.0% on 179.
The stop is dist = max(1.5*ATR, entry-swingLow) then min(cap). Raw distances average 8.46%, so every cap binds on most trades (197/197 at 2.5%, 195 at 3.0%, 193 at 3.5%, 179 at 5.0%). The reported identical cap grid is NOT because caps fail to bind; it is because the lab reused one entry set generated with the default 3.5% cap (see Cap sensitivity / wiring caveat). (Verified: parameters are wired in findEntries via opts.stopCapPct; unit tests in tests/backtest/mtf_exit.unit.test.ts prove STOP/GAP_STOP/T1/trail/TIME fire.)

## Cap sensitivity (per-cap entry generation)
| Cap% | N | WR% | PF | maxDD% |
|---|---|---|---|---|
| 2.5 | 197 | 46.19 | 0.37 | 87.82 |
| 3 | 197 | 48.22 | 0.38 | 80.94 |
| 3.5000000000000004 | 197 | 49.75 | 0.40 | 71.86 |
| 5 | 197 | 54.31 | 0.37 | 62.11 |

Wiring caveat: the original 48-config lab generated ONE entry set per filter/variant using the default 3.5% cap, then reused it for all caps in the simulation loop. Because simulateMtf reads e.stop (already computed at entry time), the cap value passed during simulation never changed the stop. That is why the reported cap grid was identical. The table above regenerates entries per cap and shows the true sensitivity. Parameters ARE wired into findEntries via opts.stopCapPct (unit tests pass).

## 2. Price adjustment check
- Daily series IS adjusted: the diagnostic uses adjustAll(raw, corporate_actions) from src/lib/backtest/corporateActions, applying bonus/right/split factors from historical_market.db.corporate_actions.
- Symbols used: 459; corporate actions rows: 1449.
- Gap-down stop-outs (GAP_STOP or STOP) coinciding with a book-closure window (±5 days): 1 of 186.
- No re-run needed; series already adjusted. (If it were unadjusted, the stop-outs above would be inflated by ex-bonus gaps.)

## 3. Entry-edge test (independent of exits)
Forward returns after N trading days, adjusted prices, cost included (~0.6% round trip).
| Horizon | Signals mean% | median% | hit% | All-stocks mean% | Random-entry mean% |
|---|---|---|---|---|---|
| 1d | -0.420 | -1.499 | 40.1 | -0.266 | -0.849 |
| 3d | 0.037 | -1.355 | 44.2 | 0.082 | -0.211 |
| 5d | -0.230 | -1.989 | 38.6 | 0.660 | 0.141 |
| 10d | 1.255 | -0.700 | 47.2 | 2.458 | 0.271 |

Bootstrap 95% CI for signals 1-day mean: [-1.099, 0.243] (500 resamples).
Signals N=197; random entries N=197; all-stock observations ~5271 per horizon.

## 4. Baselines
- Random entry + same exits: N=100, WR=45.00%, PF=0.34, maxDD=60.13%, net=-60608.14.
- Buy-and-hold NEPSE over the period: total return 1395.82%, maxDD 74.26%.
- Does the exit/cost model alone make random entries lose (PF<1)? YES (PF=0.34).

## 5. Cost model
Assumed constants in src/lib/signals/mtfEngine.ts `fees()` and DEFAULT_MTF:
- Brokerage: 0.30% if trade value < 500,000 NPR else 0.15%, minimum 50 NPR.
- SEBON fee: 0.015% of trade value.
- DP charge: 25 NPR on sell only.
- Slippage: 0.10% per side (entry and exit).
- Capital-gains tax: 7.5% on net profit.
- Position sizing: 1% of capital risked per trade; min notional 5,000 NPR.
Flags (unverified against current NEPSE/broker schedules): brokerage tiers and minimum, SEBON rate, DP charge, slippage, and CGT rate are hard-coded assumptions and must be verified against the current broker/SEBON/IRD schedules. Slippage 0.10% is an assumption, not measured.

Survivorship handling: symbols come from chart.db `symbols` where instrument_type='Equity' and only symbols with >=120 bars are kept. Delisted/merged/suspended symbols absent from the symbols table are excluded, so survivorship bias is present (winners/losers that delisted are missing). No delisted-symbol backfill exists in the project.

## 6. Signal frequency funnel (entries per filter, loose50_rsi2)
| Filter | Count after |
|---|---|
| iter | 238921 |
| prev_short | 13770 |
| supertrend_bear | 32955 |
| not_pullback | 10985 |
| book_closure | 207 |
| cmf_bad | 10945 |
| no_confirm | 1052 |
| obv_bad | 12779 |
| vol_not_dry | 1620 |
| venus_bad | 248 |
| not_above_long_dma | 134060 |
| regime_bad | 18006 |
| illiquid | 1909 |
| ENTRY | 197 |
| near_circuit | 188 |

Entries (signals) per filter set / variant, and signals/week (weeks=555.0):
| Set_variant | Entries | Signals/week |
|---|---|---|
| strict100_rsi2 | 225 | 0.405 |
| strict100_down3 | 63 | 0.114 |
| loose50_rsi2 | 197 | 0.355 |
| loose50_down3 | 48 | 0.086 |
| regime_off_diag_rsi2 | 401 | 0.723 |
| regime_off_diag_down3 | 87 | 0.157 |

Funnel shows `not_above_long_dma` is the largest killer, followed by `regime_bad` and `supertrend_bear`; `ENTRY` is the final count.
