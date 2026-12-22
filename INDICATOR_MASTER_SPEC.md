# ACTION NEPSE — ULTIMATE MASTER PROMPT
## TOP 50 DAILY-CANDLE INDICATORS
### Complete mathematical formulas, data requirements, calculation logic, signal rules, historical lookback, dashboard & main chart exact parity

> Saved on 2026-12-21 in this folder (same folder as the app). This file is the
> specification of record for the 50-indicator daily-candle system.

---

## 1. PROJECT'S MOST IMPORTANT RULE

Build and improve the existing Action NEPSE Automatic Indicator System using
exactly 50 selected technical indicators and analysis tools.

**ALL 50 INDICATORS MUST WORK EXCLUSIVELY ON DAILY CANDLES (1D).**

The calculation engine, Dashboard, Stock Scanner, BUY/SELL stock lists and Main
Chart integration must all use daily candle data.

Do not calculate these indicators with 1m, 5m, 15m, 30m, 1h, 4h, weekly or
monthly candles. The only calculation timeframe is:

`1D — ONE DAILY CANDLE PER TRADING SESSION`

- One completed daily candle = one real NEPSE trading session.
- Do not confuse calendar days with trading days.
- Weekends and official market holidays are not missing trading candles.
- Use actual NEPSE trading-session data.
- The Main Chart must use the same daily dataset and the same calculation
  method as the Dashboard.
- No other timeframe may silently enter the calculation pipeline.

---

## 2. EXISTING SYSTEM MUST BE PRESERVED

The project already has an automatic indicator calculation engine, an indicator
dashboard, an indicator table, a main chart, a stock scanner, BUY/SELL
calculation, APIs and data providers, a database and caching, and customer
settings.

- Audit the existing code first.
- Reuse the existing calculation functions, data sources, APIs, database and
  state architecture.
- Do not create a duplicate indicator engine.
- Do not delete working functionality.
- Do not redesign unrelated sections.
- Correct the existing system and make it reliable.

---

## 3. DAILY MARKET DATA SPECIFICATION

Every daily candle must contain: trading date, open, high, low, close, volume,
trading-session identifier, data source, data quality status and candle
confirmation status.

### Data validation (before any calculation)

1. Open, High, Low, Close are valid numbers.
2. High is not lower than Low.
3. Open and Close are inside the High–Low range.
4. Volume is valid and non-negative.
5. Trading dates are ordered.
6. Duplicate candles are removed or reconciled.
7. Missing sessions are investigated.
8. Corporate actions and adjustments are handled consistently.
9. The latest candle is marked developing or confirmed.
10. Data source and update timestamp are recorded.

Never invent missing candles, never insert weekend/holiday candles, never treat
missing volume as real zero volume, and never calculate on invalid history
without saying so.

### Candle state

- `DEVELOPING_DAILY_CANDLE` — may change during the session.
- `CONFIRMED_DAILY_CANDLE` — used for final daily signals.

Dashboard and Main Chart must compare the same candle state. Never compare a
live developing candle with a confirmed candle.

---

## 4. DAILY HISTORY AND LOOKBACK POLICY

Each indicator has its own warm-up. Do not use one period for all.

| Calculation type | Suggested minimum history |
|---|---:|
| SMA / EMA | Period + suitable warm-up |
| RSI | 14-period initialisation + history |
| MACD | 26-period slow EMA + signal warm-up |
| ATR / Supertrend | 14-period ATR + history |
| ADX / DMI | 14-period smoothing + history |
| Bollinger Bands | ≥ 20 valid daily candles |
| Stochastic | ≥ 14 valid daily candles |
| Ichimoku | ≥ 78 valid daily candles (more preferred) |
| EMA / SMA 200 | 200 valid candles + initialisation |
| Volume Profile | Defined rolling window |
| Fibonacci / Swing structure | Enough confirmed swings |
| BOS / CHoCH / FVG | Enough candles to confirm structure |

These are engineering guidelines, not universal constants. Document and test
each indicator's final warm-up. Never display a fabricated value when history
is insufficient.

---

## 5. COMPLETE TOP 50 INDICATOR INVENTORY

Every formula has an explicit version and parameter set. Where variants exist,
one canonical variant is chosen, documented and used everywhere.

### A. TREND INDICATORS — 12

**1. SMA** — `SMA(n) = Sum(last n daily closes) / n`. Periods 9, 20, 50, 100,
200. Close above SMA = bullish positioning, below = bearish. SMA 50 above
SMA 200 = bullish long-term trend.

