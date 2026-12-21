"""Broker accumulation engine from floorsheet data."""
from __future__ import annotations

import pandas as pd

from data_collector.floorsheet import load_floorsheet


def _net_by_broker(df: pd.DataFrame) -> pd.DataFrame:
    buys = df.groupby("buyerMemberId")["contractQuantity"].sum().rename("buy_qty")
    sells = df.groupby("sellerMemberId")["contractQuantity"].sum().rename("sell_qty")
    net = pd.concat([buys, sells], axis=1).fillna(0)
    net["net_qty"] = net["buy_qty"] - net["sell_qty"]
    net["buy_amt"] = df.groupby("buyerMemberId")["contractAmount"].sum()
    net["sell_amt"] = df.groupby("sellerMemberId")["contractAmount"].sum()
    net["net_amt"] = net["buy_amt"].fillna(0) - net["sell_amt"].fillna(0)
    return net


def compute_broker_accumulation(symbol: str, lookback_days: int = 20) -> dict:
    dates = None
    try:
        from data_collector.floorsheet import available_trade_dates
        dates = available_trade_dates()
    except Exception:
        dates = []
    if not dates:
        return {"available": False, "score": 0, "max": 25, "reason": "no floorsheet data", "data_status": "DATA UNAVAILABLE"}

    end_date = dates[-1]
    # start = lookback_days trading dates back
    start_date = dates[-min(lookback_days, len(dates))]
    df = load_floorsheet(start_date=start_date, end_date=end_date, symbol=symbol)
    if df is None or df.empty:
        return {"available": False, "score": 0, "max": 25, "reason": "no floorsheet rows for symbol", "data_status": "DATA UNAVAILABLE"}

    # repeated buying sessions per broker
    sessions = df.groupby(["buyerMemberId", "tradeDate"]).size().groupby("buyerMemberId").size()

    net = _net_by_broker(df)
    # accumulating brokers: net_qty > 0
    accum_brokers = net[net["net_qty"] > 0]
    dist_brokers = net[net["net_qty"] < 0]

    total_net_qty = float(net["net_qty"].sum())
    # by construction stock net ~0; use broker-count balance
    num_accum = len(accum_brokers)
    num_dist = len(dist_brokers)

    # concentration: top2 net buy share
    if len(accum_brokers) > 0:
        top2 = accum_brokers["net_qty"].nlargest(2).sum()
        top2_share = float(top2 / accum_brokers["net_qty"].sum()) if accum_brokers["net_qty"].sum() > 0 else 0.0
    else:
        top2_share = 0.0

    # consecutive accumulation sessions for top broker
    top_broker = accum_brokers["net_qty"].idxmax() if len(accum_brokers) > 0 else None
    consecutive = 0
    if top_broker is not None:
        daily = df[df["buyerMemberId"] == top_broker].groupby("tradeDate").size()
        # count trailing days where broker bought
        all_days = sorted(df["tradeDate"].unique())
        streak = 0
        for d in reversed(all_days):
            if d in daily.index:
                streak += 1
            else:
                break
        consecutive = streak

    # score
    score = 0
    if num_accum > num_dist:
        score += 6
    if num_accum >= 3:
        score += 4
    if top2_share >= 0.4:
        score += 4
    if consecutive >= 3:
        score += 4
    if total_net_qty != 0:
        score += 2  # activity present
    # repeated buying
    if len(sessions) > 0 and sessions.max() >= 3:
        score += 5
    score = min(25, score)

    return {
        "available": True,
        "score": score,
        "max": 25,
        "data_status": "AVAILABLE",
        "num_accumulating_brokers": num_accum,
        "num_distributing_brokers": num_dist,
        "top_accumulating_broker": top_broker,
        "top_broker_consecutive_sessions": consecutive,
        "top2_buy_share": top2_share,
        "total_net_qty": total_net_qty,
        "lookback_days": lookback_days,
        "start_date": str(start_date),
        "end_date": str(end_date),
    }
