# Venus SMC Forensic Audit

Source: ALGORITHM_FORENSIC_AUDIT.md (Venus-related findings).

## Implementation Errors
- Venus swing confirmation lag: src/lib/venus/smc.ts uses right=2 for swing pivots. A swing is only confirmed 2 bars after it occurs. Conservative; not a repaint issue, but newest structure is always slightly stale.
- Venus uses last swing high/low for liquidity sweep detection; Mercury uses overall prior high/low. They can disagree on whether a sweep occurred.

## Mathematically Correct Calculations
- Venus swing pivot detection.

## Repaint / Look-Ahead
- Backtest builds window = candles.slice(0, i+1) and only uses that window for Mercury, Venus, and Regime. No future candles beyond bar i are used.
- Entry uses close of bar i. Exits walk forward from i+1.
- No look-ahead bias found in backtested strategy.

## Conflicts
- Mercury breakout requires price > resistance, while Venus BOS requires price > last swing high. Resistance is max of all prior highs; last swing high is a confirmed pivot. These can disagree near the end of the series.
- Strategy requires both Mercury breakout and Venus confirmation. This reduces trade frequency but also reduces false positives.

## Strategy Logic Weaknesses
- Targets are fixed multiples of risk (1R, 2R, 3R), no market structure target.
- No partial profit execution in backtest beyond trailing stop; target hits are terminal.
- Long-only; cannot short on NEPSE.

## Backtest Engine Limitations
- No slippage model beyond fixed 0.1%.
- No gap risk or liquidity constraints.
- No portfolio-level concurrency limits.
- No out-of-sample or walk-forward testing.
- Daily data only.