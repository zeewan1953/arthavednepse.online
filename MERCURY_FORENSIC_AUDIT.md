# Mercury Forensic Audit

Source: ALGORITHM_FORENSIC_AUDIT.md (Mercury-related findings).

## Implementation Errors
- Mercury breakout requires price > resistance; Venus BOS requires price > last swing high. Resistance is the max of all prior highs; last swing high is a confirmed pivot. These can disagree near the end of the series.
- Mercury uses overall prior high/low for liquidity sweep detection; Venus uses last swing high/low. They can disagree on whether a sweep occurred.

## Mathematically Correct Calculations
- Mercury momentum, volume ratios, resistance/support, consolidation contraction.

## Repaint / Look-Ahead
- Backtest builds window = candles.slice(0, i+1) and only uses that window for Mercury, Venus, and Regime. No future candles beyond bar i are used.
- Entry uses close of bar i. Exits walk forward from i+1.
- No look-ahead bias found in backtested strategy.

## Conflicts
- Strategy requires both Mercury breakout and Venus confirmation. This reduces trade frequency but also reduces false positives.

## Strategy Logic Weaknesses
- Entry at daily close after breakout can miss the move or enter late.
- Stop loss is lowest of last 5 lows.
- Targets are fixed multiples of risk (1R, 2R, 3R), no market structure target.
- Long-only; cannot short on NEPSE.

## Backtest Engine Limitations
- No slippage model beyond fixed 0.1%.
- No gap risk or liquidity constraints.
- No portfolio-level concurrency limits.
- No out-of-sample or walk-forward testing.
- Daily data only.