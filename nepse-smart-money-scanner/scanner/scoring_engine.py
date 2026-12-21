"""Smart Money scoring engine with dynamic weight redistribution."""
from __future__ import annotations

from config.settings import WEIGHTS, SIGNAL_THRESHOLDS


def _signal_category(score: float) -> str:
    if score >= SIGNAL_THRESHOLDS["strong_buy"]:
        return "STRONG BUY"
    if score >= SIGNAL_THRESHOLDS["buy"]:
        return "BUY"
    if score >= SIGNAL_THRESHOLDS["early_buy"]:
        return "EARLY BUY"
    if score >= SIGNAL_THRESHOLDS["watch"]:
        return "WATCH"
    return "WEAK / SELL"


def compute_score(components: dict) -> dict:
    """
    components: dict name-> {available: bool, score: number, max: number}
    Returns total score (0-100), available components, missing list, signal.
    """
    available = {k: v for k, v in components.items() if v.get("available")}
    missing = [k for k, v in components.items() if not v.get("available")]

    # base weights for available
    base_weights = {k: WEIGHTS.get(k, 0) for k in available}
    total_base = sum(base_weights.values())
    if total_base == 0:
        return {"total_score": 0, "signal": "WEAK / SELL", "available": [], "missing": list(components.keys()), "normalized": False}

    # redistribute: scale weights to sum 100
    scale = 100.0 / total_base
    adj_weights = {k: w * scale for k, w in base_weights.items()}

    total = 0.0
    breakdown = {}
    for k, v in available.items():
        mx = v.get("max", 1) or 1
        ratio = v.get("score", 0) / mx
        contrib = ratio * adj_weights[k]
        total += contrib
        breakdown[k] = {
            "raw_score": v.get("score", 0),
            "max": mx,
            "weight": round(adj_weights[k], 2),
            "contribution": round(contrib, 2),
        }

    total = round(min(100, max(0, total)), 1)
    return {
        "total_score": total,
        "signal": _signal_category(total),
        "available": list(available.keys()),
        "missing": missing,
        "normalized": len(missing) > 0,
        "breakdown": breakdown,
        "weights": adj_weights,
    }
