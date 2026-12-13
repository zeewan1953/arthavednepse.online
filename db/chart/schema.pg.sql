-- Chart data schema (PostgreSQL / Neon).
-- This database holds chart data only. The app's SQLite database is not touched.
-- Safe to run more than once: every object uses IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS symbols (
  symbol           TEXT PRIMARY KEY,
  name             TEXT NOT NULL,
  sector           TEXT,
  kind             TEXT NOT NULL CHECK (kind IN ('stock','index','sector_index','mutual_fund','debenture')),
  listed           BOOLEAN NOT NULL DEFAULT TRUE,
  instrument_type  TEXT,
  provider_id      INTEGER,
  first_trade      DATE,
  last_seen        DATE,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_symbols_kind ON symbols (kind, listed);
CREATE INDEX IF NOT EXISTS idx_symbols_kind_listed ON symbols (kind, listed, symbol);

CREATE TABLE IF NOT EXISTS ohlcv_daily (
  symbol      TEXT NOT NULL REFERENCES symbols(symbol),
  trade_date  DATE NOT NULL,
  open        NUMERIC(14,2),
  high        NUMERIC(14,2),
  low         NUMERIC(14,2),
  close       NUMERIC(14,2),
  prev_close  NUMERIC(14,2),
  volume      BIGINT,
  turnover    NUMERIC(20,2),
  trades      INTEGER,
  source      TEXT NOT NULL,
  fetched_at  TIMESTAMPTZ NOT NULL,
  status      TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok','flagged','quarantined')),
  PRIMARY KEY (symbol, trade_date)
);
CREATE INDEX IF NOT EXISTS idx_ohlcv_daily_date ON ohlcv_daily (trade_date);
CREATE INDEX IF NOT EXISTS idx_ohlcv_daily_status ON ohlcv_daily (status);
CREATE INDEX IF NOT EXISTS idx_ohlcv_daily_symbol_date ON ohlcv_daily (symbol, trade_date DESC);

CREATE TABLE IF NOT EXISTS ohlcv_intraday (
  symbol      TEXT NOT NULL REFERENCES symbols(symbol),
  ts          TIMESTAMPTZ NOT NULL,
  resolution  TEXT NOT NULL,
  open        NUMERIC(14,2),
  high        NUMERIC(14,2),
  low         NUMERIC(14,2),
  close       NUMERIC(14,2),
  volume      BIGINT,
  source      TEXT NOT NULL,
  fetched_at  TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (symbol, resolution, ts)
);

CREATE TABLE IF NOT EXISTS live_ticks (
  symbol      TEXT NOT NULL,
  ts          TIMESTAMPTZ NOT NULL,
  ltp         NUMERIC(14,2),
  day_open    NUMERIC(14,2),
  day_high    NUMERIC(14,2),
  day_low     NUMERIC(14,2),
  volume      BIGINT,
  turnover    NUMERIC(20,2),
  source      TEXT NOT NULL,
  PRIMARY KEY (symbol, ts)
);
CREATE INDEX IF NOT EXISTS idx_live_ticks_ts ON live_ticks (ts);

CREATE TABLE IF NOT EXISTS corporate_actions (
  id              BIGSERIAL PRIMARY KEY,
  symbol          TEXT NOT NULL REFERENCES symbols(symbol),
  ex_date         DATE NOT NULL,
  action          TEXT NOT NULL CHECK (action IN ('bonus','right','cash_dividend','split')),
  ratio_pct       NUMERIC(10,4),
  right_price     NUMERIC(14,2),
  cash_per_share  NUMERIC(14,4),
  factor          NUMERIC(18,10) NOT NULL,
  factor_basis    TEXT NOT NULL CHECK (factor_basis IN ('exchange_prev_close','formula')),
  source          TEXT NOT NULL,
  fetched_at      TIMESTAMPTZ NOT NULL,
  UNIQUE (symbol, ex_date, action)
);

CREATE TABLE IF NOT EXISTS market_calendar (
  trade_date      DATE PRIMARY KEY,
  is_trading_day  BOOLEAN NOT NULL,
  note            TEXT,
  source          TEXT NOT NULL,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS data_quality (
  id          BIGSERIAL PRIMARY KEY,
  run_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  symbol      TEXT,
  trade_date  DATE,
  check_name  TEXT NOT NULL,
  severity    TEXT NOT NULL CHECK (severity IN ('info','warn','error')),
  detail      JSONB
);
CREATE INDEX IF NOT EXISTS idx_data_quality_run ON data_quality (run_at);
CREATE INDEX IF NOT EXISTS idx_data_quality_symbol ON data_quality (symbol, trade_date);

CREATE TABLE IF NOT EXISTS job_runs (
  id           BIGSERIAL PRIMARY KEY,
  job_name     TEXT NOT NULL,
  started_at   TIMESTAMPTZ NOT NULL,
  finished_at  TIMESTAMPTZ,
  status       TEXT NOT NULL CHECK (status IN ('running','ok','failed')),
  rows_written BIGINT DEFAULT 0,
  detail       JSONB
);
CREATE INDEX IF NOT EXISTS idx_job_runs_name ON job_runs (job_name, started_at);

CREATE TABLE IF NOT EXISTS user_chart_layouts (
  id          BIGSERIAL PRIMARY KEY,
  user_id     BIGINT NOT NULL,
  name        TEXT NOT NULL,
  symbol      TEXT,
  resolution  TEXT,
  content     JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);

-- Raw source payloads, kept for audit and for rebuilding if a source changes.
CREATE TABLE IF NOT EXISTS source_snapshots (
  id            BIGSERIAL PRIMARY KEY,
  source        TEXT NOT NULL,
  endpoint      TEXT NOT NULL,
  fetched_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  rows          BIGINT NOT NULL,
  payload_hash  TEXT NOT NULL,
  payload       JSONB NOT NULL,
  UNIQUE (source, endpoint, payload_hash)
);
CREATE INDEX IF NOT EXISTS idx_source_snapshots_time ON source_snapshots (source, fetched_at);

CREATE TABLE IF NOT EXISTS chart_watchlist (
  user_id   BIGINT NOT NULL,
  symbol    TEXT NOT NULL,
  added_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, symbol)
);
