# OHLCV and volume rules

## Aggregation

- Buckets start at the 11:00 NPT session open, not at a UTC hour.
- Open = first valid open in the bucket.
- High = maximum high. Low = minimum low. Close = last valid close.
- Volume = sum of **distinct** underlying trades or 1-minute candles.
- A bucket exists only when a real session minute falls in it. No padding.
- A partial live candle is served as-is; it is never mixed with a completed candle of the same timestamp.

## Volume rules

- Never add the same trade or candle twice. When two sources describe the same minute, the larger known volume wins (`mergeSessionBars`).
- A missing volume is `null`. It is never turned into `0`.
- The chart payload reports `v` only when every bar has a known positive volume; otherwise it sends `no_volume: true`.
- Cumulative market volume is never used as a per-candle volume.

## Trading week

- Before 2026-04-06: Sunday–Thursday (Friday only for the verified 2022 sessions).
- From 2026-04-06: Monday–Friday.
- Holidays come from `src/lib/market-hours.ts`.
- One gate for the whole app: `isNepseSessionMinute` in `charting/intraday-calendar.ts`. `db.ts` now delegates to it.

## Volume defects found and fixed

1. `intradayPayload` sent a `v` array with `0` for unknown volume. Fixed: `no_volume` unless every bar has a real volume.
2. The UDF de-duplication added the volume of two sources for the same timestamp. Fixed: `mergeSessionBars` keeps the larger known value.
3. `db.ts` `isRealSessionMinute` hardcoded Monday–Friday and silently dropped Sunday sessions before April 2026. Fixed: era-aware rule.

## Remaining cause of slow volume fill

The chart request builds today's bars from the NEPSE tick graph, which has prices but no volume. Volume arrives only from the 30-second live-sync pass. So the first loads of a symbol show no volume until that pass has run. A full fix needs an allowed source of per-trade volume; ShareHub's API is robots-restricted, so it cannot be used for this.
