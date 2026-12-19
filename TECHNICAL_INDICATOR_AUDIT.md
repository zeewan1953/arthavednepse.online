# TECHNICAL CALCULATION INVENTORY

Scope: calculations used by the combined Mercury+Venus strategy, scanner, risk module, and backtest engine. Formulas are taken from source code, not textbook definitions.

## A. Mercury Scanner (src/lib/mercury/scanner.ts)

Inputs: OhlcvCandle[] (daily), symbol, timeframe.
Baseline:
- resistance = max(high of all prior candles)
- support = min(low of all prior candles)
- volAvg = average volume of prior candles (volume > 0)
- rangeAvg = average (high-low) of prior candles

Calculations:

1. PRICE_MOMENTUM
   - pct = (last.close - priorLast.close) / priorLast.close * 100
   - DETECTED if abs(pct) >= 2

2. HIGH_VOLUME_SPIKE
   - ratio = last.volume / volAvg
   - DETECTED if ratio >= 2

3. UNUSUAL_VOLUME_EXPANSION
   - ratio = last.volume / volAvg
   - rng = last.high - last.low
   - DETECTED if ratio >= 1.5 and rng > rangeAvg * 1.2

4. RESISTANCE_BREAKOUT
   - DETECTED if prior.length >= 5 and last.close > resistance

5. SUPPORT_BREAKDOWN
   - DETECTED if prior.length >= 5 and last.close < support

6. CONSOLIDATION_BREAKOUT
   - recentRanges = last 5 prior ranges
   - contracting = each range <= previous * 1.05
   - breakout = last.close > resistance
   - DETECTED if contracting and breakout

7. BREAKOUT_RETEST
   - recentBreakout = any of last 3 prior closes > resistance * 0.995
   - nearLevel = abs(last.close - resistance) / resistance < 0.01
   - DETECTED if both

8. FAILED_BREAKOUT
   - broke = prior[-2].close > resistance * 0.998
   - failed = broke and last.close < resistance
   - DETECTED if failed

9. LIQUIDITY_SWEEP
   - sweptHigh = last.high > resistance and last.close < resistance
   - sweptLow = last.low < support and last.close > support
   - DETECTED if either

## B. Venus SMC (src/lib/venus/smc.ts)

Inputs: OhlcvCandle[] (daily).
Swing detection: pivot high/low with left=2, right=2 (strictly higher/lower than 4 neighbors).

1. Swing High / Swing Low
   - lists of pivot highs and lows.
   - DETECTED if both lists non-empty.

2. BOS
   - lastSH = last swing high, lastSL = last swing low
   - bullish BOS if last.close > lastSH
   - bearish BOS if last.close < lastSL
   - DETECTED if either

3. CHoCH
   - prevSH = second last swing high, prevSL = second last swing low
   - bullish CHoCH if last.close > prevSH and last.low < lastSL
   - bearish CHoCH if last.close < prevSL and last.high > lastSH
   - DETECTED if either

4. MSS
   - DETECTED if BOS detected.

5. Order Block
   - bullish OB if candle[-2] is bearish (close < open) and last.close > candle[-2].high
   - bearish OB if candle[-2] is bullish (close > open) and last.close < candle[-2].low
   - DETECTED if either

6. Fair Value Gap (FVG)
   - for i from 2 to n-1: bullish FVG if candles[i].low > candles[i-2].high; bearish FVG if candles[i].high < candles[i-2].low
   - DETECTED if any

7. Equal Highs / Equal Lows
   - equal high if another swing high within 0.2%
   - equal low if another swing low within 0.2%
   - DETECTED if any

8. Buy-side / Sell-side Liquidity
   - buy-side DETECTED if equal highs exist
   - sell-side DETECTED if equal lows exist

9. Liquidity Sweep
   - sweepHigh = last.high > lastSH and last.close < lastSH
   - sweepLow = last.low < lastSL and last.close > lastSL
   - DETECTED if either

10. Premium / Discount
    - rangeHigh = max high of all candles
    - rangeLow = min low of all candles
    - mid = (rangeHigh + rangeLow) / 2
    - zone = price > mid ? premium : discount
    - always DETECTED

## C. Regime Classifier (src/lib/regime/index.ts)

Inputs: OhlcvCandle[].

1. ATR
   - TR_i = max(high_i - low_i, abs(high_i - close_{i-1}), abs(low_i - close_{i-1}))
   - ATR = SMA of last 14 TR (or fewer)
   - atrPct = ATR / lastClose * 100

2. Bollinger Bands
   - mid = SMA(last 20 closes)
   - std = population stdev of last 20 closes
   - upper = mid + 2*std, lower = mid - 2*std
   - bbWidth = (upper - lower) / mid * 100

