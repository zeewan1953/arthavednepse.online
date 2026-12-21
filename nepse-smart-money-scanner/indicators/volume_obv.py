"""Volume and OBV engine."""
from __future__ import annotations

import numpy as np
import pandas as pd


def compute_volume_obv(df: pd.DataFrame, lookback: int = 20) -> dict:
    if df is None or df.empty or len(df) < lookback + 1:
        return {"available": False, "score": 0, "max": 10, "reason": "insufficient data"}
    close = df["close"].astype(float)
    volume = df["volume"].astype(float).fillna(0)

    # OBV
    direction = np.sign(close.diff()).fillna(0)
    obv = (direction * volume).cumsum()
    obv_trend = "up" if obv.iloc[-1] > obv.iloc[-lookback] else ("down" if obv.iloc[-1] < obv.iloc[-lookback] else "flat")

    # relative volume
    avg_vol = volume.tail(lookback).mean()
    rel_vol = float(volume.iloc[-1] / avg_vol) if avg_vol and avg_vol > 0 else 0.0

    # volume breakout: volume > 1.5x avg
    vol_breakout = bool(rel_vol >= 1.5)

    # volume-price confirmation: price up with volume up
    price_up = close.iloc[-1] > close.iloc[-2]
    vol_up = volume.iloc[-1] > avg_vol
    confirmation = bool(price_up == vol_up)

    # accumulation/distribution divergence: price down but OBV up
    price_down = close.iloc[-1] < close.iloc[-lookback]
    obv_up = obv.iloc[-1] > obv.iloc[-lookback]
    divergence = bool(price_down and obv_up)

    score = 0
    if obv_trend == "up":
        score += 4
    if vol_breakout:
        score += 3
    if confirmation:
        score += 2
    if divergence:
        score += 1
    score = min(10, score)

    return {
        "available": True,
        "score": score,
        "max": 10,
        "obv_trend": obv_trend,
        "relative_volume": rel_vol,
        "volume_breakout": vol_breakout,
        "volume_price_confirmation": confirmation,
        "accumulation_divergence": divergence,
    }
