# AXION v2 Setup Scanner — Baseline Specification

Date: 2026-12-20

## 1. Current baseline algorithm (documented before changes)

Source: src/lib/mercury/scanner.ts (scanMercury).

Input: symbol + OHLCV candles (unadjusted daily bars).
Output: list of MercuryEvent markers.

Events computed from the last bar vs prior bars:
- PRICE_MOMENTUM: last close change vs prior close >= 2% (DETECTED else UNAVAILABLE).
- HIGH_VOLUME_SPIKE: last volume / average prior volume >= 2.
- UNUSUAL_VOLUME_EXPANSION: volume ratio >= 1.5 and last range > 1.2 x average range.
- RESISTANCE_BREAKOUT: close above max prior high.
- SUPPORT_BREAKDOWN: close below min prior low.
- CONSOLIDATION_BREAKOUT: last 5 prior ranges contracting and close above resistance.
- BREAKOUT_RETEST: recent breakout and close within 1% of resistance.
- FAILED_BREAKOUT: broke above resistance then closed back below.
- LIQUIDITY_SWEEP: wick beyond prior high/low then close back inside.

Notes:
- No corporate-action adjustment.
- No universe filter, regime gate, composite score, or top-20 ranking.
- No position sizing, stops, trailing, or paper broker in this module.
- Mercury feeds paper trading via agent08PaperExec and UI /mercury.
- Venus (src/lib/venus/smc.ts) and consensus (src/lib/engines/pipeline.ts) are separate signal surfaces.

## 2. Baseline limitations (why v2 replaces it)
- Single-bar event flags, not setups.
- No risk geometry, no trailing exits.
- No explainable score breakdown.
- No diversification or liquidity caps.
- No audit trail from scan to exit.

## 3. v2 goal
Scan all NEPSE symbols after close, score entry setups, keep best 20, and paper-trade them with trailing stops. Baseline (Mercury) is kept for comparison; v2 must beat it out-of-sample or the baseline is retained.