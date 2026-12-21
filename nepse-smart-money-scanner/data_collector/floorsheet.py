"""Floorsheet adapter reading from local SQLite (darisir.db)."""
from __future__ import annotations

import sqlite3
from typing import Optional

import pandas as pd

from config.settings import FLOORSHEET_DB


def _connect():
    return sqlite3.connect(FLOORSHEET_DB)


def load_floorsheet(start_date: Optional[str] = None, end_date: Optional[str] = None, symbol: Optional[str] = None) -> pd.DataFrame:
    conn = _connect()
    q = "SELECT tradeDate, stockSymbol, securityName, buyerMemberId, sellerMemberId, contractQuantity, contractAmount FROM floorsheet_trades WHERE 1=1"
    params = []
    if start_date:
        q += " AND tradeDate >= ?"
        params.append(start_date)
    if end_date:
        q += " AND tradeDate <= ?"
        params.append(end_date)
    if symbol:
        q += " AND stockSymbol = ?"
        params.append(symbol.upper())
    df = pd.read_sql_query(q, conn, params=params)
    conn.close()
    if df.empty:
        return df
    df["tradeDate"] = pd.to_datetime(df["tradeDate"])
    df["rate"] = df["contractAmount"] / df["contractQuantity"].replace(0, pd.NA)
    df["contractQuantity"] = pd.to_numeric(df["contractQuantity"], errors="coerce")
    df["contractAmount"] = pd.to_numeric(df["contractAmount"], errors="coerce")
    return df


def available_trade_dates() -> list[str]:
    conn = _connect()
    rows = conn.execute("SELECT DISTINCT tradeDate FROM floorsheet_trades ORDER BY tradeDate").fetchall()
    conn.close()
    return [r[0] for r in rows]
