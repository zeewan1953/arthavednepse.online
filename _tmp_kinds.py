import sqlite3
con=sqlite3.connect("data/chart.db")
print(con.execute("SELECT kind, listed, COUNT(*) FROM symbols GROUP BY kind, listed").fetchall())
print(con.execute("SELECT instrument_type, COUNT(*) FROM symbols GROUP BY instrument_type").fetchall())
print(con.execute("SELECT kind, symbol FROM symbols WHERE kind!='stock' LIMIT 20").fetchall())
con.close()
con=sqlite3.connect("data/historical_market.db")
print("hist distinct:", con.execute("SELECT COUNT(DISTINCT symbol) FROM symbols").fetchone())
# check historical_ohlcv cols/latest
print([r[1] for r in con.execute("PRAGMA table_info(historical_ohlcv)")])
try:
    print(con.execute("SELECT MAX(trade_date) FROM historical_ohlcv").fetchone())
except Exception as e:
    print(e)
con.close()
