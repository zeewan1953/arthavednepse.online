"""Price action engine: structure, support/resistance."""
from __future__ import annotations

import numpy as np
import pandas as pd


def compute_price_action(df: pd.DataFrame, lookback: int = 20) -> dict:
    if df is None or df.empty or len(df) < lookback + 1:
        return {"available": False, "score": 0, "max": 5, "reason": "insufficient data"}
    high = df["high"].astype(float)
    low = df["low"].astype(float)
    close = df["close"].astype(float)

    # recent structure
    recent_h = high.tail(lookback)
    recent_l = low.tail(lookback)
    hh = bool(recent_h.iloc[-1] > recent_h.iloc[:-1].max())
    hl = bool(recent_l.iloc[-1] > recent_l.iloc[:-3].min()) if len(recent_l) > 3 else False
    lh = bool(recent_h.iloc[-1] < recent_h.iloc[:-1].max())
    ll = bool(recent_l.iloc[-1] < recent_l.iloc[:-3].min()) if len(recent_l) > 3 else False

    support = float(recent_l.min())
    resistance = float(recent_h.max())
    last = float(close.iloc[-1])

    # support rejection: low near support but close above
    support_rejection = bool(low.iloc[-1] <= support * 1.01 and close.iloc[-1] > low.iloc[-1])
    # resistance breakout
    res_breakout = bool(close.iloc[-1] > resistance * 0.995 and close.iloc[-2] <= resistance)

    score = 0
    if hh and hl:
        score += 2
    if support_rejection:
        score += 1
    if res_breakout:
        score += 2
    score = min(5, score)

    structure = "HH/HL" if (hh and hl) else ("LH/LL" if (lh and ll) else "mixed")

    return {
        "available": True,
        "score": score,
        "max": 5,
        "higher_high": hh,
        "higher_low": hl,
        "lower_high": lh,
        "lower_low": ll,
        "structure": structure,
        "support": support,
        "resistance": resistance,
        "support_rejection": support_rejection,
        "resistance_breakout": res_breakout,
    }
