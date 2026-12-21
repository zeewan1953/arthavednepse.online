"""Ranking engine: scan a symbol and rank many."""
from __future__ import annotations

import pandas as pd

from config.settings import TOP_N, BROKER_LOOKBACK_DAYS, FIB_LOOKBACK, VOL_LOOKBACK
from data_collector.price_history import load_price_history, load_index_history
from indicators.relative_strength import compute_rs
from indicators.broker_accumulation import compute_broker_accumulation
from indicators.trend_engine import compute_trend
from indicators.fibonacci import compute_fib
from indicators.volume_obv import compute_volume_obv
from indicators.price_action import compute_price_action
from scanner.scoring_engine import compute_score
from scanner.risk_manager import compute_risk
import numpy as np


def _native(obj):
    if isinstance(obj, dict):
        return {k: _native(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_native(x) for x in obj]
    if isinstance(obj, (np.bool_,)):
        return bool(obj)
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.floating,)):
        return float(obj) if np.isfinite(obj) else None
    if isinstance(obj, (np.ndarray,)):
        return [_native(x) for x in obj.tolist()]
    if isinstance(obj, float) and (obj != obj):  # nan
        return None
    return obj


def scan_symbol(symbol: str, index_df: pd.DataFrame = None) -> dict:
    df = load_price_history(symbol)
    if index_df is None:
        index_df = load_index_history("NEPSE")

    rs = compute_rs(df, index_df)
    broker = compute_broker_accumulation(symbol, BROKER_LOOKBACK_DAYS)
    trend = compute_trend(df)
    fib = compute_fib(df, FIB_LOOKBACK)
    vol = compute_volume_obv(df, VOL_LOOKBACK)
    pa = compute_price_action(df, 20)

    components = {
        "relative_strength": rs,
        "broker_accumulation": broker,
        "trend": trend,
        "fibonacci": fib,
        "volume_obv": vol,
        "price_action": pa,
    }
    score_res = compute_score(components)

    risk = compute_risk(df, fib, pa)

    last_close = float(df["close"].iloc[-1]) if not df.empty else None
    prev_close = float(df["close"].iloc[-2]) if len(df) > 1 else None
    daily_pct = ((last_close / prev_close - 1) * 100) if (last_close and prev_close) else 0.0

    company_name = symbol
    try:
        from data_collector.price_history import load_symbols
        sdf = load_symbols()
        if not sdf.empty:
            row = sdf[sdf["symbol"] == symbol]
            if not row.empty:
                company_name = row.iloc[0].get("name") or symbol
    except Exception:
        pass

    result = {
        "symbol": symbol,
        "company_name": company_name,
        "last_close": last_close,
        "daily_change_pct": round(daily_pct, 2),
        "score": score_res["total_score"],
        "signal": score_res["signal"],
        "available_components": score_res["available"],
        "missing_components": score_res["missing"],
        "normalized": score_res["normalized"],
        "breakdown": score_res["breakdown"],
        "risk": risk,
        "indicators": {
            "relative_strength": rs,
            "broker_accumulation": broker,
            "trend": trend,
            "fibonacci": fib,
            "volume_obv": vol,
            "price_action": pa,
        },
    }
    return _native(result)


def scan_all(symbols: list[str] = None, top_n: int = TOP_N) -> list[dict]:
    if symbols is None:
        from data_collector.price_history import available_symbols
        symbols = [s for s in available_symbols() if s not in ("NEPSE",) and not s.isdigit()]
    index_df = load_index_history("NEPSE")
    results = []
    for s in symbols:
        try:
            r = scan_symbol(s, index_df)
            results.append(r)
        except Exception as e:
            results.append({"symbol": s, "error": str(e), "score": 0})
    results.sort(key=lambda x: x.get("score", 0), reverse=True)
    return results[:top_n]
