"""Fibonacci retracement engine using swing high/low."""
from __future__ import annotations

import numpy as np
import pandas as pd


def compute_fib(df: pd.DataFrame, lookback: int = 60) -> dict:
    if df is None or df.empty or len(df) < 10:
        return {"available": False, "score": 0, "max": 15, "reason": "insufficient data"}
    high = df["high"].astype(float).tail(lookback)
    low = df["low"].astype(float).tail(lookback)
    close = df["close"].astype(float).iloc[-1]

    swing_high = float(high.max())
    swing_low = float(low.min())
    rng = swing_high - swing_low
    if rng <= 0:
        return {"available": False, "score": 0, "max": 15, "reason": "zero range"}

    # retracement from high down to low
    levels = {
        "0.50": swing_high - 0.50 * rng,
        "0.618": swing_high - 0.618 * rng,
        "0.65": swing_high - 0.65 * rng,
        "0.786": swing_high - 0.786 * rng,
    }
    golden_low = levels["0.65"]
    golden_high = levels["0.618"]
    in_golden = golden_low <= close <= golden_high

    # distance to nearest level
    dists = {k: abs(close - v) for k, v in levels.items()}
    nearest = min(dists, key=dists.get)

    score = 0
    if in_golden:
        score += 10
    # near any key level
    for lvl, val in levels.items():
        if abs(close - val) / rng < 0.03:
            score += 3
            break
    if close > swing_low and close < swing_high:
        score += 2
    score = min(15, score)

    return {
        "available": True,
        "score": score,
        "max": 15,
        "swing_high": swing_high,
        "swing_low": swing_low,
        "levels": levels,
        "in_golden_zone": in_golden,
        "nearest_level": nearest,
    }
