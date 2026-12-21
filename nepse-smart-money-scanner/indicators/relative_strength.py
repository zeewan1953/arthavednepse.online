"""Relative strength vs NEPSE index."""
from __future__ import annotations

import numpy as np
import pandas as pd

from config.settings import RS_WINDOWS


def _cum_return(close: pd.Series, n: int) -> float:
    if len(close) < n + 1:
        return float("nan")
    base = close.iloc[-(n + 1)]
    if base == 0 or pd.isna(base):
        return float("nan")
    return float(close.iloc[-1] / base - 1.0)


def compute_rs(stock_df: pd.DataFrame, index_df: pd.DataFrame) -> dict:
    if stock_df is None or index_df is None or stock_df.empty or index_df.empty:
        return {"available": False, "score": 0, "max": 25, "reason": "missing data"}
    sc = stock_df["close"].astype(float)
    ic = index_df["close"].astype(float)

    stock_ret = {k: _cum_return(sc, v) for k, v in RS_WINDOWS.items()}
    index_ret = {k: _cum_return(ic, v) for k, v in RS_WINDOWS.items()}

    # relative strength = stock return - index return
    rs = {k: (stock_ret[k] - index_ret[k]) if pd.notna(stock_ret[k]) and pd.notna(index_ret[k]) else float("nan") for k in RS_WINDOWS}

    # RS during market corrections: stock positive while index negative over 1m
    corr_bonus = False
    if pd.notna(stock_ret["1m"]) and pd.notna(index_ret["1m"]):
        if stock_ret["1m"] > 0 and index_ret["1m"] < 0:
            corr_bonus = True

    # score: based on average relative strength, scaled
    vals = [v for v in rs.values() if pd.notna(v)]
    if not vals:
        return {"available": False, "score": 0, "max": 25, "reason": "insufficient history"}
    avg_rs = float(np.mean(vals))
    # map: avg_rs of 0.10 -> ~12.5, 0.20 -> 25
    base = min(20, max(0, avg_rs * 100))
    if corr_bonus:
        base = min(25, base + 5)
    score = round(base, 1)
    score = min(25, max(0, score))

    return {
        "available": True,
        "score": score,
        "max": 25,
        "rs_1m": rs["1m"],
        "rs_3m": rs["3m"],
        "rs_6m": rs["6m"],
        "stock_ret_1m": stock_ret["1m"],
        "index_ret_1m": index_ret["1m"],
        "correction_outperformance": corr_bonus,
    }
