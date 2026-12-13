"""Add missing query indexes (idempotent) and verify query plans + timing.

Run: python3 scripts/add-perf-indexes.py
Safe: CREATE INDEX IF NOT EXISTS only; no data rows are changed.
"""
import sqlite3
import time

INDEXES = {
    "data/darisir.db": [
        # broker-wise history lookup: WHERE brokerCode=? ORDER BY tradeDate DESC
        # (was: full SCAN via tradeDate-first autoindex)
        "CREATE INDEX IF NOT EXISTS idx_mero_broker_date ON merolagani_broker_daily(brokerCode, tradeDate DESC)",
        # DISTINCT tradeDate ... ORDER BY tradeDate DESC (date authority reads)
        "CREATE INDEX IF NOT EXISTS idx_bda_date ON broker_daily_agg(tradeDate DESC)",
    ],
    "data/chart.db": [
        # symbol history ORDER BY trade_date DESC (chart getDailyBars)
        "CREATE INDEX IF NOT EXISTS idx_ohlcv_daily_symbol_date ON ohlcv_daily(symbol, trade_date DESC)",
        # listed universe filter kind+listed (market-all)
        "CREATE INDEX IF NOT EXISTS idx_symbols_kind_listed ON symbols(kind, listed, symbol)",
    ],
    "data/historical_market.db": [
        # symbol history ORDER BY date DESC (collection verification reads)
        "CREATE INDEX IF NOT EXISTS idx_hist_symbol_date ON historical_ohlcv(symbol, date DESC)",
    ],
    # This DB had ZERO secondary indexes; buyer/seller lookup was a ~800 ms
    # full scan of 496,775 rows.
    "data/broker_history.db": [
        "CREATE INDEX IF NOT EXISTS idx_bt_symbol_date ON broker_transactions(symbol, trade_date DESC)",
        "CREATE INDEX IF NOT EXISTS idx_bt_buyer ON broker_transactions(buyer_broker, trade_date DESC)",
        "CREATE INDEX IF NOT EXISTS idx_bt_seller ON broker_transactions(seller_broker, trade_date DESC)",
        "CREATE INDEX IF NOT EXISTS idx_bsa_broker_symbol_date ON broker_stock_activity(broker_code, symbol, trade_date DESC)",
        "CREATE INDEX IF NOT EXISTS idx_bsa_symbol_date ON broker_stock_activity(symbol, trade_date DESC)",
        "CREATE INDEX IF NOT EXISTS idx_bds_broker_date ON broker_daily_summary(broker_code, trade_date DESC)",
    ],
}

VERIFY = [
    ("data/darisir.db",
     "SELECT tradeDate FROM merolagani_broker_daily WHERE brokerCode='58' ORDER BY tradeDate DESC LIMIT 5"),
    ("data/darisir.db",
     "SELECT DISTINCT tradeDate FROM broker_daily_agg ORDER BY tradeDate DESC"),
    ("data/chart.db",
     "SELECT trade_date FROM ohlcv_daily WHERE symbol='HATHY' ORDER BY trade_date DESC LIMIT 50"),
    ("data/historical_market.db",
     "SELECT date FROM historical_ohlcv WHERE symbol='HATHY' ORDER BY date DESC LIMIT 50"),
    ("data/broker_history.db",
     "SELECT COUNT(*) FROM broker_transactions WHERE buyer_broker='58'"),
    ("data/broker_history.db",
     "SELECT symbol FROM broker_stock_activity WHERE broker_code='58' AND symbol='HATHY'"),
    ("data/broker_history.db",
     "SELECT trade_date FROM broker_daily_summary WHERE broker_code='58' ORDER BY trade_date DESC"),
]

for path, stmts in INDEXES.items():
    db = sqlite3.connect(path)
    for stmt in stmts:
        t0 = time.time()
        db.execute(stmt)
        db.commit()
        name = stmt.split("EXISTS ")[1].split(" ")[0]
        print(f"{path} {name}: {round((time.time() - t0) * 1000)} ms")
    db.close()

print("\n-- verify (plan + timing) --")
for path, sql in VERIFY:
    db = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    plan = "; ".join(str(r[-1]) for r in db.execute("EXPLAIN QUERY PLAN " + sql))
    t0 = time.time()
    rows = db.execute(sql).fetchall()
    ms = round((time.time() - t0) * 1000, 1)
    print(f"{path} [{ms} ms, {len(rows)} rows] {sql[:70]}")
    print(f"   plan: {plan[:200]}")
    db.close()
