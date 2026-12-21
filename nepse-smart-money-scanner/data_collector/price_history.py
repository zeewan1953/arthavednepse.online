"""Price history adapter reading from local SQLite (historical_market.db)."""
from __future__ import annotations

import sqlite3
from typing import Optional

import pandas as pd

from config.settings import PRICE_DB


def _connect():
    return sqlite3.connect(PRICE_DB)


def load_symbols() -> pd.DataFrame:
    conn = _connect()
    df = pd.read_sql_query("SELECT symbol, name, type FROM symbols", conn)
    conn.close()
    return df


def load_price_history(symbol: str, start: Optional[str] = None, end: Optional[str] = None) -> pd.DataFrame:
    """Return OHLCV dataframe for a symbol sorted by date ascending."""
    conn = _connect()
    q = "SELECT symbol, date, open, high, low, close, volume, turnover, transactions FROM historical_ohlcv WHERE symbol = ?"
    params = [symbol]
    if start:
        q += " AND date >= ?"
        params.append(start)
    if end:
        q += " AND date <= ?"
        params.append(end)
    q += " ORDER BY date ASC"
    df = pd.read_sql_query(q, conn, params=params)
    conn.close()
    if df.empty:
        return df
    df["date"] = pd.to_datetime(df["date"])
    for c in ["open", "high", "low", "close", "volume", "turnover"]:
        df[c] = pd.to_numeric(df[c], errors="coerce")
    return df


def load_index_history(symbol: str = "NEPSE", start: Optional[str] = None, end: Optional[str] = None) -> pd.DataFrame:
    return load_price_history(symbol, start, end)


def load_all_symbols_prices(symbols: list[str], start: Optional[str] = None, end: Optional[str] = None) -> dict[str, pd.DataFrame]:
    return {s: load_price_history(s, start, end) for s in symbols}


def available_symbols() -> list[str]:
    conn = _connect()
    rows = conn.execute("SELECT DISTINCT symbol FROM historical_ohlcv").fetchall()
    conn.close()
    return [r[0] for r in rows]
