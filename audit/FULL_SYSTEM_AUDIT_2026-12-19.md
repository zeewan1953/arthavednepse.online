# ARTHAVEDA NEPSE — Full System Audit (AXION MTF Upgrade)

Date: 2026-12-19. Paper/shadow only. `REAL_BROKER_EXECUTION = false`.
`chart.db` and `historical_market.db` are read-only. No live-market calls.

Frozen gate: `audit/ACCEPTANCE_GATE.md`.
Data check: `audit/DATA_CHECK_MTF.md`.
Raw results: `audit/lab/mtf_summary.json`, `audit/lab/MTF_RESULTS.md`.

---

## 1. Verdict

**FAIL -> KEEP_BLOCKED.**

| Gate | Required | Result | Pass |
| --- | --- | --- | --- |
| Sample | N >= 150 | 6 (diagnostic), 0 (design) | NO |
| History | 5 years if data allows | 1h: 14 days; daily: up to 29y | NO for 1h |
| Costs | fee + slippage | Included in every trade | YES |
| Win rate | >= 60.0% | 33.33% | NO |
| Profit factor | >= 1.30 | 0.38 | NO |
| Max drawdown | <= 20.0% | 2.24% | YES |
| Walk-forward | 3 of 4 windows PF > 1.10 | 0 of 4 | NO |

The design filter set (regime ON) produced **0 entries** in the whole 14-day 1h sample. The 6 trades above come from a diagnostic run with the regime gate removed. That run is not the specified design and cannot pass.

---

## 2. What changed

| File | Change |
| --- | --- |
| `src/lib/signals/mtfEngine.ts` | New pure MTF engine: 1h resample, daily context, Supertrend(10,1.4), OBV/CMF, pullback entry, capped stop, +3% half exit, ATR trail, 7-day time stop, gap/lock handling, NEPSE costs |
| `tests/backtest/mtf_engine.run.test.ts` | New lab: data load, regime/breadth, Venus and book-closure vetoes, 48 configs, 4-window walk-forward, holdout, neighbour check, baseline |
| `src/lib/backtest/engine.ts` | Removed hard-coded 10% circuit. Now `CIRCUIT_LIMIT_PCT = 0.15` (NEPSE 15%, effective 2026-04-20) |
| `audit/ACCEPTANCE_GATE.md` | Gate frozen before code |
| `audit/DATA_CHECK_MTF.md` | 1h data inventory and quality |
| `audit/lab/mtf_summary.json` | All 48 configs and diagnostics |

No live entry gate was loosened. No source DB row was written.

---

## 3. Engine design tested

### Daily gate (previous completed daily bar; no same-day close)
- NEPSE index close > 50DMA.
- Breadth: at least 50% of equities above their 50DMA.
- Stock close > long DMA (100DMA strict; 50DMA loose).
- Supertrend(10, 1.4) bullish.
- OBV not falling (20-bar or 5-bar slope) and CMF(20) not negative.
- Liquidity: 20-day average turnover >= NPR 1,000,000.
- Not within 13% of a circuit limit.
- Not in a book-closure window (-5 to +5 days).
- No bearish Venus BOS/CHoCH/MSS on the daily series.

### 1h entry
- Pullback: RSI(2) <= 10, or 3 or more down candles.
- Volume drying: bar volume <= 0.8 x 20-bar average.
- Confirmation: next 1h candle closes above the pullback high and above its open.
- Fill: open of the following 1h candle. Slippage 0.1%.

### Exit
- Stop distance = max(1.5 x ATR(1h), entry - swing low), capped at 2.5% / 3.0% / 3.5% / 5.0%.
- Target 1 = +3%. Sell half. Stop moves to entry +0.5% (fee buffer).
- Then ATR trail (1.5 x ATR) when enabled.
- Time stop: 7 trading days.
- Gap through stop: fill at next open, not at the stop price.
- Lower-circuit lock (no range, price down more than 14%): cannot sell, wait for the next available bar.
- Costs: brokerage (min NPR 50; 0.3% / 0.15%), SEBON 0.015%, DP NPR 25, CGT 7.5%, slippage 0.1% per side.

---

## 4. Configs tested

48 configs, all logged:
- 3 filter sets: strict100 (100DMA, CMF >= 0, OBV20), loose50 (50DMA, CMF >= -0.05, OBV5), regime_off (diagnostic only).
- 2 entry variants: RSI(2) <= 10, or 3 down candles.
- 4 stop caps: 2.5%, 3.0%, 3.5%, 5.0%.
- 2 trail modes: ATR trail on / off.

