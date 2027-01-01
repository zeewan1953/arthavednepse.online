-- APP DB indexes (arthavednepse-production)
CREATE INDEX IF NOT EXISTS idx_stock_daily_tradeDate ON stock_daily_ohlcv(tradeDate);
CREATE INDEX IF NOT EXISTS idx_stock_daily_symbol_date ON stock_daily_ohlcv(symbol, tradeDate);
CREATE INDEX IF NOT EXISTS idx_stock_sector_symbol ON stock_sector_mapping(symbol);
CREATE INDEX IF NOT EXISTS idx_index_daily_tradeDate ON index_daily(tradeDate);
CREATE INDEX IF NOT EXISTS idx_index_daily_name_date ON index_daily(indexName, tradeDate);
