# AXION v2 Scanner Hypotheses — 2026-12-20

Pre-registered before testing. Keep a change only if out-of-sample expectancy (in R) and profit factor improve and drawdown is not materially worse. Win rate alone is not a criterion.

H1: A market regime gate (no new entries in BEAR, half risk in NEUTRAL) improves expectancy vs always-on entries.
H2: Requiring RS percentile >= 70 for pullback/breakout setups improves results vs no RS filter.
H3: Volume confirmation (dry-up in base + expansion on breakout) improves breakout setups.
H4: ATR-based trailing stop (2.5 ATR then 1.8 ATR) beats a fixed percentage trail.
H5: Partial exit (40-50% at T1) beats full trail on expectancy and drawdown.
H6: Top-20 diversification cap (max 4 per sector) reduces drawdown vs unconstrained top-20.
H7: Time stop (exit if < +0.5R after 10 days) improves capital efficiency.

Tune only small ranges: MIN_SCORE, RS cutoff, volume ratio threshold, ATR stop multiple (1.5-3), trail multiple (2-3.5), time-stop days (7-15), RISK_PCT. Prefer stable parameter regions over sharp peaks.