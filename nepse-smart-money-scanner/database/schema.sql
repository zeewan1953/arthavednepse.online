-- NEPSE Smart Money Scanner Pro - database schema (SQLite compatible)
-- Price history and floorsheet are sourced from existing databases.
-- This schema adds scan result persistence.

CREATE TABLE IF NOT EXISTS scan_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_at TEXT NOT NULL,
    top_n INTEGER NOT NULL,
    symbols_scanned INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS scan_scores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id INTEGER NOT NULL,
    symbol TEXT NOT NULL,
    score REAL NOT NULL,
    signal TEXT NOT NULL,
    last_close REAL,
    daily_change_pct REAL,
    entry REAL,
    stop_loss REAL,
    target1 REAL,
    target2 REAL,
    target3 REAL,
    risk_reward REAL,
    atr REAL,
    FOREIGN KEY (run_id) REFERENCES scan_runs (id)
);

CREATE TABLE IF NOT EXISTS backtest_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_at TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    trades INTEGER,
    win_rate REAL,
    avg_return REAL,
    profit_factor REAL,
    max_drawdown REAL
);
"""