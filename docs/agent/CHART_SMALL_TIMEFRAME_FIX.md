# Small-Timeframe Chart Fix Report (1m, 3m, 5m, 15m, 30m, 1h)

Date: 2026-12-15. Scope: chart display only. No database schema change. No production writes. Existing design, theme and colors kept.

## 1. Candle root causes found and fixed

1. **3-minute button missing in the UI.** Server already supported 3, but the page had no 3m button. Added `3m` to the client timeframe list.
2. **Client trading-day rule was wrong.** The page used a simple Monday-to-Friday rule. Real rule: Sunday trades before 2026-04-06, Friday closed except verified 2022 Friday sessions, Saturday always closed. Copied the server calendar rule into the client. Old code dropped real Sunday bars and kept wrong Friday bars.
3. **Unknown volume shown as 0.** When the server said `no_volume`, the page set volume 0. Volume pane drew zero bars and looked like real zero trades. Now unknown volume is marked and shown as `-` (Vol -). Real volume is always > 0, so 0 never means real data. Old cached bars with 0 are normalized on read.
4. **Countback caps cut history.** Legacy caps (for example 5m: 1500 -> 680) hid older bars. Gateway now reads a wide window and slices the newest N bars.
5. **Flat intraday bars were dropped.** 72% of NABIL 1m bars are flat (open = high = low = close, no volume). The draw filter dropped them, so 1m plot looked almost empty. Intraday flat bars are now kept. Daily still drops them (they are fake fills there).
6. **Timeframe switch crashed or went blank.** Second switch threw `Value is null` in the chart library and killed the page. Causes: ordinal map built in `useLayoutEffect` returning null, tail fast-path reusing old series, empty `setData` calls, and series key set before new data arrived (rebuild never fired). Fixed all: layout effect returns undefined, fast-path now requires the first 5 signature parts to match and the series key to match, empty arrays are never fed, all main `setData` calls are guarded, and on switch the candle+volume series are removed and rebuilt fresh only after new data is ready, with a re-fit in the next frame.
7. **Sparse source minutes (not fixed, must not be faked).** Today NABIL has 96 of 240 minutes stored. Gaps stay gaps. No candle is invented.

Server bucketing was already correct and was not changed: `sessionBucketStart` anchors at 11:00 NPT, weekend/holiday/out-of-session minutes drop, aggregation is prefix-stable (tests prove it).

## 2. Desktop positioning root causes and fixes

- Chart page is `fixed inset-0`, so it leaves the padded app shell. Holder size came from `clientWidth/Height` at first render. Root section had no centering.
- Fix: added `mx-auto` to the chart root section. Measured result: chart fills the content width on 1440, 1024 and 768 screens, canvases present, no horizontal scroll.
- No negative margins, no overflow hiding, no shrink-to-fit hacks were used.

## 3. Mobile fixes

- Phone widths (< ~768px) use a dropdown for timeframe (button shows current frame). Test scripts must open the dropdown first; toolbar buttons are hidden there. This is existing design, kept.
- Chart uses full width (390 and 360 tested): no horizontal page scroll (`scrollWidth == innerWidth`), price and time scales visible, controls reachable, touch dropdown works.
- Landscape (844x390) switches to toolbar buttons and works. Tablet (768) works.
- The existing mobile pane stretch rules (`isPortraitPhoneWidth`) were kept.

## 4. Timeframes tested

Desktop (1440x900), NABIL, live page, switched in sequence 1m -> 3m -> 5m -> 15m -> 30m -> 1h -> 1D -> 1m -> 5m -> 1D. All draw candles. Counts: 1m 1500, 3m 1010, 5m 680, 15m 240, 30m 120, 1h 60, 1D 3192. No page errors.

Mobile 390 and 360 (dropdown): 1m, 5m, 15m, 1h, 1D all draw. Landscape 844: 1m, 5m, 15m, 1h, 1D all draw. Tablet 768: same set draws.

## 5. Symbols tested

- NABIL (main test, all frames, desktop + mobile).
- HDL: 1D 2129 bars, 5m 641, 1m 1500 — draws.
- NEPSE INDEX: all frames via API (480/160/96/32/16/8), 15m draws on page (32 bars).

API check (server): every frame 1/3/5/15/30/60 for NABIL and NEPSE INDEX returned HTTP 200 with `x-atharv: gateway`, sorted timestamps, 0 duplicates, 0 misaligned to NPT session buckets, 0 bad OHLC ranges.

## 6. Atharv integration status

- Chart history route is Atharv-first for resolutions 1, 3, 5, 15, 30, 60: it calls `POST /api/agent/data` (`requestData`, dataset `intraday`), filters to session minutes and valid OHLC, and returns header `x-atharv: gateway`.
- On gateway empty/error, index symbol, or no stored minutes, it falls through unchanged to the legacy path. Rollback = remove that block.
- Gateway reads stored verified data first. It collects only when permitted and necessary, with writes off. Freshness and verification fields are returned honestly. Unknown volume stays unknown.

## 7. Accuracy and missing-volume limits

- No free permitted per-minute volume source exists (paid/licensed or robots-disallowed). Intraday volume stays unknown (`no_volume`), shown as `-`. Summary volume is never used as minute volume.
- Source minutes are sparse (today 96/240 for NABIL). Missing minutes are not filled.
- Completed candles are stable after refresh unless the source corrects them; alignment checks passed (0 misaligned, 0 bad ranges).

## 8. Screenshots / evidence

Saved in the system temp folder during testing: `chart-i-1m.png` (desktop 1m candles with correct scales), `chart-mob-390-1m.png` (phone 390, 1m candles, scales readable), `chart-mob-land-5m.png` (landscape 844, 5m candles). Canvas pixel counts and bar counts were recorded for every frame and size above.

## 9. Tests and build

- `npx vitest run tests/agent tests/charting` — 269 passed, 5 skipped, exit 0.
- `npm run build` — exit 0.
- `npx tsc --noEmit` — 83 errors, all pre-existing; none in the changed chart files.

## 10. Remaining defects

- 1m test via the in-page symbol search box was not completed (direct URL and frame switches were tested instead).
- Some indicator/compare `setData` calls (around lines 3001, 3115, 3545, 3553, 3571) are still unguarded. They did not fail in testing.
- Gateway failure fallback was verified by code path, not by killing the gateway live.
- Slow-network and mid-session live refresh were not tested (market closed during tests).
- Landscape bottom status text is slightly cut at the left edge (existing layout, not changed).
- All changes are uncommitted. No commit, push or deploy was done.
