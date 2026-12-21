"""Data availability checks."""
from __future__ import annotations

from dataclasses import dataclass

import pandas as pd

from .price_history import load_price_history, available_symbols
from .floorsheet import load_floorsheet, available_trade_dates


@dataclass
class DataStatus:
    price_available: bool
    price_rows: int
    floorsheet_available: bool
    floorsheet_rows: int
    index_available: bool
    messages: list[str]


def validate_symbol(symbol: str, min_rows: int = 60) -> DataStatus:
    msgs = []
    pdf = load_price_history(symbol)
    price_ok = len(pdf) >= min_rows
    if not price_ok:
        msgs.append(f"Price history has only {len(pdf)} rows (need {min_rows}).")
    idf = load_price_history("NEPSE")
    index_ok = not idf.empty
    if not index_ok:
        msgs.append("NEPSE index history unavailable.")
    # floorsheet: any rows for symbol
    fdf = load_floorsheet(symbol=symbol)
    fs_ok = not fdf.empty
    if not fs_ok:
        msgs.append("Floorsheet data unavailable for this symbol (DATA UNAVAILABLE).")
    return DataStatus(price_ok, len(pdf), fs_ok, len(fdf), index_ok, msgs)
