-- CHART DB indexes (arthavednepse-chart-production)
CREATE INDEX IF NOT EXISTS idx_ohlcv_symbol_date ON ohlcv_daily(symbol, trade_date);
CREATE INDEX IF NOT EXISTS idx_ohlcv_date ON ohlcv_daily(trade_date);
CREATE INDEX IF NOT EXISTS idx_ohlcv_symbol ON ohlcv_daily(symbol);
CREATE INDEX IF NOT EXISTS idx_symbols_kind_listed ON symbols(kind, listed);
