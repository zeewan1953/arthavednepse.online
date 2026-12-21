-- Additive data-layer schema (fundamental + broker sync).
-- All tables are append-only or keyed upserts. No source table is modified.
-- Apply to a separate research/ops DB, not chart.db or historical_market.db.

CREATE TABLE IF NOT EXISTS data_layer_asset (
  symbol TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  sector TEXT,
  instrument_type TEXT,
  circuit_limit_pct REAL,
  listed_at TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS data_layer_fundamental_snapshot (
  source TEXT NOT NULL,
  symbol TEXT NOT NULL,
  as_of TEXT NOT NULL,
  eps REAL,
  pe_ratio REAL,
  pbv REAL,
  roe REAL,
  book_value REAL,
  dividend_pct REAL,
  paid_up_capital REAL,
  market_cap REAL,
  shares_outstanding REAL,
  debt_equity REAL,
  checksum TEXT NOT NULL,
  ingested_at INTEGER NOT NULL,
  PRIMARY KEY (source, symbol, as_of)
);

CREATE TABLE IF NOT EXISTS data_layer_broker_holding_snapshot (
  source TEXT NOT NULL,
  symbol TEXT NOT NULL,
  broker_code TEXT NOT NULL,
  as_of TEXT NOT NULL,
  buy_qty REAL,
  sell_qty REAL,
  net_qty REAL,
  buy_amount REAL,
  sell_amount REAL,
  net_amount REAL,
  checksum TEXT NOT NULL,
  ingested_at INTEGER NOT NULL,
  PRIMARY KEY (source, symbol, broker_code, as_of)
);

CREATE TABLE IF NOT EXISTS data_layer_floorsheet_snapshot (
  source TEXT NOT NULL,
  trade_date TEXT NOT NULL,
  contract_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  buyer_broker TEXT,
  seller_broker TEXT,
  quantity REAL,
  rate REAL,
  amount REAL,
  checksum TEXT NOT NULL,
  ingested_at INTEGER NOT NULL,
  PRIMARY KEY (source, trade_date, contract_id)
);

CREATE TABLE IF NOT EXISTS data_layer_portfolio_snapshot (
  source TEXT NOT NULL,
  account_hash TEXT NOT NULL,
  symbol TEXT NOT NULL,
  as_of TEXT NOT NULL,
  quantity REAL,
  wacc REAL,
  market_value REAL,
  unrealized_pnl REAL,
  checksum TEXT NOT NULL,
  ingested_at INTEGER NOT NULL,
  PRIMARY KEY (source, account_hash, symbol, as_of)
);

CREATE TABLE IF NOT EXISTS data_layer_ingest_log (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  entity TEXT NOT NULL,
  as_of TEXT NOT NULL,
  status TEXT NOT NULL,
  rows_in INTEGER NOT NULL DEFAULT 0,
  rows_changed INTEGER NOT NULL DEFAULT 0,
  checksum TEXT,
  detail TEXT,
  started_at INTEGER NOT NULL,
  finished_at INTEGER
);

CREATE TABLE IF NOT EXISTS data_layer_healing_event (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  entity TEXT NOT NULL,
  status TEXT NOT NULL,
  category TEXT NOT NULL,
  retry_allowed INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL,
  observed_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS data_layer_bus_event (
  id TEXT PRIMARY KEY,
  topic TEXT NOT NULL,
  entity TEXT NOT NULL,
  as_of TEXT NOT NULL,
  checksum TEXT NOT NULL,
  payload TEXT NOT NULL,
  emitted_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_dl_fund_symbol ON data_layer_fundamental_snapshot(symbol, as_of DESC);
CREATE INDEX IF NOT EXISTS idx_dl_holding_symbol ON data_layer_broker_holding_snapshot(symbol, as_of DESC);
CREATE INDEX IF NOT EXISTS idx_dl_bus_topic ON data_layer_bus_event(topic, emitted_at DESC);