Entry counts:
| Filter set | RSI2 entries | Down3 entries |
| --- | --- | --- |
| strict100 | 0 | 0 |
| loose50 | 0 | 0 |
| regime_off (diagnostic) | 6 | 1 |

Signals per week: strict 0.00, loose 0.00, diagnostic 2.14, baseline Mercury 7.14.
The frequency goal (>= 1/week) is met only by the diagnostic run.

---

## 5. Baseline vs new

Same period: 2026-08-19 to 2026-12-11. Same costs. Baseline = Mercury daily engine with liquidity filter.

| Engine | N | WR% | PF | Max DD% | Avg win | Avg loss | Net NPR | Signals/week |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Mercury baseline | 20 | 35.00 | 0.46 | 8.74 | n/a | n/a | -5,920 | 7.14 |
| AXION MTF (diagnostic, regime off) | 6 | 33.33 | 0.38 | 2.24 | 787 | 1,039 | -2,580 | 2.14 |
| AXION MTF (design, regime on) | 0 | n/a | n/a | n/a | n/a | n/a | 0 | 0.00 |

The new engine is worse than the baseline on sample size and profit factor. Both lose money. The baseline has more trades because it scans daily bars without the 1h confirmation and without the daily regime/breadth gate.

---

## 6. Walk-forward (4 windows, best diagnostic config)

| Window | Dates | N | WR% | PF |
| --- | --- | --- | --- | --- |
| 1 | 2026-08-19..08-21 | 0 | n/a | n/a |
| 2 | 2026-08-24..11-20 | 0 | n/a | n/a |
| 3 | 2026-11-24..12-09 | 4 | 25.00 | 0.52 |
| 4 | 2026-12-10..12-11 | 2 | 50.00 | 0.07 |

Windows passing PF > 1.10: 0 of 4. The gate needs 3 of 4.

Holdout: first 11 dates used to choose; last 3 dates OOS gave N=2, WR 50%, PF 0.07.

Neighbour stability: stop caps 2.5%, 3.0%, 3.5%, 5.0% and trail on/off gave identical results (6 trades, PF 0.38). No T1 hit, so the trail never activated and the ATR stop was tighter than every cap. This is stable but flat, not a robustness win.

---

## 7. Circuit and gap impact

- Stock circuit: 15% since 2026-04-20. The old 10% constant was removed from `engine.ts`.
- Index breaker: 5% / 8% is documented, not simulated (no index-halt path in the backtest).
- Gap-through-stop exits: 0 of 6.
- Lower-circuit lock exits: 0 of 6 (no locked stock in the sample).
- T+2: entries and exits are modelled on bar opens. Settlement does not block a later sell in this long-only test.
- The sample has no circuit event, so the circuit path is implemented but not exercised by data.

---

## 8. Rejected ideas

| Idea | Why rejected |
| --- | --- |
| Strict 100DMA + CMF >= 0 + OBV20 | 0 entries in 14 days |
| Loose 50DMA + CMF >= -0.05 + OBV5 | 0 entries; regime still off every day |
| Drop the regime gate (diagnostic) | 6 entries, WR 33.33%, PF 0.38; not the design |
| 3-down-candle entry | 1 trade, 0% WR |
| Wider stop caps 3.5% / 5.0% | Same 6 trades; ATR stop was always tighter |
| ATR trail on | No T1 hit, so the trail never ran |
| Lower WR filter set | No set reached WR 60% or PF 1.30 |
| 5-year 1h test | 1h data is 14 days; not possible |
| Intraday round-trip | Not allowed on NEPSE; holds are multi-day |

No config was tuned to hit 60% or 70%.

---

## 9. Data limits (why this is LOW_CONFIDENCE)

- 1h history: 14 trading days in two clusters (Aug 19–25 and Nov 19–Dec 11). Missing 2026-08-26 to 2026-11-18.
- 279 symbols usable with both 1h and daily data.
- 0 bad ticks and 0 duplicate bars, so the small sample is clean, but it is still small.
- Rights issues are not in the corporate-action table.
- 1h prices are not corporate-action adjusted.
- N>=150 is impossible in 14 days at 6-7 trades.

---

## 10. Decision

- The AXION MTF engine does not pass the frozen gate.
- Keep it as research code only. Do not wire it to entries, alerts or paper trading.
- `REAL_BROKER_EXECUTION` stays `false`.
- Keep the 15% circuit constant; do not restore 10%.
- Next real step: obtain continuous 1h history of at least 2 years, then rerun the same frozen gate without changing it.