**2. EMA** — `Multiplier = 2 / (n + 1)`;
`EMA(today) = Close × M + EMA(prev) × (1 − M)`. Seed with the first close (the
chart's convention). Periods 9, 12, 20, 21, 26, 50, 100, 200.

**3. WMA** — `Sum(Close(i) × Weight(i)) / Sum(Weights)`, weights 1…n with n on
the newest candle. Periods 9, 20, 50.

**4. HMA** — `WMA(2 × WMA(Close, n/2) − WMA(Close, n), sqrt(n))`.

**5. DEMA** — `2 × EMA(Close, n) − EMA(EMA(Close, n), n)`. Periods 20, 50.

**6. TEMA** — `3 × EMA1 − 3 × EMA2 + EMA3`, where EMA1 = EMA(Close, n),
EMA2 = EMA(EMA1, n), EMA3 = EMA(EMA2, n).

**7. Ichimoku Cloud** — Tenkan 9, Kijun 26, Senkou B 52, displacement 26.
Tenkan = (HH9 + LL9)/2; Kijun = (HH26 + LL26)/2; Senkou A = (Tenkan + Kijun)/2;
Senkou B = (HH52 + LL52)/2; Chikou = Close plotted back 26. Store calculation
values separately from plotting offsets. No future data in historical signals.

**8. Supertrend** — ATR 10, multiplier 3.
`TR = max(H−L, |H−prevC|, |L−prevC|)`; Wilder ATR.
Basic upper = (H+L)/2 + m×ATR; basic lower = (H+L)/2 − m×ATR. Final bands carry
forward per the documented TradingView/TA-Lib rules. Direction transitions must
be defined explicitly; no arbitrary switching.

**9. ADX** — period 14. UpMove = H − prevH; DownMove = prevL − L.
+DM if UpMove > DownMove and > 0; −DM if DownMove > UpMove and > 0. Wilder
smoothing of TR, +DM, −DM. `+DI = 100 × smoothed(+DM)/smoothed(TR)`,
`−DI = 100 × smoothed(−DM)/smoothed(TR)`,
`DX = 100 × |+DI − −DI| / (+DI + −DI)`, ADX = Wilder-smoothed DX.
ADX > 25 = stronger trend. ADX alone does not give direction.

**10. DMI** — same +DI / −DI engine as ADX. Period 14. DI crossovers confirmed
at daily close. No duplicate, inconsistent DMI maths.

**11. Parabolic SAR** — step 0.02, increment 0.02, max 0.20.
`SAR(next) = SAR + AF × (EP − SAR)`, with bullish/bearish reversal logic and
constraints against the previous two highs/lows.

**12. Aroon** — period 25. `Aroon Up = 100 × (n − periods since highest high)/n`;
`Aroon Down = 100 × (n − periods since lowest low)/n`;
oscillator = Up − Down.

### B. MOMENTUM INDICATORS — 10

**13. RSI** — period 14 (7, 9, 21, 28 optional). Gain = max(Change, 0),
Loss = max(−Change, 0). Initial averages over n, then Wilder smoothing
`Avg(today) = [Avg(prev) × (n−1) + value(today)] / n`. RS = AvgGain/AvgLoss;
RSI = 100 − 100/(1+RS). Handle zero loss/gain by documented convention.
Below 30 = oversold, above 70 = overbought, 50-cross = momentum shift. Do not
treat every <30 as BUY or every >70 as SELL.
**Parity test:** Dashboard RSI(14) = 60.00 must equal Main Chart daily RSI(14)
with the same data and Wilder smoothing.

**14. Stochastic** — 14, 3, 3.
`%K = 100 × (Close − LL(n)) / (HH(n) − LL(n))`; %K smoothed by SMA 3; %D = SMA
of smoothed %K 3. Define zero-range behaviour (HH = LL).

**15. Stochastic RSI** — RSI 14, Stochastic 14, K 3, D 3. Stoch RSI =
`100 × (RSI − lowest RSI(n)) / (highest RSI(n) − lowest RSI(n))`, then K/D
smoothing.

**16. MACD** — 12, 26, 9. Line = EMA12 − EMA26; Signal = EMA(line, 9);
Histogram = line − signal. Signals: signal-cross, histogram sign, zero-cross.

**17. PPO** — `100 × (EMA12 − EMA26)/EMA26`; signal EMA 9; histogram.

**18. CCI** — period 20. TP = (H+L+C)/3;
`CCI = (TP − SMA(TP, n)) / (0.015 × MAD(TP, n))`, MAD = rolling mean absolute
deviation. ±100 zones.

**19. Williams %R** — `−100 × (HH(n) − Close) / (HH(n) − LL(n))`. Below −80,
above −20, re-entry from extremes.

**20. ROC** — `100 × (Close(today) − Close(n ago)) / Close(n ago)`. Periods 9,
12, 20. Zero-line cross.

**21. Momentum** — `Close(today) − Close(n ago)`; period 10. Percentage
momentum is a separate, documented variant — never silently mixed.

**22. TSI** — double-smoothed momentum with EMA 25 then EMA 13, same for
absolute momentum; `TSI = 100 × DS(M)/DS(|M|)`; signal EMA 7.

### C. VOLUME INDICATORS — 8

**23. OBV** — add volume on up close, subtract on down close, unchanged on
equal close.

**24. MFI** — TP = (H+L+C)/3; raw flow = TP × Volume; positive/negative by TP
direction; `MFI = 100 − 100/(1 + MoneyRatio)`; period 14. 20/80 zones.

**25. CMF** — multiplier `((C−L) − (H−C))/(H−L)`; MFV = multiplier × volume;
`CMF = Sum(MFV, n) / Sum(Volume, n)`; period 20. Handle zero-range and zero
volume.

**26. A/D Line** — same multiplier; cumulative additive line.

**27. VWAP** — true session VWAP needs transaction-level data:
`Sum(Price × Volume) / Sum(Volume)`. With only daily OHLCV the
Typical Price × Volume version must be labelled an approximation.

**28. Anchored VWAP** — same formula from a documented anchor (confirmed swing
high/low, breakout or chosen date). Anchors must not change silently.

**29. Volume Profile** — rolling window, price-bin size, allocation method,
POC, Value Area High/Low. OHLCV-only allocation is an estimate, not real
volume-at-price.

**30. RVOL** — `Current daily volume / average of previous n (20) sessions`.
Developing candle = provisional value only. 1.5× = elevated, 2× = strongly
elevated, <1× = below average. Thresholds are analytical, not guaranteed
signals.

### D. VOLATILITY INDICATORS — 6

**31. ATR** — True Range as above; initial ATR = average of first n TR; then
Wilder smoothing. Period 14. Volatility context, not a BUY/SELL by itself.

**32. Bollinger Bands (MANDATORY)** — 20, 2.
Middle = SMA20; Upper/Lower = Middle ± 2 × SD(20). Document population vs
sample SD and use it everywhere. Also output Bandwidth and %B.
`Bandwidth = (Upper − Lower)/Middle × 100`;
`Percent B = (Close − Lower)/(Upper − Lower)`.
A band touch alone is not a BUY/SELL.

**33. Keltner Channels** — EMA 20, ATR 10, multiplier 2.

**34. Donchian Channels** — 20. Upper = highest high, lower = lowest low,
middle = average. For breakouts use the PREVIOUS window boundary, so the
current candle cannot break itself out.

**35. Standard Deviation** — 20 periods, documented population/sample variance.

**36. ATR Percentage** — `ATRP = 100 × ATR(14) / Close`.

### E. SUPPORT & RESISTANCE — 7

**37. Standard Pivot Points** — previous completed session.
P = (H+L+C)/3; R1 = 2P − L; S1 = 2P − H; R2 = P + (H−L); S2 = P − (H−L);
R3 = H + 2(P−L); S3 = L − 2(H−P). Never use the developing candle.

**38. CPR** — Pivot = (H+L+C)/3; BC = (H+L)/2; TC = 2×Pivot − BC. Display the
higher of TC/BC on top. Narrow/wide CPR, breakout/rejection context.

**39. Fibonacci Retracement** — confirmed daily swing high/low; ratios 0, 23.6,
38.2, 50, 61.8, 78.6, 100%. Up swing: `Level = High − ratio × (High − Low)`;
reverse for a down swing. Document swing detection; no future candles.

**40. Fibonacci Extension** — three confirmed swings; ratios 61.8, 100, 127.2,
161.8, 200, 261.8%. Target zones only.

**41. Camarilla Pivot** — previous completed session.
R1 = C + (H−L)×1.1/12, R2 = /6, R3 = /4, R4 = /2; mirrors for S1…S4.

**42. Previous Period High/Low** — previous completed daily candle: PDH, PDL,
PDC. Trading sessions, not calendar days.

**43. Automatic Swing Support & Resistance** — documented pivot detection
(default 5 left / 5 right candles). A pivot high is higher than its neighbours,
a pivot low lower. Group nearby levels with a documented tolerance. Track price,
creation date, touches, last touch, breakout status, strength. A swing that
needs 5 right candles is not confirmed until they exist.

### F. MARKET STRUCTURE & ADVANCED — 7

**44. HH / HL / LH / LL** — confirmed daily swings; default 5 left / 5 right.
Record confirmation date separately from the pivot date. No unconfirmed future
information.

**45. BOS** — latest confirmed structural high/low. Bullish BOS = confirmed close
above the confirmed structural high; bearish BOS = confirmed close below the
confirmed structural low. Define swing confirmation, break threshold,
close-based confirmation, optional volume confirmation and duplicate-break
handling. An intraday wick is not a confirmed daily BOS.

**46. CHoCH** — bullish CHoCH: in a bearish structure a confirmed close breaks
the relevant lower high. Bearish CHoCH: in a bullish structure a confirmed close
breaks the relevant higher low. Define the prevailing-trend algorithm.

**47. FVG** — three-candle pattern. Bullish: `Low(candle3) > High(candle1)`,
gap = Low3 − High1. Bearish: `High(candle3) < Low(candle1)`, gap = Low1 − High3.
Candle 2 is the displacement candle. Store direction, boundaries, creation date,
confirmation date, mitigation status, fill percentage. Identify only after the
third candle exists.

**48. Order Blocks** — objective rule, e.g. bullish = last bearish daily candle
before a confirmed bullish structural breakout; bearish = the mirror. Define
breakout requirement, candle selection, body vs wick zone, confirmation,
mitigation, invalidation and maximum age. Do not label every opposite candle.

**49. Supply & Demand Zones** — confirmed swings + displacement rules; define
creation, base candles, impulse strength, boundaries, retest, touch count,
mitigation and invalidation. Objective numerical conditions only.

**50. Trendline Breakout** — ≥ 2 confirmed pivots build a candidate line.
Bullish = confirmed close above descending resistance; bearish = confirmed close
below ascending support. Define pivot selection, maximum age, slope, tolerance,
optional volume confirmation, retest and invalidation. No future pivots.

---

## 6. DAILY SIGNAL ENGINE — BUY / SELL / NEUTRAL

Every indicator returns two separate outputs:

1. The numerical calculation.
2. The signal classification.

States: `BUY`, `SELL`, `NEUTRAL`, `INSUFFICIENT_DATA`, `UNAVAILABLE`.

- Each signal needs a documented rule.
- Final BUY/SELL counts use confirmed daily candles only.
- Developing-candle results may be shown as provisional and never mixed
  silently.
- No duplicate signals from the same event, no arbitrary thresholds.
- Not every indicator is a standalone BUY/SELL: ATR, Standard Deviation, ADX
  and Volume Profile measure volatility, dispersion, strength or volume
  concentration. They use NEUTRAL or a documented analytical state.

---

## 7. EXACT DASHBOARD AND MAIN CHART CALCULATION PARITY (NON-NEGOTIABLE)

If the Dashboard shows NABIL, DAILY, RSI(14) = 60.00, then the Main Chart with
the same stock, daily candles, candle date, candle state, period, smoothing,
history and formula version must show 60.00. This applies to all 50 indicators.

### Canonical calculation key

Stock + exchange + daily timeframe + candle timestamp + candle state +
indicator id + formula version + parameters + history version + data source.
Share one calculation result; never let the Dashboard and Main Chart run
different implementations.

### Display precision

Full internal precision, identical rounding rules on both surfaces. Fix real
differences; never hide errors with rounding.

### Data synchronisation

Dashboard and Main Chart use consistent snapshots. On a new confirmed daily
candle: update the canonical data, recalculate, update Dashboard, Main Chart and
BUY/SELL lists. No stale cached value may look like a current calculation.

---

## 8. AUTOMATED GOLDEN TESTS FOR ALL 50 INDICATORS

For every indicator: reference values from an independent implementation or
hand-checked cases, production-engine values, then compare number, Dashboard
output, Main Chart output, signal classification, initialisation and candle
state. Run automatically. Cover both confirmed and developing candles. Define a
justified numerical tolerance. No indicator is "verified" until its tests pass.

---

## 9. COMPACT INDICATOR DASHBOARD

Keep the existing dashboard layout and table structure; improve compactness
only. Exactly 50 rows with columns:

`INDICATOR | BUY | SELL`

Small text, minimal padding, minimal row height, no large cards, small sort
arrows, green BUY, red SELL, responsive. BUY and SELL headers sort; sorting
never changes calculations.

---

## 10. COMPACT STOCK LIST PANEL

Clicking a BUY or SELL count opens the matching list:

`STOCK | LTP | CHART`

One stock per row, small font, small row height, small chart icon, scrollable.
The heading shows the indicator and direction (e.g. "RSI — BUY STOCKS"). The
count equals the number of rows in the list. The chart icon opens the existing
Main Chart for that stock with its verified daily calculations.

---

## 11. PERFORMANCE AND CACHING

Reuse canonical results, avoid needless recalculation, cache only with the full
identity (stock, timeframe, candle state, parameters, formula version),
invalidate on data change, avoid duplicate API calls and needless renders,
use efficient list rendering, keep existing data sources, REST and WebSocket
systems, and backfill/recovery. All 50 calculations stay on daily data. Do not
change unrelated Main Chart behaviour.

---

## 12. FINAL ACCEPTANCE CRITERIA

**Daily only**
- [ ] Exactly 50 indicators visible.
- [ ] Every indicator uses daily candles only.
- [ ] No intraday/weekly candles in the pipeline.
- [ ] Trading calendars and holidays handled.
- [ ] Developing and confirmed candles separated.

**Mathematics**
- [ ] Documented formula for each indicator.
- [ ] Defined inputs, parameters, initialisation, warm-up, missing-data
      behaviour and signal rules.
- [ ] Each indicator passes mathematical test cases.

**Dashboard and Main Chart**
- [ ] Same stock + same daily candle = same value.
- [ ] RSI, EMA, MACD, Bollinger, Supertrend and all others match.
- [ ] BUY counts match lists; SELL counts match lists.
- [ ] No stale or fabricated value shown as verified.

**UI**
- [ ] Existing dashboard structure preserved.
- [ ] Compact indicator rows and compact stock rows.
- [ ] Stock name and LTP on one row; chart icon opens the right stock.
- [ ] Responsive on mobile and desktop.
- [ ] No unnecessary large panels.

**Regression**
- [ ] Existing APIs, data sources, Main Chart, scanner and customer settings
      keep working.
- [ ] No unrelated feature broken.

---

## 13. IMPLEMENTATION WORKFLOW

1. Audit existing code.
2. Identify all calculation paths.
3. Find the exact Dashboard/Main Chart discrepancy source.
4. Audit daily OHLCV quality.
5. Create the 50-indicator specification registry.
6. Validate each formula independently.
7. Correct the existing engine.
8. Implement canonical daily results.
9. Synchronise Dashboard and Main Chart.
10. Implement daily BUY/SELL rules.
11. Verify counts against lists.
12. Refine the dashboard into a compact table.
13. Refine the stock list into compact rows.
14. Integrate existing Main Chart navigation.
15. Run mathematical, historical, parity and regression tests.
16. Measure performance.
17. Deliver the implementation report.

Do not skip auditing and formula validation. Do not mark an indicator verified
without evidence.

---

## 14. NON-NEGOTIABLE INSTRUCTIONS

1. ALL 50 INDICATORS USE DAILY CANDLES ONLY.
2. EVERY INDICATOR HAS A COMPLETE MATHEMATICAL SPECIFICATION.
3. DASHBOARD AND MAIN CHART SHOW THE SAME VALUE UNDER IDENTICAL CONDITIONS.
4. DO NOT CREATE A DUPLICATE CALCULATION ENGINE.
5. DO NOT DISPLAY FABRICATED OR UNVERIFIED VALUES.
6. PRESERVE THE EXISTING DASHBOARD DESIGN.
7. KEEP THE INDICATOR TABLE AND STOCK LIST EXTREMELY COMPACT.
8. KEEP STOCK NAME, LTP AND CHART ICON ON ONE ROW.
9. BUY/SELL COUNTS MUST MATCH THEIR ACTUAL STOCK LISTS.
10. VERIFY ALL 50 INDICATORS WITH AUTOMATED TESTS.

The goal is a mathematically reliable daily-candle NEPSE system that a customer
can verify in the application's own Main Chart. Customer trust is the primary
acceptance standard.
