"""Application settings loaded from environment variables."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent.parent
PRICE_DB = os.getenv("PRICE_DB", str(BASE_DIR.parent / "data" / "historical_market.db"))
FLOORSHEET_DB = os.getenv("FLOORSHEET_DB", str(BASE_DIR.parent / "data" / "darisir.db"))
POSTGRES_URL = os.getenv("DATABASE_URL", "postgresql+psycopg2://nepse_user:nepse_pass@localhost:5432/nepse_db")

# Scoring weights (must sum to 100)
WEIGHTS = {
    "relative_strength": 25,
    "broker_accumulation": 25,
    "trend": 20,
    "fibonacci": 15,
    "volume_obv": 10,
    "price_action": 5,
}

# Signal thresholds (configurable)
SIGNAL_THRESHOLDS = {
    "strong_buy": 75,
    "buy": 60,
    "early_buy": 50,
    "watch": 35,
}

# Lookback windows (trading days)
RS_WINDOWS = {"1m": 21, "3m": 63, "6m": 126}
TREND_LOOKBACK = 200
FIB_LOOKBACK = 60
VOL_LOOKBACK = 20
BROKER_LOOKBACK_DAYS = 20

TOP_N = 20

# Risk defaults
RISK_PER_TRADE_PCT = 1.0  # % of capital
ATR_PERIOD = 14
ATR_MULTIPLIER_SL = 1.5
