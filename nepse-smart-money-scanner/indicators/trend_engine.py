"""Trend analysis engine: EMA, structure, breakout."""
from __future__ import annotations

import numpy as np
import pandas as pd


def ema(series: pd.Series, span: int) -> pd.Series:
    return series.ewm(span=span, adjust=False).mean()


def compute_trend(df: pd.DataFrame) -> dict:
    """Return trend features for a price dataframe with columns close/high/low."""
    if df is None or df.empty or len(df) < 20:
        return {"available": False, "score": 0, "max": 20, "reason": "insufficient data"}
    close = df["close"].astype(float)
    high = df["high"].astype(float)
    low = df["low"].astype(float)
    e20 = ema(close, 20)
    e50 = ema(close, 50)
    e200 = ema(close, 200) if len(df) >= 200 else None

    last = close.iloc[-1]
    e20_last = e20.iloc[-1]
    e50_last = e50.iloc[-1]
    e200_last = e200.iloc[-1] if e200 is not None else None

    # direction
    if e20_last > e50_last and (e200_last is None or e20_last > e200_last):
        direction = "uptrend"
    elif e20_last < e50_last and (e200_last is None or e20_last < e200_last):
        direction = "downtrend"
    else:
        direction = "sideways"

    # crossover recent
    cross = "none"
    if len(e20) >= 2 and len(e50) >= 2:
        prev = e20.iloc[-2] - e50.iloc[-2]
        cur = e20.iloc[-1] - e50.iloc[-1]
        if prev <= 0 < cur:
            cross = "bullish_cross"
        elif prev >= 0 > cur:
            cross = "bearish_cross"

    # structure: higher highs / higher lows over last 20
    recent_high = high.tail(20)
    recent_low = low.tail(20)
    hh = recent_high.iloc[-1] > recent_high.iloc[:-1].max() if len(recent_high) > 1 else False
    hl = recent_low.iloc[-1] > recent_low.iloc[:-3].min() if len(recent_low) > 3 else False
    lh = recent_high.iloc[-1] < recent_high.iloc[:-1].max() if len(recent_high) > 1 else False
    ll = recent_low.iloc[-1] < recent_low.iloc[:-3].min() if len(recent_low) > 3 else False

    # breakout: close above 20-day high
    breakout = bool(last > high.tail(20).iloc[:-1].max()) if len(high) > 20 else False

    # score
    score = 0
    if direction == "uptrend":
        score += 8
    elif direction == "sideways":
        score += 4
    if cross == "bullish_cross":
        score += 4
    if hh and hl:
        score += 4
    if breakout:
        score += 4
    score = min(20, score)

    return {
        "available": True,
        "score": score,
        "max": 20,
        "ema20": float(e20_last),
        "ema50": float(e50_last),
        "ema200": float(e200_last) if e200_last is not None else None,
        "direction": direction,
        "crossover": cross,
        "higher_high": bool(hh),
        "higher_low": bool(hl),
        "lower_high": bool(lh),
        "lower_low": bool(ll),
        "breakout": breakout,
    }
