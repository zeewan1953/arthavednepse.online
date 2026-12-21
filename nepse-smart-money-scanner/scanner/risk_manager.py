"""Risk management engine."""
from __future__ import annotations

import numpy as np
import pandas as pd

from config.settings import ATR_PERIOD, ATR_MULTIPLIER_SL


def _atr(df: pd.DataFrame, period: int = ATR_PERIOD) -> float:
    if df is None or df.empty or len(df) < period + 1:
        return 0.0
    high = df["high"].astype(float)
    low = df["low"].astype(float)
    close = df["close"].astype(float)
    prev_close = close.shift(1)
    tr = pd.concat([
        high - low,
        (high - prev_close).abs(),
        (low - prev_close).abs(),
    ], axis=1).max(axis=1)
    atr = tr.rolling(period).mean().iloc[-1]
    return float(atr) if pd.notna(atr) else 0.0


def compute_risk(df: pd.DataFrame, fib: dict, pa: dict) -> dict:
    if df is None or df.empty:
        return {"available": False, "reason": "no price data"}
    close = df["close"].astype(float)
    last = float(close.iloc[-1])
    atr = _atr(df)
    support = pa.get("support") if isinstance(pa, dict) else None
    resistance = pa.get("resistance") if isinstance(pa, dict) else None

    # entry: last close (or breakout level)
    entry = last
    # stop loss: support-based or ATR-based, whichever is tighter but valid
    sl_candidates = []
    if support is not None and support < entry:
        sl_candidates.append(support * 0.99)
    if atr > 0:
        sl_candidates.append(entry - ATR_MULTIPLIER_SL * atr)
    stop_loss = max(sl_candidates) if sl_candidates else entry * 0.95
    if stop_loss >= entry:
        stop_loss = entry * 0.95

    risk = entry - stop_loss
    if risk <= 0:
        risk = entry * 0.05
        stop_loss = entry - risk

    # targets
    t1 = resistance if (resistance is not None and resistance > entry) else entry + 1.5 * risk
    t2 = entry + 2 * risk
    t3 = entry + 3 * risk
    # use fib levels if available
    if isinstance(fib, dict) and fib.get("available"):
        levels = fib.get("levels", {})
        for lvl in ["0.618", "0.50"]:
            v = levels.get(lvl)
            if v is not None and v > entry:
                t1 = max(t1, v)
                break

    rr = (t1 - entry) / risk if risk > 0 else 0.0

    return {
        "available": True,
        "entry": round(entry, 2),
        "stop_loss": round(stop_loss, 2),
        "target1": round(t1, 2),
        "target2": round(t2, 2),
        "target3": round(t3, 2),
        "risk": round(risk, 2),
        "reward_t1": round(t1 - entry, 2),
        "risk_reward": round(rr, 2),
        "atr": round(atr, 2),
        "support": support,
        "resistance": resistance,
    }
