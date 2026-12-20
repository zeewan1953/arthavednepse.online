# AXION Daily-Candle MTF Audit — 2026-12-20

## Scope and rules
- Strategy: same AXION MTF logic, run on DAILY candles only (daily regime + daily pullback entry).
- Period: 2012-01-02 to 2026-12-11 (2,775 trading days, 555 weeks, 459 usable equity symbols).
- Costs: fees + slippage included; 15% circuit; gap-through-stop and lower-circuit lock exit rules; long-only; T+2.
- Gate: frozen `audit/ACCEPTANCE_GATE.md` (not edited). N>=150, 5y data, WR>=60%, PF>=1.3, maxDD<=20%, 3/4 walk-forward windows PF>1.1.
- No live calls; `chart.db`/`historical_market.db` read-only; `REAL_BROKER_EXECUTION=false`.

## Config count
- 3 filter sets x 2 entry variants x 4 stop caps x 2 trail flags = 48 configs.
- Filter sets: strict100 (100DMA, CMF>=0, OBV20), loose50 (50DMA, CMF>=-0.05, OBV5), regime_off_diag (same as loose50, regime gate disabled — diagnostic only).
- Entry variants: RSI2<=10, or 3 down candles. Confirmation candle and next-day open fill, as in the 1h engine.

## Best config (by PF with N>=30)
- Config: loose50_rsi2_cap2.5_notrail
- N = 197
- WR = 49.75%
- PF = 0.40
- maxDD = 71.86%
- Net = -72,201.55
- Signals/week = 0.35
- Avg hold = 1.42 days
- Exit reasons: GAP_STOP 93, STOP 88, TIME 16.

## Walk-forward (4 windows, best config)
| W | From | To | N | WR% | PF |
|---|------|----|---|-----|----|
| 1 | 2012-01-02 | 2015-10-29 | 0 | 0 | 0 |
| 2 | 2015-11-02 | 2019-07-09 | 25 | 36.00 | 0.23 |
| 3 | 2019-07-10 | 2023-04-17 | 128 | 50.00 | 0.47 |
| 4 | 2023-04-18 | 2026-12-11 | 44 | 56.82 | 0.34 |
- Windows with PF>1.1: 0 of 4.

## Holdout
- In-sample best: regime_off_diag_rsi2_cap2.5_notrail (N=281, WR=50.53%, PF=0.41).
- OOS last 20% of dates: N=120, WR=53.33%, PF=0.34, DD=44.20%.

## Parameter-stability check
- For the best filter/entry/trail combination, stop cap 2.5/3.0/3.5/5.0 all give identical N=197, WR=49.75%, PF=0.40, DD=71.86%. The cap is not binding; stability is flat but flat at a losing level.
- Across filter sets: WR 41-52%, PF 0.19-0.40, DD 23-152%. Every config loses. No stable winner exists.
- Regime gate (NEPSE>50DMA AND breadth>=50%) was on in strict/loose sets; regime-off diagnostic only adds more losing trades. No improvement.

## Baseline Mercury on the identical period
- Mercury only, liquidity gate: N=96, WR=37.50%, PF=0.90, maxDD=26.52%, Net=-6,390.32.
- The daily MTF candidate has higher N (197 vs 96) but lower PF (0.40 vs 0.90) and far higher DD (71.86 vs 26.52). Mercury remains the better of the two, but neither meets the gate.

## Gate result
- N>=150: PASS (197)
- 5y data: PASS (14.9y)
- WR>=60: FAIL (49.75)
- PF>=1.3: FAIL (0.40)
- maxDD<=20: FAIL (71.86)
- 3/4 WF PF>1.1: FAIL (0/4)
- Verdict: FAIL -> KEEP_BLOCKED. No config promoted.

## 1-minute bar gap (2026-08-26 to 2026-11-18)
- `darisir.db.intraday_candles` spans 2026-08-19..25 and 2026-11-19..12-11 only (225,389 bars, 435 symbols). Zero 1m rows in the gap.
- Checked `broker_history.db`, `historical_market.db`, `chart.db`: no 1-minute data exists for the gap in any table. Daily OHLCV (chart.db.ohlcv_daily, historical_market.historical_ohlcv) does cover the gap.
- Conclusion: real 1-minute bars for 2026-08-26..2026-11-18 cannot be back-filled from any source already used by the project. Reconstructing 1m bars from daily OHLCV would fabricate data and is not allowed. Gap remains.

## End-of-day job
- Added `src/lib/charting/intraday-eod.ts` (`persistEodIntraday`) and route `GET /api/cron/intraday-eod` (force=1 to override guards).
- Job persists today's 1-minute bars to `intraday_candles` via the existing `accumulateTodayIntraday()` upsert path. Guards: trading day only, after 15:00 NPT, once per day. Idempotent.

## Notes
- Venus-bad was computed with a proxy (3-day low break + below SMA20) for full-history speed, not the full `analyzeVenus` used in the 14-day 1h run. This is disclosed; it does not change the verdict.
- No live-gate or broker changes were made.