3. Volume trend
   - recentVol = SMA(last 5 volumes)
   - olderVol = SMA(5 volumes before last 5)
   - increasing if recentVol > olderVol * 1.2
   - decreasing if recentVol < olderVol * 0.8
   - else flat

4. Trend
   - sma20 = SMA(last 20 closes)
   - sma5 = SMA(last 5 closes)
   - trendUp if sma5 > sma20 * 1.005
   - trendDown if sma5 < sma20 * 0.995

5. Regime decision (priority order)
   - if atrPct > 3: HIGH_VOLATILITY
   - else if atrPct < 0.8: LOW_VOLATILITY
   - else if trendUp: BULLISH_TREND
   - else if trendDown: BEARISH_TREND
   - else if bbWidth > 4: BREAKOUT_TRANSITION
   - else SIDEWAYS

## D. Combined Signal (src/lib/engines/pipeline.ts and src/lib/scanner/universe.ts)

- hasBreakout = Mercury RESISTANCE_BREAKOUT or CONSOLIDATION_BREAKOUT detected
- hasVolume = Mercury HIGH_VOLUME_SPIKE or UNUSUAL_VOLUME_EXPANSION detected
- venusConfirm = Venus BOS or CHoCH or MSS detected
- regimeOk = regime is BULLISH_TREND or BREAKOUT_TRANSITION
- BUY_CANDIDATE if hasBreakout and hasVolume and venusConfirm and regimeOk
- SETUP_FORMING if hasBreakout or hasVolume
- WATCHLIST otherwise
- INVALIDATED if SUPPORT_BREAKDOWN detected and regime BEARISH_TREND (position type BEARISH, not executable)

## E. Trade Plan (src/lib/risk/trade.ts)

Inputs: entryPrice, stopLoss, atr (optional), riskReward (default 2).

- risk = abs(entry - stopLoss)
- target1 = entry + risk * 1
- target2 = entry + risk * 2
- target3 = entry + risk * 3
- breakEven = entry
- trailingStop = stopLoss
- entryZone.low = entry - atr*0.25*0.25? Wait formula: zoneHalf = atr * 0.25; low = entry - zoneHalf, high = entry + zoneHalf. (atr defaults to risk if not provided)

## F. Position Sizing (src/lib/risk/position.ts)

Inputs: availableCapital (100000), riskPercent (1), entryPrice, stopLoss, atr.

- riskPerShare = abs(entry - stopLoss)
- maxRiskAmount = capital * riskPercent / 100
- positionSize = floor(maxRiskAmount / riskPerShare)
- if atrPct > 3: positionSize = floor(positionSize * 0.7)
- if atrPct < 1: positionSize = floor(positionSize * 1.1)
- estimatedCost = positionSize * entryPrice * 0.004
- if total cost > capital: scale down to affordable

## G. Validation and R/R Filter (src/lib/risk/validation.ts)

- risk (LONG) = entry - stopLoss; (SHORT/BEARISH) = stopLoss - entry
- reward = target - entry (LONG) or entry - target (SHORT)
- RR = reward / risk
- rrFilter requires RR >= 2.0 for at least one target. Selected target is the nearest qualifying target to entry.
- validateLevels checks stop loss and target placement by direction.

## H. Order Flow Proxy (src/lib/orderflow/index.ts)

- Volume profile: 20 bins from min low to max high; each candle volume added to bin of its (high+low)/2.
- POC = bin with highest volume.
- Value area = bins sorted by volume until 70% of total volume; VAH/VAL = max/min price in those bins.
- HVN = bins with volume > 1.5 * average bin volume.
- LVN = bins with volume < 0.5 * average bin volume.
- Cumulative delta proxy = sum of +volume if close >= open else -volume.
- Volume imbalance = BUY_PRESSURE if last candle volume > 1.5 * average candle volume; SELL_PRESSURE if < 0.5; else BALANCED.

## I. Backtest Metrics (src/lib/backtest/engine.ts computeMetrics)

- winRate = wins / closed trades
- profitFactor = grossProfit / grossLoss
- expectancy = winRate*avgWin - lossRate*avgLoss
- maxDrawdown: computed from cumulative net P&L; engine has known flaw when equity never exceeds initial peak (reports 0). Corrected in audit to ~99% of capital.
- consecutive wins/losses tracked in trade order.

## J. Fee Model (src/lib/paper-trading/matcher.ts calcFees)

Used by backtest. Exact fee formula not reproduced here; fees are deducted per BUY and SELL.

## K. Slippage

- 0.1% of price on entry and exit (slippageCost = price * 0.001).

## L. Other Indicator Modules (not used by backtested strategy)

The project contains many other indicator/analysis modules (algo, level-trading, probability, accumulation, breakout0, tactical). Their formulas are not part of the backtested Mercury+Venus strategy and were not deeply audited. File paths are listed in COMPLETE_SYSTEM_AUDIT.md.
