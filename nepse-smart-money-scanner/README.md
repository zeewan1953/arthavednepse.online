# NEPSE Smart Money Scanner Pro

Scans NEPSE market data from local SQLite databases, ranks stocks by a 100-point Smart Money score, and provides a dashboard and API.

## Data sources
- Price history: `../data/historical_market.db` (table `historical_ohlcv`, index symbol `NEPSE`).
- Floorsheet: `../data/darisir.db` (table `floorsheet_trades`).

Override paths with env vars `PRICE_DB` and `FLOORSHEET_DB`.

## Install
```
cd nepse-smart-money-scanner
python -m pip install -r requirements.txt
```

## Run tests
```
python -m pytest -q
```

## Run API
```
python -m uvicorn api.main:app --host 127.0.0.1 --port 8000
```
Endpoints: `/health`, `/scan`, `/stock/{symbol}`, `/backtest`, `/symbols`.

## Run dashboard
```
streamlit run dashboard/app.py
```

## Backtesting
```
curl "http://127.0.0.1:8000/backtest?start=2026-01-01&end=2026-12-01"
```

## Notes
- Broker accumulation is marked `DATA UNAVAILABLE` when no floorsheet rows exist for a symbol; score weights redistribute among available indicators.
- EMA 200 is not an absolute buy blocker.
- No guaranteed accuracy claims.
"""