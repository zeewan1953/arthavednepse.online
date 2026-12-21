"""Signal classification and exit signals."""
from __future__ import annotations


def classify(score: float, thresholds: dict = None) -> str:
    t = thresholds or {"strong_buy": 75, "buy": 60, "early_buy": 50, "watch": 35}
    if score >= t["strong_buy"]:
        return "STRONG BUY"
    if score >= t["buy"]:
        return "BUY"
    if score >= t["early_buy"]:
        return "EARLY BUY"
    if score >= t["watch"]:
        return "WATCH"
    return "WEAK / SELL"


def exit_signals(indicators: dict) -> list[str]:
    sigs = []
    trend = indicators.get("trend", {})
    if trend.get("direction") == "downtrend":
        sigs.append("Trend breakdown")
    pa = indicators.get("price_action", {})
    if pa.get("lower_high") and pa.get("lower_low"):
        sigs.append("Lower highs/lows")
    vol = indicators.get("volume_obv", {})
    if vol.get("obv_trend") == "down":
        sigs.append("Distribution (OBV down)")
    fib = indicators.get("fibonacci", {})
    # failed breakout: breakout false but was near resistance
    if not trend.get("breakout", False) and pa.get("resistance_breakout") is False:
        pass
    return sigs
