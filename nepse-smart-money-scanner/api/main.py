"""FastAPI backend for NEPSE Smart Money Scanner."""
from __future__ import annotations

import os
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE))

from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware

from scanner.ranking_engine import scan_all, scan_symbol
from backtesting.backtest_engine import backtest
from data_collector.price_history import available_symbols

app = FastAPI(title="NEPSE Smart Money Scanner Pro")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/scan")
def scan(top_n: int = Query(20), symbols: str = Query(None)):
    syms = symbols.split(",") if symbols else None
    res = scan_all(syms, top_n)
    return {"count": len(res), "top": res}


@app.get("/stock/{symbol}")
def stock(symbol: str):
    return scan_symbol(symbol.upper())


@app.get("/backtest")
def run_backtest(start: str, end: str, hold_days: int = 10, symbols: str = None):
    syms = symbols.split(",") if symbols else None
    if syms is None:
        syms = [s for s in available_symbols() if s not in ("NEPSE",) and not s.isdigit()][:50]
    return backtest(syms, start, end, hold_days)


@app.get("/symbols")
def symbols():
    return {"symbols": available_symbols()}
