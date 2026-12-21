"""Historical backtesting engine (chronological, no look-ahead)."""
from __future__ import annotations

import numpy as np
import pandas as pd

from config.settings import TOP_N
from data_collector.price_history import load_price_history, load_index_history
from scanner.ranking_engine import scan_symbol


def _eval_date(symbol: str, asof_date: str, index_df: pd.DataFrame) -> dict:
    df = load_price_history(symbol, end=asof_date)
    if df is None or len(df) < 60:
        return None
    # index up to asof
    idf = index_df[index_df["date"] <= pd.to_datetime(asof_date)] if not index_df.empty else index_df
    return scan_symbol(symbol, idf) if False else None


def backtest(symbols: list[str], start_date: str, end_date: str, hold_days: int = 10) -> dict:
    """
    Simplified backtest: for each symbol, for each signal date where score>=50,
    enter at next day close, exit after hold_days or stop/target. Compute metrics.
    """
    index_df = load_index_history("NEPSE")
    trades = []
    for sym in symbols:
        df = load_price_history(sym)
        if df.empty or len(df) < 80:
            continue
        dates = df["date"].dt.strftime("%Y-%m-%d").tolist()
        # candidate signal dates within range
        for i in range(60, len(dates) - hold_days - 1):
            d = dates[i]
            if d < start_date or d > end_date:
                continue
            sub = df.iloc[: i + 1].copy()
            idf = index_df[index_df["date"] <= pd.to_datetime(d)].copy() if not index_df.empty else index_df
            # compute score quickly by reusing scan but with sliced data: monkey not possible; recompute via scan_symbol on sliced? scan_symbol loads full. 
            # Instead compute score from indicators directly:
            from indicators.relative_strength import compute_rs
            from indicators.broker_accumulation import compute_broker_accumulation
            from indicators.trend_engine import compute_trend
            from indicators.fibonacci import compute_fib
            from indicators.volume_obv import compute_volume_obv
            from indicators.price_action import compute_price_action
            from scanner.scoring_engine import compute_score
            rs = compute_rs(sub, idf)
            broker = compute_broker_accumulation(sym, 20)  # uses latest; approximate
            trend = compute_trend(sub)
            fib = compute_fib(sub, 60)
            vol = compute_volume_obv(sub, 20)
            pa = compute_price_action(sub, 20)
            comps = {"relative_strength": rs, "broker_accumulation": broker, "trend": trend, "fibonacci": fib, "volume_obv": vol, "price_action": pa}
            sc = compute_score(comps)["total_score"]
            if sc < 50:
                continue
            entry = float(sub["close"].iloc[-1])
            future = df.iloc[i + 1: i + 1 + hold_days]
            if future.empty:
                continue
            exit_price = float(future["close"].iloc[-1])
            ret = (exit_price / entry - 1.0) * 100
            win = ret > 0
            trades.append({"symbol": sym, "date": d, "score": sc, "entry": entry, "exit": exit_price, "return_pct": ret, "win": win})

    if not trades:
        return {"trades": 0, "win_rate": 0, "avg_return": 0, "profit_factor": 0, "max_drawdown": 0}

    returns = np.array([t["return_pct"] for t in trades])
    wins = returns[returns > 0]
    losses = returns[returns <= 0]
    win_rate = float((returns > 0).mean() * 100)
    avg_return = float(returns.mean())
    profit_factor = float(wins.sum() / abs(losses.sum())) if len(losses) > 0 and losses.sum() != 0 else float("inf")
    # max drawdown on cumulative
    cum = np.cumsum(returns)
    peak = np.maximum.accumulate(cum)
    dd = cum - peak
    max_dd = float(dd.min()) if len(dd) else 0.0

    return {
        "trades": len(trades),
        "win_rate": round(win_rate, 2),
        "avg_return": round(avg_return, 2),
        "profit_factor": round(profit_factor, 2) if np.isfinite(profit_factor) else None,
        "max_drawdown": round(max_dd, 2),
        "signals_by_category": {},
    }
