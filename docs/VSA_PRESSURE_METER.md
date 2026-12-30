# VSA Pressure Meter — Scoring Documentation

## Separation of Concerns

This document describes the **Bullish/Bearish Pressure Meter (0–100)**, which is a
normalised presentation layer derived from detected VSA evidence. It is NOT an
official VSA probability and is NOT a guaranteed price movement prediction.

Original VSA pattern detection and interpretation live in `src/lib/vsa.ts`
(`detectVSA`). The Pressure Meter is computed alongside, but is documented
separately here.

## Inputs

- Last bar: open, high, low, close, volume.
- Preceding bars (up to 60) for averages and context.
- 20-day average volume (excluding last bar).
- 20-bar average spread.
- Recent 10-bar trend direction.
- Close position within bar range: cp = (close - low) / (high - low).

## VSA Patterns Detected (established, not proprietary)

No Demand, No Supply, Stopping Volume, Upthrust, Shakeout, Absorption,
Effort vs Result, Climactic Volume, Sign of Strength, Sign of Weakness.

## Scoring (starting value 50, neutral)

1. Pattern bias: +20 if bullish pattern, -20 if bearish pattern.
2. Close position: (cp - 0.5) * 20 → range -10 to +10.
3. Volume alignment: +5 if up bar on high volume; -5 if down bar on high volume.
4. Clamp to 0–100, round to integer.

## Normalisation

- 0 = maximum bearish pressure.
- 50 = neutral.
- 100 = maximum bullish pressure.

## Limitations

- Score is derived from a single bar + recent context. It is not a probability
  of profit.
- Missing data (fewer than 5 bars) returns pressure 50 (neutral) with pattern
  "Insufficient data".
- VSA patterns are interpretive. Different analysts may read the same bar
  differently. The score is a presentation aid, not a signal to trade.
- No backtesting claim is made. Accuracy must be verified against historical
  NEPSE data before any performance assertion.
