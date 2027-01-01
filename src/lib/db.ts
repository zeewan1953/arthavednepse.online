import "server-only";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createClient } from "@libsql/client";
import type { InArgs } from "@libsql/client";
import { isNepseSessionMinute } from "@/lib/charting/intraday-calendar";
// ─── SQLite database (auth + OHLC market data) ────────────────────────────
const DB_DIR = process.env.VERCEL === "1" ? "/tmp" : path.join(process.cwd(), "data");
function getDbUrl(): string {
  if (process.env.VERCEL === "1") {
    const tmpDb = path.join("/tmp", "darisir.db");
    // Copy seed DB to /tmp on first cold start
    if (!fs.existsSync(tmpDb)) {
      const seedPath = path.join(process.cwd(), "seed", "darisir.db");
      const seedGz = path.join(process.cwd(), "seed", "darisir.db.gz");
      if (fs.existsSync(seedPath)) {
        fs.cpSync(seedPath, tmpDb);
      } else if (fs.existsSync(seedGz)) {
        const { gunzipSync } = require("node:zlib");
        fs.writeFileSync(tmpDb, gunzipSync(fs.readFileSync(seedGz)));
      }
    }
    return pathToFileURL(tmpDb).href;
  }
  if (!fs.existsSync(DB_DIR)) {
    fs.mkdirSync(DB_DIR, { recursive: true });
  }
  return pathToFileURL(path.join(DB_DIR, "darisir.db")).href;
}
// ─── Client: Turso (remote libsql) when configured, else local file ────────
// Set TURSO_DATABASE_URL (libsql://...) + TURSO_AUTH_TOKEN to use a shared
// remote DB that BOTH Vercel and GitHub Actions can read/write. Without them,
// fall back to the local SQLite file (dev / current behavior).
const PROD_APP_HOST = "nepali-bajar-zeewan1953.aws-ap-south-1.turso.io";

if (process.env.NODE_ENV !== "production" && process.env.TURSO_DATABASE_URL?.includes(PROD_APP_HOST)) {
  throw new Error(
    `[DB ISOLATION] TURSO_DATABASE_URL points to the PRODUCTION database in a non-production environment. ` +
    `Set a separate dev database URL or leave it empty to use local SQLite.`,
  );
}

const tursoUrl = process.env.TURSO_DATABASE_URL;
const tursoToken = process.env.TURSO_AUTH_TOKEN;

// ─── Startup diagnostic (no secrets) ─────────────────────────────────────
function dbClassification(url: string | undefined): string {
  if (!url) return "local-sqlite";
  if (url.includes(PROD_APP_HOST)) return "PRODUCTION";
  if (url.includes("dev") || url.includes("-dev")) return "development";
  return "unknown";
}

const nodeEnv = process.env.NODE_ENV || "development";
const dbType = tursoUrl ? "turso" : "local-sqlite";
const classification = dbClassification(tursoUrl);
console.log(`[DB] env=${nodeEnv} type=${dbType} classification=${classification}`);

// Hard fail: dev/test process must not use production DB
if (nodeEnv !== "production" && classification === "PRODUCTION") {
  throw new Error(
    `[DB ISOLATION] Development process is using PRODUCTION database. ` +
    `Set TURSO_DATABASE_URL to a dev database or leave empty for local SQLite.`,
  );
}

// Clear error when dev credentials are missing in development
if (nodeEnv !== "production" && !tursoUrl && !process.env.VERCEL) {
  console.warn(
    `[DB] No TURSO_DATABASE_URL set — using local SQLite file (data/darisir.db). ` +
    `This is acceptable for local dev but will not share data with other environments.`,
  );
}

// Cloudflare D1 (new production backend) wins when its binding exists; local
// dev, tests and the old Turso backend keep their previous behaviour.
let _d1Client: any = undefined;
function getD1ClientLazy() {
  if (_d1Client !== undefined) return _d1Client;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getD1Client } = require("@/lib/d1") as typeof import("@/lib/d1");
    _d1Client = getD1Client("DB");
  } catch (e) {
    console.error("[DB] getD1Client failed:", e);
    _d1Client = null;
  }
  return _d1Client;
}

// Lazy db: resolve D1 binding on first use (when request context is available)
let _dbInstance: any = null;
function resolveDb() {
  if (_dbInstance) return _dbInstance;
  const d1 = getD1ClientLazy();
  if (d1) { _dbInstance = d1; return _dbInstance; }
  // Fall back to turso/local
  if (tursoUrl) _dbInstance = createClient({ url: tursoUrl, authToken: tursoToken });
  else _dbInstance = createClient({ url: getDbUrl() });
  return _dbInstance;
}
import type { Client } from "@libsql/client";
export const db: Client = new Proxy({} as any, {
  get(_target, prop) {
    const instance = resolveDb();
    const val = instance[prop];
    if (typeof val === "function") return val.bind(instance);
    return val;
  },
});
type SqlArgs = InArgs;
// ─── Schema migrations ───────────────────────────────────────────────────
async function migrateSchema(): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      mobile TEXT,
      name TEXT,
      passwordHash TEXT NOT NULL,
      verified INTEGER NOT NULL DEFAULT 0,
      createdAt INTEGER NOT NULL
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      expiresAt INTEGER NOT NULL,
      createdAt INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  // Admin tables
  await db.execute(`
    CREATE TABLE IF NOT EXISTS admin_users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      passwordHash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'owner',
      createdAt INTEGER NOT NULL,
      lastLogin INTEGER
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS admin_sessions (
      token TEXT PRIMARY KEY,
      adminId TEXT NOT NULL,
      expiresAt INTEGER NOT NULL,
      createdAt INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (adminId) REFERENCES admin_users(id) ON DELETE CASCADE
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS user_permissions (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      featureKey TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      updatedAt INTEGER NOT NULL,
      UNIQUE(userId, featureKey)
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      timestamp INTEGER NOT NULL,
      actorId TEXT NOT NULL,
      actorRole TEXT NOT NULL,
      action TEXT NOT NULL,
      module TEXT NOT NULL,
      targetUserId TEXT,
      details TEXT,
      ip TEXT,
      success INTEGER NOT NULL DEFAULT 1
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS feature_flags (
      key TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      updatedAt INTEGER NOT NULL,
      updatedBy TEXT
    )
  `);
  // Add createdAt column to sessions if missing
  try {
    await db.execute("ALTER TABLE sessions ADD COLUMN createdAt INTEGER DEFAULT 0");
  } catch {
    // already exists
  }
  // Profile fields live on the users row so every login path links to one profile.
  try {
    await db.execute("ALTER TABLE users ADD COLUMN profilePicture TEXT");
  } catch {
    // already exists
  }
  try {
    await db.execute("ALTER TABLE users ADD COLUMN uniqueId TEXT");
  } catch {
    // already exists
  }
  await db.execute(`
    CREATE TABLE IF NOT EXISTS otps (
      email TEXT NOT NULL,
      codeHash TEXT NOT NULL,
      purpose TEXT NOT NULL,
      expiresAt INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      createdAt INTEGER NOT NULL DEFAULT 0
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS live_ohlc (
      symbol TEXT PRIMARY KEY,
      openPrice REAL NOT NULL,
      highPrice REAL NOT NULL,
      lowPrice REAL NOT NULL,
      averageTradedPrice REAL NOT NULL,
      updatedAt INTEGER NOT NULL
    )
  `);
  // One live row per (symbol, source). Every feed upserts here, so the
  // dashboard can show either a single source channel or one merged view.
  // The primary key keeps duplicates out: the same symbol from the same
  // source is always the same row, overwritten in place.
  await db.execute(`
    CREATE TABLE IF NOT EXISTS market_live (
      symbol TEXT NOT NULL,
      source TEXT NOT NULL,
      ltp REAL,
      pct REAL,
      volume REAL,
      value REAL,
      open REAL,
      high REAL,
      low REAL,
      tradeDate TEXT,
      updatedAt INTEGER NOT NULL,
      PRIMARY KEY (symbol, source)
    )
  `);
  try {
    await db.execute("CREATE INDEX IF NOT EXISTS idx_market_live_source ON market_live(source, updatedAt DESC)");
  } catch { /* index may exist */ }
  // All NEPSE stocks for search
  await db.execute(`
    CREATE TABLE IF NOT EXISTS stocks (
      symbol TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      lastTradedPrice REAL NOT NULL DEFAULT 0,
      percentageChange REAL NOT NULL DEFAULT 0,
      totalTradeQuantity REAL NOT NULL DEFAULT 0,
      updatedAt INTEGER NOT NULL
    )
  `);
  // Floorsheet trades stored by date for historical querying
  await db.execute(`
    CREATE TABLE IF NOT EXISTS floorsheet_trades (
      tradeDate TEXT NOT NULL,
      stockSymbol TEXT NOT NULL,
      securityName TEXT NOT NULL,
      buyerMemberId TEXT NOT NULL,
      sellerMemberId TEXT NOT NULL,
      contractQuantity REAL NOT NULL,
      contractAmount REAL NOT NULL,
      tradeOrder INTEGER NOT NULL DEFAULT 0,
      syncedAt INTEGER NOT NULL
    )
  `);
  // Pre-computed daily broker-stock aggregation for fast rolling queries
  await db.execute(`
    CREATE TABLE IF NOT EXISTS broker_daily_agg (
      tradeDate TEXT NOT NULL,
      stockSymbol TEXT NOT NULL,
      brokerId TEXT NOT NULL,
      buyQty REAL NOT NULL DEFAULT 0,
      buyAmt REAL NOT NULL DEFAULT 0,
      sellQty REAL NOT NULL DEFAULT 0,
      sellAmt REAL NOT NULL DEFAULT 0,
      netQty REAL NOT NULL DEFAULT 0,
      netAmt REAL NOT NULL DEFAULT 0,
      PRIMARY KEY (tradeDate, stockSymbol, brokerId)
    )
  `);
  // Daily OHLCV for CMF/MFI calculations
  await db.execute(`
    CREATE TABLE IF NOT EXISTS stock_daily_ohlcv (
      tradeDate TEXT NOT NULL,
      symbol TEXT NOT NULL,
      open REAL NOT NULL DEFAULT 0,
      high REAL NOT NULL DEFAULT 0,
      low REAL NOT NULL DEFAULT 0,
      close REAL NOT NULL DEFAULT 0,
      volume REAL NOT NULL DEFAULT 0,
      value REAL NOT NULL DEFAULT 0,
      PRIMARY KEY (tradeDate, symbol)
    )
  `);
  await db.execute("CREATE TABLE IF NOT EXISTS ohlcv_quarantine (run_id TEXT NOT NULL, symbol TEXT NOT NULL, tradeDate TEXT NOT NULL, open REAL, high REAL, low REAL, close REAL, volume REAL, value REAL, reason_codes TEXT NOT NULL, PRIMARY KEY (run_id, symbol, tradeDate))");
  await db.execute("CREATE TABLE IF NOT EXISTS ohlcv_cleaned (symbol TEXT NOT NULL, tradeDate TEXT NOT NULL, open REAL, high REAL, low REAL, close REAL, volume REAL, value REAL, PRIMARY KEY (symbol, tradeDate))");
  // Real daily closes of the NEPSE index and its sub-indices
  await db.execute(`
    CREATE TABLE IF NOT EXISTS index_daily (
      indexName TEXT NOT NULL,
      tradeDate TEXT NOT NULL,
      open REAL NOT NULL DEFAULT 0,
      high REAL NOT NULL DEFAULT 0,
      low REAL NOT NULL DEFAULT 0,
      close REAL NOT NULL DEFAULT 0,
      change REAL NOT NULL DEFAULT 0,
      perChange REAL NOT NULL DEFAULT 0,
      volume REAL NOT NULL DEFAULT 0,
      PRIMARY KEY (indexName, tradeDate)
    )
  `);
  // Intraday 1-minute OHLCV candles for TradingView charts
  await db.execute(`
    CREATE TABLE IF NOT EXISTS intraday_candles (
      symbol TEXT NOT NULL,
      ts INTEGER NOT NULL,
      open REAL NOT NULL DEFAULT 0,
      high REAL NOT NULL DEFAULT 0,
      low REAL NOT NULL DEFAULT 0,
      close REAL NOT NULL DEFAULT 0,
      volume REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'forming',
      PRIMARY KEY (symbol, ts)
    )
  `);
  // Add status column if missing (migration for existing tables)
  try { await db.execute("ALTER TABLE intraday_candles ADD COLUMN status TEXT NOT NULL DEFAULT 'forming'"); } catch { /* already exists */ }
  // Add status column for finalized/provisional tracking
  try {
    await db.execute("ALTER TABLE broker_daily_agg ADD COLUMN status TEXT NOT NULL DEFAULT 'provisional'");
  } catch {
    // already exists
  }
  try {
    await db.execute("ALTER TABLE broker_daily_agg ADD COLUMN finalizedAt INTEGER");
  } catch {
    // already exists
  }
  // Broker daily summary (per spec: broker-wise buy/sell/holding)
  await db.execute(`
    CREATE TABLE IF NOT EXISTS broker_daily_summary (
      tradeDate TEXT NOT NULL,
      symbol TEXT NOT NULL,
      brokerCode TEXT NOT NULL,
      buyQty REAL NOT NULL DEFAULT 0,
      sellQty REAL NOT NULL DEFAULT 0,
      netQty REAL NOT NULL DEFAULT 0,
      buyAmt REAL NOT NULL DEFAULT 0,
      sellAmt REAL NOT NULL DEFAULT 0,
      buyContracts INTEGER NOT NULL DEFAULT 0,
      sellContracts INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'provisional',
      finalizedAt INTEGER,
      PRIMARY KEY (tradeDate, symbol, brokerCode)
    )
  `);
  // Indexes for fast floorsheet queries
  try {
    await db.execute("CREATE INDEX IF NOT EXISTS idx_fs_date ON floorsheet_trades(tradeDate)");
    await db.execute("CREATE INDEX IF NOT EXISTS idx_fs_buyer ON floorsheet_trades(tradeDate, buyerMemberId)");
    await db.execute("CREATE INDEX IF NOT EXISTS idx_fs_seller ON floorsheet_trades(tradeDate, sellerMemberId)");
    await db.execute("CREATE INDEX IF NOT EXISTS idx_fs_stock ON floorsheet_trades(tradeDate, stockSymbol)");
    await db.execute("CREATE INDEX IF NOT EXISTS idx_fs_order ON floorsheet_trades(tradeDate, stockSymbol, tradeOrder)");
    await db.execute("CREATE INDEX IF NOT EXISTS idx_bda_symbol ON broker_daily_agg(stockSymbol, tradeDate)");
    await db.execute("CREATE INDEX IF NOT EXISTS idx_bda_broker ON broker_daily_agg(tradeDate, brokerId)");
    await db.execute("CREATE INDEX IF NOT EXISTS idx_ohlcv_symbol ON stock_daily_ohlcv(symbol, tradeDate)");
    await db.execute("CREATE INDEX IF NOT EXISTS idx_intraday_symbol_ts ON intraday_candles(symbol, ts)");
    // Perf: date-authority reads (SELECT DISTINCT tradeDate ... DESC) and
    // broker-first lookups (WHERE brokerCode=? ORDER BY tradeDate DESC).
    await db.execute("CREATE INDEX IF NOT EXISTS idx_bda_date ON broker_daily_agg(tradeDate DESC)");
    await db.execute("CREATE INDEX IF NOT EXISTS idx_bda_broker_date ON broker_daily_agg(brokerId, tradeDate DESC)");
    await db.execute("CREATE INDEX IF NOT EXISTS idx_mero_date ON merolagani_broker_daily(tradeDate DESC)");
    await db.execute("CREATE INDEX IF NOT EXISTS idx_mero_broker_date ON merolagani_broker_daily(brokerCode, tradeDate DESC)");
  } catch { /* indexes may already exist */ }
  // MeroLagani daily broker summary (REAL data from MeroLagani API)
  // Saved at 3:30 PM daily after market close
  await db.execute(`
    CREATE TABLE IF NOT EXISTS merolagani_broker_daily (
      tradeDate TEXT NOT NULL,
      brokerCode TEXT NOT NULL,
      brokerName TEXT NOT NULL,
      purchaseAmt REAL NOT NULL DEFAULT 0,
      sellAmt REAL NOT NULL DEFAULT 0,
      netAmt REAL NOT NULL DEFAULT 0,
      totalAmt REAL NOT NULL DEFAULT 0,
      savedAt INTEGER NOT NULL,
      PRIMARY KEY (tradeDate, brokerCode)
    )
  `);
  // Pipeline run log — prevents duplicate daily broker scrapes
  await db.execute(`
    CREATE TABLE IF NOT EXISTS pipeline_run_log (
      run_date TEXT PRIMARY KEY,
      pipeline TEXT NOT NULL DEFAULT 'broker_ingest',
      status TEXT NOT NULL,
      rows_written INTEGER NOT NULL DEFAULT 0,
      started_at INTEGER NOT NULL,
      completed_at INTEGER
    )
  `);
  // Broker flow analytics cache — stores computed JSON per date+section
  await db.execute(`
    CREATE TABLE IF NOT EXISTS broker_flow_cache (
      date TEXT NOT NULL,
      section TEXT NOT NULL,
      payload TEXT NOT NULL,
      savedAt INTEGER NOT NULL,
      PRIMARY KEY (date, section)
    )
  `);
  // Accumulation & Distribution daily decisions (snapshot-based, append-only).
  // Identity: (symbol, dataset, tradeDate, snapshotHash, analysisVersion).
  // Reprocessing the same snapshot updates nothing (INSERT OR IGNORE).
  await db.execute(`
    CREATE TABLE IF NOT EXISTS accumulation_daily_decision (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      symbol TEXT NOT NULL,
      dataset TEXT NOT NULL,
      tradeDate TEXT NOT NULL,
      snapshotHash TEXT NOT NULL,
      analysisVersion TEXT NOT NULL,
      direction TEXT NOT NULL,
      score INTEGER NOT NULL DEFAULT 0,
      confidence INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      grossBuyQty REAL,
      grossSellQty REAL,
      netQty REAL,
      persistenceDays INTEGER NOT NULL DEFAULT 0,
      confirmations INTEGER NOT NULL DEFAULT 0,
      phaseStart TEXT,
      priceConfirm TEXT,
      volumeConfirm TEXT,
      sectorConfirm TEXT,
      marketConfirm TEXT,
      decision TEXT NOT NULL,
      createdAt INTEGER NOT NULL,
      UNIQUE (symbol, dataset, tradeDate, snapshotHash, analysisVersion)
    )
  `);
  try {
    await db.execute("CREATE INDEX IF NOT EXISTS idx_acc_dec_symbol ON accumulation_daily_decision(symbol, tradeDate DESC)");
  } catch { /* index may exist */ }
  // Source-quality guard for broker_daily_agg: floorsheet identity says
  // total buyQty must equal total sellQty per stock-day. Rows stored by
  // other writers sometimes break this (e.g. buy-only rows). The engine
  // flags such sessions; this index only speeds detection.
  try {
    await db.execute("CREATE INDEX IF NOT EXISTS idx_bda_sym_date ON broker_daily_agg(stockSymbol, tradeDate)");
  } catch { /* index may exist */ }
  // Add createdAt column if missing
  try {
    await db.execute("ALTER TABLE otps ADD COLUMN createdAt INTEGER DEFAULT 0");
  } catch {
    // already exists
  }
  // Pending signup payload (JSON) stored until the OTP is verified.
  try {
    await db.execute("ALTER TABLE otps ADD COLUMN payload TEXT");
  } catch {
    // already exists
  }
  // A user can have a login code and a reset code at the same time, so the
  // unique key must include purpose. Drop the old email-only index.
  try {
    await db.execute("DROP INDEX IF EXISTS idx_otps_email");
    await db.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_otps_email_purpose ON otps(email, purpose)");
  } catch {
    // index may already exist or table was created differently
  }
  // ─── Paper Trading Tables ────────────────────────────────────────────
  await db.execute(`
    CREATE TABLE IF NOT EXISTS paper_trading_account (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL DEFAULT 'default',
      cash_balance REAL NOT NULL DEFAULT 1000000.00,
      starting_balance REAL NOT NULL DEFAULT 1000000.00,
      created_at INTEGER NOT NULL,
      reset_count INTEGER NOT NULL DEFAULT 0,
      last_reset_at INTEGER
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS paper_order (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL REFERENCES paper_trading_account(id),
      symbol TEXT NOT NULL,
      side TEXT NOT NULL CHECK (side IN ('BUY','SELL')),
      limit_price REAL NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      status TEXT NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING','FILLED','EXPIRED','CANCELLED')),
      placed_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      filled_at INTEGER,
      filled_price REAL
    )
  `);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_paper_order_pending ON paper_order (status, symbol) WHERE status = 'PENDING'`);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS paper_holding (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL REFERENCES paper_trading_account(id),
      symbol TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      avg_buy_price REAL NOT NULL,
      UNIQUE (account_id, symbol)
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS paper_trade_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL REFERENCES paper_trading_account(id),
      symbol TEXT NOT NULL,
      side TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      price REAL NOT NULL,
      realized_pnl REAL,
      fees REAL NOT NULL DEFAULT 0,
      executed_at INTEGER NOT NULL
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS paper_equity_snapshot (
      date TEXT NOT NULL,
      account_id INTEGER NOT NULL REFERENCES paper_trading_account(id),
      total_equity REAL NOT NULL,
      PRIMARY KEY (date, account_id)
    )
  `);
  // Add fees column to paper_trade_history if missing
  try {
    await db.execute("ALTER TABLE paper_trade_history ADD COLUMN fees REAL NOT NULL DEFAULT 0");
  } catch {}
  // Add hash + buy/sell qty columns to merolagani_broker_daily for change detection
  try {
    await db.execute("ALTER TABLE merolagani_broker_daily ADD COLUMN hash TEXT");
  } catch { /* already exists */ }
  try {
    await db.execute("ALTER TABLE merolagani_broker_daily ADD COLUMN buyQty REAL DEFAULT 0");
  } catch { /* already exists */ }
  try {
    await db.execute("ALTER TABLE merolagani_broker_daily ADD COLUMN sellQty REAL DEFAULT 0");
  } catch { /* already exists */ }
  // Sync logs — records every collection run for monitoring/debugging
  await db.execute(`
    CREATE TABLE IF NOT EXISTS sync_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts INTEGER NOT NULL,
      attempt INTEGER NOT NULL DEFAULT 1,
      phase TEXT NOT NULL,
      status TEXT NOT NULL,
      detail TEXT NOT NULL,
      broker_date TEXT,
      broker_count INTEGER DEFAULT 0,
      broker_action TEXT,
      floorsheet_date TEXT,
      floorsheet_trades INTEGER DEFAULT 0,
      floorsheet_action TEXT,
      duration_ms INTEGER DEFAULT 0,
      error TEXT
    )
  `);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_sync_logs_ts ON sync_logs(ts)`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_sync_logs_date ON sync_logs(broker_date)`);
  // Error logs — permanent failure records
  await db.execute(`
    CREATE TABLE IF NOT EXISTS error_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts INTEGER NOT NULL,
      source TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'error',
      message TEXT NOT NULL,
      stack TEXT,
      context TEXT
    )
  `);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_error_logs_ts ON error_logs(ts)`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_error_logs_source ON error_logs(source)`);
  // ─── IPO/FPO Tables ─────────────────────────────────────────────────────
  await db.execute(`
    CREATE TABLE IF NOT EXISTS ipo_issues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_name TEXT NOT NULL,
      symbol TEXT,
      issue_type TEXT NOT NULL CHECK (issue_type IN ('IPO','FPO','RIGHTS','MUTUAL_FUND','DEBENTURE')),
      units_offered BIGINT,
      price_per_unit REAL,
      min_application_units INT,
      max_application_units INT,
      eligibility TEXT,
      opening_date TEXT,
      closing_date TEXT,
      allotment_date TEXT,
      listing_date TEXT,
      registrar_name TEXT,
      status TEXT NOT NULL DEFAULT 'upcoming'
        CHECK (status IN ('upcoming','open','closed','allotment_pending','allotted','listed')),
      source_vendor TEXT NOT NULL,
      source_url TEXT,
      last_scraped_at INTEGER,
      created_at INTEGER DEFAULT (cast(julianday('now') - 2440587.5 as integer) * 86400),
      updated_at INTEGER DEFAULT (cast(julianday('now') - 2440587.5 as integer) * 86400)
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS ipo_allotment_lookups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      issue_id INT REFERENCES ipo_issues(id),
      boid_hash TEXT NOT NULL,
      result_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (result_status IN ('pending','allotted','not_allotted','unavailable')),
      allotted_units INT,
      registrar_source TEXT,
      checked_at INTEGER DEFAULT (cast(julianday('now') - 2440587.5 as integer) * 86400),
      UNIQUE(issue_id, boid_hash)
    )
  `);
  await db.execute("CREATE INDEX IF NOT EXISTS idx_ipo_status ON ipo_issues(status)");
  await db.execute("CREATE INDEX IF NOT EXISTS idx_ipo_closing ON ipo_issues(closing_date)");
  // Self-healer action log
  await db.execute(`
    CREATE TABLE IF NOT EXISTS healer_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL,
      payload TEXT NOT NULL
    )
  `);
  // Company fundamentals — EPS, PE, paid-up capital, quarterly growth, etc.
  await db.execute(`
    CREATE TABLE IF NOT EXISTS company_fundamentals (
      symbol TEXT PRIMARY KEY,
      company_name TEXT NOT NULL,
      sector TEXT,
      eps NUMERIC,
      pe_ratio NUMERIC,
      paid_up_capital NUMERIC,
      net_profit NUMERIC,
      q1_growth_pct NUMERIC,
      q2_growth_pct NUMERIC,
      q3_growth_pct NUMERIC,
      q4_growth_pct NUMERIC,
      book_value NUMERIC,
      dividend_pct NUMERIC,
      market_cap NUMERIC,
      shares_outstanding NUMERIC,
      roe NUMERIC,
      pbv NUMERIC,
      debt_equity NUMERIC,
      fifty_two_week_range TEXT,
      last_updated DATE NOT NULL,
      source TEXT NOT NULL,
      bonus_pct NUMERIC,
      right_share_pct NUMERIC,
      avg_30day_volume NUMERIC,
      last_traded_on TEXT,
      market_price NUMERIC,
      change_pct NUMERIC,
      year_yield NUMERIC,
      avg_120day NUMERIC,
      eps_fy TEXT,
      eps_quarter NUMERIC
    )
  `);
  // Stock → Sector mapping (NEPSE official classification)
  await db.execute(`
    CREATE TABLE IF NOT EXISTS stock_sector_mapping (
      symbol TEXT PRIMARY KEY,
      sector TEXT NOT NULL,
      sub_sector TEXT,
      source_vendor TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    )
  `);
  // Company news headlines
  await db.execute(`
    CREATE TABLE IF NOT EXISTS company_news (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      symbol TEXT NOT NULL,
      headline TEXT NOT NULL,
      published_at TEXT NOT NULL,
      url TEXT,
      source TEXT NOT NULL DEFAULT 'merolagani',
      FOREIGN KEY (symbol) REFERENCES company_fundamentals(symbol)
    )
  `);
  // Index for news lookups
  try {
    await db.execute("CREATE INDEX IF NOT EXISTS idx_company_news_symbol ON company_news(symbol)");
  } catch {}
  // ── User Alerts ──────────────────────────────────────────────────────────────────
  await db.execute(`
    CREATE TABLE IF NOT EXISTS user_alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      alert_type TEXT NOT NULL CHECK (alert_type IN ('price','signal','broker_flow')),
      symbol TEXT,
      broker_id TEXT,
      signal_name TEXT,
      condition TEXT NOT NULL CHECK (condition IN ('above','below','crosses_up','crosses_down')),
      threshold NUMERIC NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      last_triggered_at INTEGER
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS alert_trigger_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      alert_id INTEGER NOT NULL,
      triggered_at INTEGER NOT NULL,
      observed_value NUMERIC,
      message TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (alert_id) REFERENCES user_alerts(id) ON DELETE CASCADE
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      p256dh_key TEXT NOT NULL,
      auth_key TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )
  `);
  try {
    await db.execute("CREATE INDEX IF NOT EXISTS idx_user_alerts_user ON user_alerts(user_id)");
    await db.execute("CREATE INDEX IF NOT EXISTS idx_alert_trigger_log_alert ON alert_trigger_log(alert_id)");
    await db.execute("CREATE INDEX IF NOT EXISTS idx_alert_trigger_log_read ON alert_trigger_log(is_read)");
    await db.execute("CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions(user_id)");
  } catch {}
  // ── Signal Daily Snapshot (append-only) ────────────────────────────────────────────
  await db.execute(`
    CREATE TABLE IF NOT EXISTS signal_daily_snapshot (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trade_date TEXT NOT NULL,
      symbol TEXT NOT NULL,
      signal_name TEXT NOT NULL,
      signal_value NUMERIC,
      computed_at INTEGER NOT NULL
    )
  `);
  try {
    await db.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_signal_snapshot_uniq ON signal_daily_snapshot(trade_date, symbol, signal_name)");
  } catch {}
  // ── Signal Performance Summary ─────────────────────────────────────────────────────
  await db.execute(`
    CREATE TABLE IF NOT EXISTS signal_performance_summary (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      signal_name TEXT NOT NULL,
      horizon_days INTEGER NOT NULL,
      window_start TEXT NOT NULL,
      window_end TEXT NOT NULL,
      hit_rate NUMERIC,
      avg_top_quintile_return NUMERIC,
      avg_baseline_return NUMERIC,
      sample_size INTEGER NOT NULL,
      computed_at INTEGER NOT NULL
    )
  `);
  try {
    await db.execute("CREATE INDEX IF NOT EXISTS idx_signal_perf_lookup ON signal_performance_summary(signal_name, horizon_days, window_end)");
  } catch {}
  // ── Indicator Daily Signal (24-indicator matrix, append-only) ──────────────────────
  await db.execute(`
    CREATE TABLE IF NOT EXISTS indicator_daily_signal (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trade_date TEXT NOT NULL,
      symbol TEXT NOT NULL,
      indicator_name TEXT NOT NULL,
      raw_value NUMERIC,
      signal TEXT CHECK(signal IN ('BUY','SELL','NEUTRAL')),
      calc_version INTEGER NOT NULL DEFAULT 1,
      computed_at INTEGER NOT NULL
    )
  `);
  try {
    await db.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_indicator_daily_uniq ON indicator_daily_signal(trade_date, symbol, indicator_name, calc_version)");
  } catch {}
  // ── Algo Trading Strategy Tables ─────────────────────────────────────────────────────
  await db.execute(`
    CREATE TABLE IF NOT EXISTS algo_strategies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL DEFAULT 'default',
      name TEXT NOT NULL,
      universe TEXT NOT NULL DEFAULT 'all_listed',
      custom_symbol_list TEXT,
      entry_rule TEXT NOT NULL,
      exit_rule TEXT NOT NULL,
      stop_loss_pct NUMERIC,
      take_profit_pct NUMERIC,
      max_hold_days INTEGER,
      position_size_pct NUMERIC NOT NULL DEFAULT 10,
      max_concurrent_positions INTEGER NOT NULL DEFAULT 5,
      is_active INTEGER NOT NULL DEFAULT 0,
      last_backtested_at INTEGER,
      updated_at INTEGER NOT NULL DEFAULT (cast(strftime('%s','now') as int)),
      created_at INTEGER NOT NULL DEFAULT (cast(strftime('%s','now') as int))
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS algo_strategy_positions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      strategy_id INTEGER NOT NULL REFERENCES algo_strategies(id),
      symbol TEXT NOT NULL,
      entry_trade_id INTEGER,
      exit_trade_id INTEGER,
      entry_date TEXT NOT NULL,
      exit_date TEXT,
      entry_price NUMERIC NOT NULL,
      exit_price NUMERIC,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
      exit_reason TEXT
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS algo_pending_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      strategy_id INTEGER NOT NULL REFERENCES algo_strategies(id),
      symbol TEXT NOT NULL,
      action TEXT NOT NULL CHECK (action IN ('ENTER','EXIT')),
      flagged_date TEXT NOT NULL,
      exit_reason TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','filled','cancelled')),
      filled_date TEXT,
      filled_price NUMERIC
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS algo_strategy_run_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      strategy_id INTEGER REFERENCES algo_strategies(id),
      run_date TEXT NOT NULL,
      symbols_evaluated INTEGER NOT NULL DEFAULT 0,
      entries_flagged INTEGER NOT NULL DEFAULT 0,
      exits_flagged INTEGER NOT NULL DEFAULT 0,
      skipped_capacity INTEGER NOT NULL DEFAULT 0,
      errors TEXT,
      run_at INTEGER NOT NULL DEFAULT (cast(strftime('%s','now') as int)),
      UNIQUE(strategy_id, run_date)
    )
  `);
  // Add strategy_id + algo_position_id to paper_trade_history
  try {
    await db.execute("ALTER TABLE paper_trade_history ADD COLUMN strategy_id INTEGER REFERENCES algo_strategies(id)");
  } catch {}
  try {
    await db.execute("ALTER TABLE paper_trade_history ADD COLUMN algo_position_id INTEGER REFERENCES algo_strategy_positions(id)");
  } catch {}
  // ── Clean old OHLCV date keys to YYYY-MM-DD ────────────────────────
  // Older collectors stored values like "2026/12/11 11:44:00". Move those rows
  // to the plain date so every day has one key, then drop the old rows.
  try {
    const bad = await db.execute(
      "SELECT DISTINCT tradeDate FROM stock_daily_ohlcv WHERE tradeDate LIKE '%/%' OR tradeDate LIKE '% %'",
    );
    for (const row of bad.rows) {
      const raw = String(row.tradeDate);
      const day = raw.split(" ")[0].replace(/\//g, "-");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
      await db.execute({
        sql: `INSERT OR IGNORE INTO stock_daily_ohlcv(tradeDate, symbol, open, high, low, close, volume, value)
              SELECT ?, symbol, open, high, low, close, volume, value FROM stock_daily_ohlcv WHERE tradeDate = ?`,
        args: [day, raw],
      });
      await db.execute({ sql: "DELETE FROM stock_daily_ohlcv WHERE tradeDate = ?", args: [raw] });
    }
  } catch {
    // best effort; never block startup
  }
  // ─── ATHARV INTELLIGENCE tables (Phase 1, additive) ─────────────────────
  await db.execute(`
    CREATE TABLE IF NOT EXISTS atharv_market_snapshot (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      generatedAt INTEGER NOT NULL,
      nepseClose REAL,
      nepseChange REAL,
      nepseChangePct REAL,
      stockCount INTEGER NOT NULL DEFAULT 0,
      indexCount INTEGER NOT NULL DEFAULT 0,
      qualityJson TEXT,
      warnings TEXT,
      source TEXT
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS atharv_skill_registry (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      version TEXT NOT NULL,
      description TEXT,
      input TEXT,
      output TEXT,
      enabled INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'enabled',
      error TEXT,
      lastRun INTEGER
    )
  `);
  await db.execute("CREATE INDEX IF NOT EXISTS idx_atharv_snap_ts ON atharv_market_snapshot(generatedAt)");
  // ─── Phase 4: Trade monitoring (additive) ────────────────────────────────
  await db.execute(`
    CREATE TABLE IF NOT EXISTS paper_trade_plan (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trade_uid TEXT NOT NULL UNIQUE,
      order_id INTEGER REFERENCES paper_order(id),
      symbol TEXT NOT NULL,
      entry_price REAL NOT NULL,
      entry_zone_low REAL,
      entry_zone_high REAL,
      stop_loss_initial REAL NOT NULL,
      stop_loss_current REAL NOT NULL,
      break_even REAL,
      trailing_stop REAL,
      target1 REAL,
      target2 REAL,
      target3 REAL,
      partial_exit_qty REAL NOT NULL DEFAULT 0,
      position_size INTEGER NOT NULL DEFAULT 0,
      risk_amount REAL NOT NULL DEFAULT 0,
      lifecycle_status TEXT NOT NULL DEFAULT 'WATCHLIST',
      activated_at INTEGER,
      activated_price REAL,
      data_timestamp INTEGER,
      data_source TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )
  `);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_ptp_symbol ON paper_trade_plan(symbol)`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_ptp_status ON paper_trade_plan(lifecycle_status)`);
  // Additive columns for position labeling + R/R filtering
  for (const col of [
    "ALTER TABLE paper_trade_plan ADD COLUMN position_type TEXT NOT NULL DEFAULT 'LONG'",
    "ALTER TABLE paper_trade_plan ADD COLUMN rr_t1 REAL",
    "ALTER TABLE paper_trade_plan ADD COLUMN rr_t2 REAL",
    "ALTER TABLE paper_trade_plan ADD COLUMN rr_t3 REAL",
    "ALTER TABLE paper_trade_plan ADD COLUMN selected_target REAL",
    "ALTER TABLE paper_trade_plan ADD COLUMN selected_target_rr REAL",
  ]) {
    try { await db.execute(col); } catch { /* already exists */ }
  }
  await db.execute(`
    CREATE TABLE IF NOT EXISTS filtered_signal (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      symbol TEXT NOT NULL,
      position_type TEXT NOT NULL,
      entry_price REAL,
      stop_loss REAL,
      target1 REAL,
      target2 REAL,
      target3 REAL,
      rr_t1 REAL,
      rr_t2 REAL,
      rr_t3 REAL,
      selected_target REAL,
      selected_target_rr REAL,
      rejection_reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'FILTERED — LOW R/R',
      created_at INTEGER NOT NULL
    )
  `);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_filtered_signal_symbol ON filtered_signal(symbol)`);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS trade_lifecycle_event (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trade_uid TEXT NOT NULL,
      idempotency_key TEXT NOT NULL UNIQUE,
      event_type TEXT NOT NULL,
      status TEXT NOT NULL,
      price REAL,
      reason TEXT,
      candle_date TEXT,
      data_timestamp INTEGER,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (trade_uid) REFERENCES paper_trade_plan(trade_uid)
    )
  `);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_tle_trade ON trade_lifecycle_event(trade_uid)`);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS trade_monitor_lock (
      lock_key TEXT PRIMARY KEY,
      owner_run_id TEXT NOT NULL,
      lease_expires_at INTEGER NOT NULL,
      heartbeat_at INTEGER NOT NULL
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS trade_monitor_run (
      run_id TEXT PRIMARY KEY,
      worker_id TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      heartbeat_at INTEGER NOT NULL,
      lease_expires_at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'running',
      trades_checked INTEGER NOT NULL DEFAULT 0,
      events_created INTEGER NOT NULL DEFAULT 0,
      error TEXT,
      completed_at INTEGER
    )
  `);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_tmr_started ON trade_monitor_run(started_at)`);
  // ─── Auto Trade Trigger Log (append-only) ──────────────────────────────
  await db.execute(`
    CREATE TABLE IF NOT EXISTS auto_trade_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      symbol TEXT NOT NULL,
      side TEXT NOT NULL CHECK (side IN ('BUY','SELL')),
      trigger_price REAL NOT NULL,
      trigger_ts INTEGER NOT NULL,
      consensus_votes INTEGER NOT NULL,
      supporting TEXT,
      requested_qty INTEGER NOT NULL,
      floorsheet_qty INTEGER,
      filled_qty INTEGER,
      pending_qty INTEGER,
      status TEXT NOT NULL DEFAULT 'TRIGGERED',
      created_at INTEGER NOT NULL
    )
  `);
  await db.execute("CREATE INDEX IF NOT EXISTS idx_atl_symbol ON auto_trade_log(symbol, trigger_ts DESC)");
  await db.execute("CREATE INDEX IF NOT EXISTS idx_atl_ts ON auto_trade_log(trigger_ts DESC)");

  // ─── Terms & Conditions acceptance ──────────────────────────────────────
  await db.execute(`
    CREATE TABLE IF NOT EXISTS user_terms_acceptance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      terms_version TEXT NOT NULL,
      accepted INTEGER NOT NULL DEFAULT 0,
      accepted_at INTEGER,
      consent_text_version TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE (user_id, terms_version),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);
  try {
    await db.execute("CREATE INDEX IF NOT EXISTS idx_terms_user ON user_terms_acceptance(user_id)");
  } catch { /* index may exist */ }
  // ─── Chart Club / Share feed (posts + likes) ──────────────────────────
  await db.execute(`
    CREATE TABLE IF NOT EXISTS chart_club_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId TEXT,
      userName TEXT NOT NULL,
      symbol TEXT,
      title TEXT,
      body TEXT NOT NULL,
      likes INTEGER NOT NULL DEFAULT 0,
      views INTEGER NOT NULL DEFAULT 0,
      comments INTEGER NOT NULL DEFAULT 0,
      tab TEXT NOT NULL DEFAULT 'chart_club',
      createdAt INTEGER NOT NULL
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS chart_club_likes (
      postId INTEGER NOT NULL,
      userId TEXT NOT NULL,
      createdAt INTEGER NOT NULL,
      PRIMARY KEY (postId, userId)
    )
  `);
  try {
    await db.execute("CREATE INDEX IF NOT EXISTS idx_cc_posts_created ON chart_club_posts(createdAt DESC)");
    await db.execute("CREATE INDEX IF NOT EXISTS idx_cc_posts_tab ON chart_club_posts(tab, createdAt DESC)");
    await db.execute("CREATE INDEX IF NOT EXISTS idx_cc_posts_symbol ON chart_club_posts(symbol, createdAt DESC)");
  } catch { /* indexes may exist */ }
  // ─── FCM Push: device tokens ─────────────────────────────────────────
  await db.execute(`
    CREATE TABLE IF NOT EXISTS fcm_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      token TEXT NOT NULL UNIQUE,
      platform TEXT NOT NULL DEFAULT 'android',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )
  `);
  try { await db.execute("CREATE INDEX IF NOT EXISTS idx_fcm_tokens_user ON fcm_tokens(user_id)"); } catch {}
  // ─── FCM Push: floorsheet high-volume trade log (dedup) ───────────────
  await db.execute(`
    CREATE TABLE IF NOT EXISTS floorsheet_push_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trade_date TEXT NOT NULL,
      stock_symbol TEXT NOT NULL,
      trade_order INTEGER NOT NULL DEFAULT 0,
      contract_qty REAL NOT NULL,
      notified_at INTEGER NOT NULL,
      UNIQUE (trade_date, stock_symbol, trade_order)
    )
  `);
  // ─── FCM Push: news notified flag ─────────────────────────────────────
  try { await db.execute("ALTER TABLE company_news ADD COLUMN notified INTEGER NOT NULL DEFAULT 0"); } catch { /* exists */ }
  try { await db.execute("ALTER TABLE company_news ADD COLUMN notified_at INTEGER"); } catch { /* exists */ }
}
migrateSchema().catch(console.error);
// ─── Query helpers ───────────────────────────────────────────────────────
export async function execute(sql: string, args?: SqlArgs) {
  return db.execute(sql, args);
}
export async function one<T = unknown>(sql: string, args?: SqlArgs): Promise<T | undefined> {
  const result = await execute(sql, args);
  return (result.rows[0] as T | undefined) ?? undefined;
}
export async function run(sql: string, args?: SqlArgs) {
  return execute(sql, args);
}
// ─── OHLC market data ────────────────────────────────────────────────────
type OhlcRow = {
  symbol: string;
  openPrice: number;
  highPrice: number;
  lowPrice: number;
  averageTradedPrice: number;
};
export async function saveLiveSnapshot(live: Array<OhlcRow>): Promise<void> {
  if (!live.length) return;
  const statements = live.map((row) => ({
    sql: `INSERT INTO live_ohlc(symbol, openPrice, highPrice, lowPrice, averageTradedPrice, updatedAt)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(symbol) DO UPDATE SET
            openPrice=excluded.openPrice,
            highPrice=excluded.highPrice,
            lowPrice=excluded.lowPrice,
            averageTradedPrice=excluded.averageTradedPrice,
            updatedAt=excluded.updatedAt`,
    args: [row.symbol, row.openPrice, row.highPrice, row.lowPrice, row.averageTradedPrice, Date.now()],
  }));
  await db.batch(statements, "write");
}
export async function getOhlcMap(): Promise<Map<string, OhlcRow>> {
  const result = await db.execute(
    "SELECT symbol, openPrice, highPrice, lowPrice, averageTradedPrice FROM live_ohlc",
  );
  return new Map(
    result.rows.map((row) => [
      String(row.symbol),
      {
        symbol: String(row.symbol),
        openPrice: Number(row.openPrice),
        highPrice: Number(row.highPrice),
        lowPrice: Number(row.lowPrice),
        averageTradedPrice: Number(row.averageTradedPrice),
      },
    ]),
  );
}
// ─── Stock search table ────────────────────────────────────────────────────
export type StockRow = {
  symbol: string;
  name: string;
  lastTradedPrice: number;
  percentageChange: number;
  totalTradeQuantity: number;
};
export async function saveStocks(stocks: StockRow[]): Promise<void> {
  if (!stocks.length) return;
  const now = Date.now();
  const statements = stocks.map((s) => ({
    sql: `INSERT INTO stocks(symbol, name, lastTradedPrice, percentageChange, totalTradeQuantity, updatedAt)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(symbol) DO UPDATE SET
            name=excluded.name,
            lastTradedPrice=excluded.lastTradedPrice,
            percentageChange=excluded.percentageChange,
            totalTradeQuantity=excluded.totalTradeQuantity,
            updatedAt=excluded.updatedAt`,
    args: [s.symbol, s.name, s.lastTradedPrice, s.percentageChange, s.totalTradeQuantity, now],
  }));
  await db.batch(statements, "write");
}
export async function searchStocks(q: string): Promise<StockRow[]> {
  const query = `%${q}%`;
  const result = await db.execute({
    sql: "SELECT symbol, name, lastTradedPrice, percentageChange, totalTradeQuantity FROM stocks WHERE symbol LIKE ? OR name LIKE ? ORDER BY symbol LIMIT 50",
    args: [query, query],
  });
  return result.rows.map((r) => ({
    symbol: String(r.symbol),
    name: String(r.name),
    lastTradedPrice: Number(r.lastTradedPrice),
    percentageChange: Number(r.percentageChange),
    totalTradeQuantity: Number(r.totalTradeQuantity),
  }));
}
export async function getAllStocks(): Promise<StockRow[]> {
  const result = await db.execute(
    "SELECT symbol, name, lastTradedPrice, percentageChange, totalTradeQuantity FROM stocks ORDER BY symbol",
  );
  return result.rows.map((r) => ({
    symbol: String(r.symbol),
    name: String(r.name),
    lastTradedPrice: Number(r.lastTradedPrice),
    percentageChange: Number(r.percentageChange),
    totalTradeQuantity: Number(r.totalTradeQuantity),
  }));
}
// ─── Live rows per source (market_live) ──────────────────────────────────
export type MarketLiveRow = {
  symbol: string;
  source: string;
  ltp: number | null;
  pct: number | null;
  volume: number | null;
  value: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  tradeDate: string | null;
  updatedAt: number;
};

/** Upsert one source's live rows. Same (symbol, source) always overwrites. */
export async function upsertMarketLive(
  source: string,
  rows: Array<Omit<MarketLiveRow, "source" | "updatedAt">>,
  tradeDate: string | null = null,
): Promise<number> {
  if (!rows.length) return 0;
  const now = Date.now();
  const statements = rows.map((r) => ({
    sql: `INSERT INTO market_live(symbol, source, ltp, pct, volume, value, open, high, low, tradeDate, updatedAt)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(symbol, source) DO UPDATE SET
            ltp=excluded.ltp, pct=excluded.pct, volume=excluded.volume, value=excluded.value,
            open=excluded.open, high=excluded.high, low=excluded.low,
            tradeDate=excluded.tradeDate, updatedAt=excluded.updatedAt`,
    args: [
      r.symbol, source, r.ltp, r.pct, r.volume, r.value,
      r.open, r.high, r.low, r.tradeDate ?? tradeDate, now,
    ],
  }));
  await db.batch(statements, "write");
  return rows.length;
}

/** All live rows, or only one source's rows. */
export async function getMarketLive(source?: string): Promise<MarketLiveRow[]> {
  const r = source
    ? await db.execute({ sql: "SELECT * FROM market_live WHERE source = ?", args: [source] })
    : await db.execute("SELECT * FROM market_live");
  return r.rows.map((row) => ({
    symbol: String(row.symbol).toUpperCase(),
    source: String(row.source),
    ltp: row.ltp == null ? null : Number(row.ltp),
    pct: row.pct == null ? null : Number(row.pct),
    volume: row.volume == null ? null : Number(row.volume),
    value: row.value == null ? null : Number(row.value),
    open: row.open == null ? null : Number(row.open),
    high: row.high == null ? null : Number(row.high),
    low: row.low == null ? null : Number(row.low),
    tradeDate: row.tradeDate == null ? null : String(row.tradeDate),
    updatedAt: Number(row.updatedAt),
  }));
}

/** Newest write time for one source (0 when it has no rows yet). */
export async function getMarketLiveStamp(source: string): Promise<number> {
  const r = await db.execute({ sql: "SELECT MAX(updatedAt) AS ts FROM market_live WHERE source = ?", args: [source] });
  return Number(r.rows[0]?.ts ?? 0) || 0;
}

// ─── Floorsheet trades (DB-backed) ────────────────────────────────────────
export type FsTrade = {
  tradeDate: string;
  stockSymbol: string;
  securityName: string;
  buyerMemberId: string;
  sellerMemberId: string;
  contractQuantity: number;
  contractAmount: number;
  tradeOrder?: number;
};
export async function saveFloorsheetTrades(date: string, trades: FsTrade[]): Promise<void> {
  if (!trades.length) return;
  const now = Date.now();
  // Atomic replace-day: delete + all inserts in ONE batch transaction, so
  // a failed chunk can never leave a half-written day behind. Chunked at
  // 400 statements per batch; each batch is all-or-nothing.
  const stmts: Array<{ sql: string; args: SqlArgs }> = [
    { sql: "DELETE FROM floorsheet_trades WHERE tradeDate = ?", args: [date] },
    { sql: "DELETE FROM broker_daily_agg WHERE tradeDate = ?", args: [date] },
  ];
  trades.forEach((t, idx) => {
    stmts.push({
      sql: `INSERT INTO floorsheet_trades(tradeDate, stockSymbol, securityName, buyerMemberId, sellerMemberId, contractQuantity, contractAmount, tradeOrder, syncedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [t.tradeDate, t.stockSymbol, t.securityName, t.buyerMemberId, t.sellerMemberId, t.contractQuantity, t.contractAmount, t.tradeOrder ?? idx, now],
    });
  });
  const CHUNK = 400;
  for (let i = 0; i < stmts.length; i += CHUNK) {
    await db.batch(stmts.slice(i, i + CHUNK), "write");
  }
}
// Save broker daily aggregation
export async function saveBrokerDailyAgg(date: string, aggs: Array<{ tradeDate: string; stockSymbol: string; brokerId: string; buyQty: number; buyAmt: number; sellQty: number; sellAmt: number; netQty: number; netAmt: number }>): Promise<void> {
  if (!aggs.length) return;
  // Atomic replace-day (delete + inserts in one batch transaction).
  const stmts: Array<{ sql: string; args: SqlArgs }> = [
    { sql: "DELETE FROM broker_daily_agg WHERE tradeDate = ?", args: [date] },
  ];
  for (const a of aggs) {
    stmts.push({
      sql: `INSERT INTO broker_daily_agg(tradeDate, stockSymbol, brokerId, buyQty, buyAmt, sellQty, sellAmt, netQty, netAmt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [a.tradeDate, a.stockSymbol, a.brokerId, a.buyQty, a.buyAmt, a.sellQty, a.sellAmt, a.netQty, a.netAmt],
    });
  }
  const CHUNK = 400;
  for (let i = 0; i < stmts.length; i += CHUNK) {
    await db.batch(stmts.slice(i, i + CHUNK), "write");
  }
}
// Save daily OHLCV
export async function saveDailyOhlcv(date: string, rows: Array<{ symbol: string; open: number; high: number; low: number; close: number; volume: number; value: number }>): Promise<void> {
  if (!rows.length) return;
  const statements = rows.map((r) => ({
    sql: `INSERT INTO stock_daily_ohlcv(tradeDate, symbol, open, high, low, close, volume, value) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(tradeDate, symbol) DO UPDATE SET
            open=excluded.open,
            high=excluded.high,
            low=excluded.low,
            close=excluded.close,
            volume=excluded.volume,
            value=excluded.value`,
    args: [date, r.symbol, r.open, r.high, r.low, r.close, r.volume, r.value],
  }));
  await db.batch(statements, "write");
}
// Save OHLCV from MeroLagani turnover data (has O/H/L/C/Q)
export async function syncMeroOhlcv(date: string, turnover: Array<{ s: string; op: number; h: number; l: number; lp: number; q: number; t: number }>): Promise<number> {
  if (!turnover.length || !date) return 0;
  const rows = turnover
    .filter((t) => t.op > 0 && t.lp > 0)
    .map((t) => ({
      symbol: t.s,
      open: t.op,
      high: t.h,
      low: t.l,
      close: t.lp,
      volume: t.q,
      value: t.t,
    }));
  if (!rows.length) return 0;
  await saveDailyOhlcv(date, rows);
  return rows.length;
}
export type IndexDailyInput = {
  indexName: string;
  open: number;
  high: number;
  low: number;
  close: number;
  change: number;
  perChange: number;
  volume: number;
};
// Upsert one day of index values. Running it again on the same day just updates the row.
export async function saveDailyIndex(date: string, rows: IndexDailyInput[]): Promise<number> {
  if (!rows.length) return 0;
  const statements = rows.map((r) => ({
    sql: `INSERT INTO index_daily(indexName, tradeDate, open, high, low, close, change, perChange, volume)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(indexName, tradeDate) DO UPDATE SET
            open=CASE WHEN excluded.open > 0 THEN excluded.open ELSE index_daily.open END,
            high=excluded.high, low=excluded.low, close=excluded.close,
            change=excluded.change, perChange=excluded.perChange, volume=excluded.volume`,
    args: [r.indexName, date, r.open, r.high, r.low, r.close, r.change, r.perChange, r.volume],
  }));
  await db.batch(statements, "write");
  return rows.length;
}
/**
 * First real intraday price of one NPT trade date, per index symbol, keyed by
 * normalizeIndexKey so "NEPSE Index" and "NEPSE INDEX" match.
 * The index feeds have no open field; the session's first minute is the open.
 */
export async function getIndexFirstOpens(date: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const start = Math.floor(Date.parse(`${date}T00:00:00+05:45`) / 1000);
  if (!Number.isFinite(start)) return out;
  const { normalizeIndexKey } = await import("@/lib/charting/intraday-integrity");
  try {
    // One row per symbol: its first stored minute of that day. No name filter,
    // so indices whose chart name has no "INDEX" word are included too.
    const r = await db.execute({
      sql: `SELECT ic.symbol AS symbol, ic.open AS open
            FROM intraday_candles ic
            WHERE ic.ts >= ? AND ic.ts < ?
              AND ic.ts = (SELECT MIN(x.ts) FROM intraday_candles x
                           WHERE x.symbol = ic.symbol AND x.ts >= ? AND x.ts < ?)`,
      args: [start, start + 86_400, start, start + 86_400],
    });
    for (const row of r.rows) {
      const key = normalizeIndexKey(String(row.symbol));
      const open = Number(row.open);
      if (!out.has(key) && Number.isFinite(open) && open > 0) out.set(key, open);
    }
  } catch {
    /* no intraday rows yet */
  }
  return out;
}

/**
 * Fill index_daily.open where it was stored as 0 with the day's real first
 * minute open. Only empty values are touched; a saved open is never changed.
 */
export async function repairIndexDailyOpens(days = 20): Promise<number> {
  const { normalizeIndexKey } = await import("@/lib/charting/intraday-integrity");
  try {
    const bad = await db.execute({
      sql: `SELECT indexName, tradeDate FROM index_daily
            WHERE (open IS NULL OR open <= 0) AND tradeDate >= date('now', ?)
            ORDER BY tradeDate DESC`,
      args: [`-${Math.max(1, days)} days`],
    });
    if (!bad.rows.length) return 0;
    const dates = [...new Set(bad.rows.map((r) => String(r.tradeDate)))];
    const opensByDate = new Map<string, Map<string, number>>();
    for (const d of dates) opensByDate.set(d, await getIndexFirstOpens(d));
    let fixed = 0;
    for (const row of bad.rows) {
      const tradeDate = String(row.tradeDate);
      const indexName = String(row.indexName);
      const open = opensByDate.get(tradeDate)?.get(normalizeIndexKey(indexName));
      if (!(open && open > 0)) continue;
      await db.execute({
        sql: `UPDATE index_daily SET open = ?
              WHERE indexName = ? AND tradeDate = ? AND (open IS NULL OR open <= 0)`,
        args: [open, indexName, tradeDate],
      });
      fixed++;
    }
    return fixed;
  } catch {
    return 0;
  }
}
export type IndexDailyRow = {
  tradeDate: string;
  open: number;
  high: number;
  low: number;
  close: number;
  change: number;
  perChange: number;
  volume: number | null;
};
// Saved index history, oldest first.
export async function getIndexDaily(indexName = "NEPSE Index", limit = 240): Promise<IndexDailyRow[]> {
  const r = await db.execute({
    sql: "SELECT tradeDate, open, high, low, close, change, perChange, volume FROM index_daily WHERE indexName = ? ORDER BY tradeDate DESC LIMIT ?",
    args: [indexName, limit],
  });
  return r.rows
    .map((row) => ({
      tradeDate: String(row.tradeDate),
      open: Number(row.open),
      high: Number(row.high),
      low: Number(row.low),
      close: Number(row.close),
      change: Number(row.change),
      perChange: Number(row.perChange),
      volume: row.volume == null ? null : Number(row.volume),
    }))
    .reverse();
}
// How much history is already saved (used by the status endpoint and the UI).
export async function getArchiveStats(): Promise<{ indexDays: number; stockDays: number; lastIndexDate: string | null; lastStockDate: string | null }> {
  const [idx, stk] = await Promise.all([
    db.execute("SELECT COUNT(*) AS days, MAX(tradeDate) AS last FROM index_daily WHERE indexName = 'NEPSE Index'"),
    db.execute("SELECT COUNT(DISTINCT tradeDate) AS days, MAX(tradeDate) AS last FROM stock_daily_ohlcv"),
  ]);
  return {
    indexDays: Number(idx.rows[0]?.days ?? 0),
    stockDays: Number(stk.rows[0]?.days ?? 0),
    lastIndexDate: idx.rows[0]?.last ? String(idx.rows[0].last) : null,
    lastStockDate: stk.rows[0]?.last ? String(stk.rows[0].last) : null,
  };
}
export async function getFloorsheetCount(date: string): Promise<number> {
  const r = await db.execute({ sql: "SELECT COUNT(*) as cnt FROM floorsheet_trades WHERE tradeDate = ?", args: [date] });
  return Number(r.rows[0]?.cnt ?? 0);
}
export async function getAvailableDates(): Promise<string[]> {
  const r = await db.execute("SELECT DISTINCT tradeDate FROM floorsheet_trades ORDER BY tradeDate DESC LIMIT 30");
  return r.rows.map((row) => String(row.tradeDate));
}
// Get latest floorsheet data from DB (fallback when API is down)
export async function getLatestFloorsheetFromDb(): Promise<FsTrade[]> {
  const r = await db.execute(
    "SELECT tradeDate, stockSymbol, securityName, buyerMemberId, sellerMemberId, contractQuantity, contractAmount, tradeOrder FROM floorsheet_trades ORDER BY tradeDate DESC, tradeOrder ASC LIMIT 10000"
  );
  return r.rows.map((row) => ({
    tradeDate: String(row.tradeDate),
    stockSymbol: String(row.stockSymbol),
    securityName: String(row.securityName),
    buyerMemberId: String(row.buyerMemberId),
    sellerMemberId: String(row.sellerMemberId),
    contractQuantity: Number(row.contractQuantity),
    contractAmount: Number(row.contractAmount),
    tradeOrder: Number(row.tradeOrder),
  }));
}
// ─── OHLCV candles from DB for signal generation ─────────────────────────
export type OhlcvCandle = {
  tradeDate: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};
export async function getCandlesFromDb(symbol: string, limit = 300): Promise<OhlcvCandle[]> {
  const r = await db.execute({
    sql: "SELECT tradeDate, open, high, low, close, volume FROM stock_daily_ohlcv WHERE symbol = ? ORDER BY tradeDate DESC LIMIT ?",
    args: [symbol, limit],
  });
  return r.rows
    .map((row) => ({
      tradeDate: String(row.tradeDate),
      open: Number(row.open),
      high: Number(row.high),
      low: Number(row.low),
      close: Number(row.close),
      volume: Number(row.volume),
    }))
    .reverse(); // oldest first
}

// Bulk fetch all candles grouped by symbol (one query).
export async function getAllCandlesGrouped(): Promise<Record<string, OhlcvCandle[]>> {
  const r = await db.execute({
    sql: "SELECT symbol, tradeDate, open, high, low, close, volume FROM stock_daily_ohlcv ORDER BY symbol, tradeDate ASC",
    args: [],
  });
  const out: Record<string, OhlcvCandle[]> = {};
  for (const row of r.rows) {
    const sym = String(row.symbol).toUpperCase();
    if (!out[sym]) out[sym] = [];
    out[sym].push({
      tradeDate: String(row.tradeDate),
      open: Number(row.open),
      high: Number(row.high),
      low: Number(row.low),
      close: Number(row.close),
      volume: Number(row.volume),
    });
  }
  return out;
}
// ─── Broker flow from DB (broker_daily_agg) ──────────────────────────────
export type BrokerFlowRow = {
  stockSymbol: string;
  buyerId: string;
  buyerNet: number;
  sellerId: string;
  sellerNet: number;
  bias: "accumulate" | "distribute" | "neutral";
};
export async function getBrokerFlowFromDb(date?: string): Promise<Map<string, BrokerFlowRow>> {
  const targetDate = date ?? (await db.execute(
    "SELECT MAX(tradeDate) as d FROM broker_daily_agg"
  )).rows[0]?.d;
  if (!targetDate) return new Map();
  const r = await db.execute({
    sql: `SELECT stockSymbol, brokerId,
          SUM(buyQty) as buyQty, SUM(sellQty) as sellQty
          FROM broker_daily_agg
          WHERE tradeDate = ?
          GROUP BY stockSymbol, brokerId`,
    args: [String(targetDate)],
  });
  const byStock = new Map<string, Map<string, { buy: number; sell: number }>>();
  for (const row of r.rows) {
    const sym = String(row.stockSymbol);
    const broker = String(row.brokerId);
    const buy = Number(row.buyQty);
    const sell = Number(row.sellQty);
    const m = byStock.get(sym) ?? new Map();
    const prev = m.get(broker) ?? { buy: 0, sell: 0 };
    m.set(broker, { buy: prev.buy + buy, sell: prev.sell + sell });
    byStock.set(sym, m);
  }
  const out = new Map<string, BrokerFlowRow>();
  for (const [symbol, brokers] of byStock) {
    let buyerId = "", buyerNet = -Infinity, sellerId = "", sellerNet = Infinity;
    for (const [id, { buy, sell }] of brokers) {
      const net = buy - sell;
      if (net > buyerNet) { buyerNet = net; buyerId = id; }
      if (net < sellerNet) { sellerNet = net; sellerId = id; }
    }
    const bias = buyerNet > -sellerNet * 1.2 ? "accumulate"
      : -sellerNet > buyerNet * 1.2 ? "distribute" : "neutral";
    out.set(symbol, {
      stockSymbol: symbol,
      buyerId, buyerNet: Math.round(buyerNet),
      sellerId, sellerNet: Math.round(sellerNet),
      bias,
    });
  }
  return out;
}
// ─── Intraday candles (1-min OHLCV for TradingView UDF) ──────────────
export type IntradayCandle = {
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Real per-candle volume, or null when no source gave volume for this
   *  candle. Null is stored as a sentinel the upsert never treats as 0:
   *  unknown never overwrites a known volume, and a later known volume
   *  may fill it. */
  volume: number | null;
};
const NPT_OFF = 20700;
/** True only for a real NEPSE session minute (Mon-Fri, 11:00-15:00 NPT).
 *  Fake candles written on closed days/times are refused instead of stored. */
export function isRealSessionMinute(tsSec: number): boolean {
  // One era-aware rule for the whole app. Before 6 Apr 2026 NEPSE also trades
  // on Sunday; the old hardcoded Mon-Fri test silently dropped those candles,
  // which showed up as missing intraday volume on Sundays.
  return isNepseSessionMinute(tsSec);
}
// Volume merge rule (step 7 stage 2, evidence-based):
// - Incoming volume is a PER-CANDLE total for its minute (a sum of distinct
//   trades). It is never a cumulative daily total.
// - The stored value is final once the bucket is complete, so a known
//   positive volume is never lowered by a smaller or unknown refresh.
// - An unknown (null) incoming volume stores as 0 and never overwrites a
//   known positive volume; a known volume fills an unknown stored one.
// - Price columns still merge by extremes: first open, max high, min low,
//   latest close. Those describe the observed trades, not a running total.
// The old max(existing, excluded) clause used for every field alike could
// pin a wrong early volume forever and is gone; completion is decided by
// "known positive volume stays", so refreshes never change a completed
// candle's volume.
const INTRADAY_UPSERT = `INSERT INTO intraday_candles(symbol, ts, open, high, low, close, volume, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'forming')
          ON CONFLICT(symbol, ts) DO UPDATE SET
            open=intraday_candles.open, high=max(intraday_candles.high, excluded.high),
            low=min(intraday_candles.low, excluded.low), close=excluded.close,
            volume=max(intraday_candles.volume, excluded.volume)
          WHERE intraday_candles.status != 'finalized'`;

export async function saveIntradayCandles(symbol: string, candles: IntradayCandle[]): Promise<void> {
  candles = candles.filter((c) => isRealSessionMinute(c.ts));
  if (!candles.length) return;
  const statements = candles.map((c) => ({
    sql: INTRADAY_UPSERT,
    args: [symbol, c.ts, c.open, c.high, c.low, c.close, c.volume ?? 0],
  }));
  await db.batch(statements, "write");
}
export async function saveIntradayCandlesBatch(rows: Array<{ symbol: string; candle: IntradayCandle }>): Promise<void> {
  const clean = rows.filter((r) => isRealSessionMinute(r.candle.ts));
  if (!clean.length) return;
  const statements = clean.map((r) => ({
    sql: INTRADAY_UPSERT,
    args: [r.symbol, r.candle.ts, r.candle.open, r.candle.high, r.candle.low, r.candle.close, r.candle.volume ?? 0],
  }));
  await db.batch(statements, "write");
}
/**
 * Lock closed candles: once a minute bucket has ended and its grace period has
 * passed, mark it 'finalized'. Finalized rows are never changed by
 * saveIntradayCandles(Batch) (the upsert has `WHERE status != 'finalized'`).
 * Runs on every accumulate tick; a repeat call is a cheap no-op.
 */
export async function finalizeClosedIntradayCandles(graceMinutes = 3): Promise<number> {
  const cutoff = Math.floor(Date.now() / 1000 / 60) * 60 - graceMinutes * 60;
  try {
    const r = await db.execute({
      sql: "UPDATE intraday_candles SET status = 'finalized' WHERE status = 'forming' AND ts < ?",
      args: [cutoff],
    });
    return Number(r.rowsAffected ?? 0);
  } catch {
    return 0;
  }
}
export async function getIntradayCandles(symbol: string, from?: number, to?: number, limit = 500): Promise<IntradayCandle[]> {
  let sql = "SELECT ts, open, high, low, close, volume FROM intraday_candles WHERE symbol = ?";
  const args: (string | number)[] = [symbol];
  if (from !== undefined) { sql += " AND ts >= ?"; args.push(from); }
  if (to !== undefined) { sql += " AND ts <= ?"; args.push(to); }
  sql += " ORDER BY ts ASC";
  if (limit > 0) { sql = `SELECT ts, open, high, low, close, volume FROM (${sql}) ORDER BY ts DESC LIMIT ?`; args.push(limit); }
  else if (limit === 0) { /* no limit */ }
  const r = await db.execute({ sql, args });
  const rows = [...r.rows].map((row) => ({
    ts: Number(row.ts),
    open: Number(row.open),
    high: Number(row.high),
    low: Number(row.low),
    close: Number(row.close),
    // Stored 0 means "unknown" (schema default): read it back as null so
    // no consumer treats a price-only candle as zero traded shares.
    volume: row.volume == null || Number(row.volume) <= 0 ? null : Number(row.volume),
  }));
  return rows.sort((a, b) => a.ts - b.ts);
}
// ─── Broker flow analytics cache ────────────────────────────────────────────
export async function getBrokerFlowCache(date: string, section: string): Promise<unknown | null> {
  const r = await db.execute({
    sql: "SELECT payload FROM broker_flow_cache WHERE date = ? AND section = ?",
    args: [date, section],
  });
  if (r.rows.length === 0) return null;
  try {
    return JSON.parse(String(r.rows[0].payload));
  } catch {
    return null;
  }
}
export async function saveBrokerFlowCache(date: string, section: string, data: unknown): Promise<void> {
  const payload = JSON.stringify(data);
  await db.execute({
    sql: `INSERT INTO broker_flow_cache(date, section, payload, savedAt)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(date, section) DO UPDATE SET payload=excluded.payload, savedAt=excluded.savedAt`,
    args: [date, section, payload, Date.now()],
  });
}
// ─── Accumulation & Distribution decisions ────────────────────────────────
export type AccumulationDecisionRow = {
  symbol: string;
  dataset: string;
  tradeDate: string;
  snapshotHash: string;
  analysisVersion: string;
  direction: string;
  score: number;
  confidence: number;
  status: string;
  grossBuyQty: number | null;
  grossSellQty: number | null;
  netQty: number | null;
  persistenceDays: number;
  confirmations: number;
  phaseStart: string | null;
  priceConfirm: string | null;
  volumeConfirm: string | null;
  sectorConfirm: string | null;
  marketConfirm: string | null;
  decision: string;
  createdAt: number;
};

const accNum = (v: unknown): number | null =>
  v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null;

/** Insert one daily decision. INSERT OR IGNORE: the same snapshot never
 *  creates a second row. Returns true when a new row was inserted. */
export async function saveAccumulationDecision(row: AccumulationDecisionRow): Promise<boolean> {
  const r = await db.execute({
    sql: `INSERT OR IGNORE INTO accumulation_daily_decision
      (symbol, dataset, tradeDate, snapshotHash, analysisVersion, direction, score, confidence,
       status, grossBuyQty, grossSellQty, netQty, persistenceDays, confirmations, phaseStart,
       priceConfirm, volumeConfirm, sectorConfirm, marketConfirm, decision, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      row.symbol, row.dataset, row.tradeDate, row.snapshotHash, row.analysisVersion,
      row.direction, row.score, row.confidence, row.status,
      row.grossBuyQty, row.grossSellQty, row.netQty,
      row.persistenceDays, row.confirmations, row.phaseStart,
      row.priceConfirm, row.volumeConfirm, row.sectorConfirm, row.marketConfirm,
      row.decision, row.createdAt,
    ],
  });
  return Number((r as unknown as { rowsAffected?: number }).rowsAffected ?? 0) > 0;
}

export async function getAccumulationDecisions(symbol: string, limit = 400): Promise<AccumulationDecisionRow[]> {
  const r = await db.execute({
    sql: `SELECT * FROM accumulation_daily_decision WHERE symbol = ? ORDER BY tradeDate DESC, createdAt DESC LIMIT ?`,
    args: [symbol.toUpperCase(), limit],
  });
  return r.rows.map((row: Record<string, unknown>) => ({
    symbol: String(row.symbol),
    dataset: String(row.dataset),
    tradeDate: String(row.tradeDate),
    snapshotHash: String(row.snapshotHash),
    analysisVersion: String(row.analysisVersion),
    direction: String(row.direction),
    score: Number(row.score ?? 0),
    confidence: Number(row.confidence ?? 0),
    status: String(row.status),
    grossBuyQty: accNum(row.grossBuyQty),
    grossSellQty: accNum(row.grossSellQty),
    netQty: accNum(row.netQty),
    persistenceDays: Number(row.persistenceDays ?? 0),
    confirmations: Number(row.confirmations ?? 0),
    phaseStart: row.phaseStart ? String(row.phaseStart) : null,
    priceConfirm: row.priceConfirm ? String(row.priceConfirm) : null,
    volumeConfirm: row.volumeConfirm ? String(row.volumeConfirm) : null,
    sectorConfirm: row.sectorConfirm ? String(row.sectorConfirm) : null,
    marketConfirm: row.marketConfirm ? String(row.marketConfirm) : null,
    decision: String(row.decision),
    createdAt: Number(row.createdAt ?? 0),
  }));
}

/** Latest verified broker-agg trading date (the engine's "today").
 *  Falls back to the newest floorsheet date when agg is empty. */
export async function getLatestBrokerAggDate(): Promise<string | null> {
  const r = await db.execute(
    "SELECT MAX(tradeDate) as d FROM broker_daily_agg",
  );
  if (r.rows[0]?.d) return String(r.rows[0].d);
  const f = await db.execute("SELECT MAX(tradeDate) as d FROM floorsheet_trades");
  return f.rows[0]?.d ? String(f.rows[0].d) : null;
}

/** Per-stock broker rows for a date range (verified store, read-only).
 *  Returns gross buy/sell quantity AND amount per broker per stock. */
export async function getBrokerAggRange(
  fromDate: string,
  toDate: string,
  symbol?: string,
): Promise<Array<{ tradeDate: string; stockSymbol: string; brokerId: string; buyQty: number; sellQty: number; buyAmt: number; sellAmt: number }>> {
  const sql = symbol
    ? `SELECT tradeDate, stockSymbol, brokerId, buyQty, sellQty, buyAmt, sellAmt
       FROM broker_daily_agg WHERE tradeDate >= ? AND tradeDate <= ? AND stockSymbol = ?
       ORDER BY tradeDate, stockSymbol, brokerId`
    : `SELECT tradeDate, stockSymbol, brokerId, buyQty, sellQty, buyAmt, sellAmt
       FROM broker_daily_agg WHERE tradeDate >= ? AND tradeDate <= ?
       ORDER BY tradeDate, stockSymbol, brokerId`;
  const r = await db.execute({ sql, args: symbol ? [fromDate, toDate, symbol.toUpperCase()] : [fromDate, toDate] });
  return r.rows.map((row) => ({
    tradeDate: String(row.tradeDate),
    stockSymbol: String(row.stockSymbol),
    brokerId: String(row.brokerId),
    buyQty: Number(row.buyQty ?? 0),
    sellQty: Number(row.sellQty ?? 0),
    buyAmt: Number(row.buyAmt ?? 0),
    sellAmt: Number(row.sellAmt ?? 0),
  }));
}

/** Distinct trading dates that have verified broker data, newest first. */
export async function getBrokerAggDates(limit = 120): Promise<string[]> {
  const r = await db.execute({
    sql: "SELECT DISTINCT tradeDate FROM broker_daily_agg ORDER BY tradeDate DESC LIMIT ?",
    args: [limit],
  });
  const dates = r.rows.map((row) => String(row.tradeDate));
  if (dates.length) return dates;
  const f = await db.execute({
    sql: "SELECT DISTINCT tradeDate FROM floorsheet_trades ORDER BY tradeDate DESC LIMIT ?",
    args: [limit],
  });
  return f.rows.map((row) => String(row.tradeDate));
}

/** Company name for one symbol, when the store has it (stocks table). */
export async function getStockName(symbol: string): Promise<string | null> {
  const r = await db.execute({
    sql: "SELECT name FROM stocks WHERE symbol = ?",
    args: [symbol.toUpperCase()],
  });
  const n = r.rows[0]?.name ? String(r.rows[0].name) : "";
  return n && n !== symbol.toUpperCase() ? n : null;
}

/** Sector for one symbol from stock_sector_mapping (null when unknown). */
export async function getStockSector(symbol: string): Promise<{ sector: string; subSector: string | null } | null> {
  const r = await db.execute({
    sql: "SELECT sector, sub_sector FROM stock_sector_mapping WHERE symbol = ?",
    args: [symbol.toUpperCase()],
  });
  if (!r.rows[0]?.sector) return null;
  return {
    sector: String(r.rows[0].sector),
    subSector: r.rows[0].sub_sector ? String(r.rows[0].sub_sector) : null,
  };
}

/** Symbols in one sector from stock_sector_mapping. */
export async function getSectorSymbols(sector: string): Promise<string[]> {
  const r = await db.execute({
    sql: "SELECT symbol FROM stock_sector_mapping WHERE sector = ? ORDER BY symbol",
    args: [sector],
  });
  return r.rows.map((row) => String(row.symbol));
}

// ─── MeroLagani Broker Daily Data (REAL data saved at 3:30 PM) ─────────────
export type MeroBrokerDaily = {
  tradeDate: string;
  brokerCode: string;
  brokerName: string;
  purchaseAmt: number;
  sellAmt: number;
  netAmt: number;
  totalAmt: number;
};
// Save MeroLagani broker data for a specific date
export async function saveMeroLaganiBrokerDaily(date: string, brokers: MeroBrokerDaily[]): Promise<number> {
  if (!brokers.length || !date) return 0;
  const now = Date.now();
  // Upsert: insert or update if exists
  const statements = brokers.map((b) => ({
    sql: `INSERT INTO merolagani_broker_daily(tradeDate, brokerCode, brokerName, purchaseAmt, sellAmt, netAmt, totalAmt, savedAt)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(tradeDate, brokerCode) DO UPDATE SET
            brokerName=excluded.brokerName,
            purchaseAmt=excluded.purchaseAmt,
            sellAmt=excluded.sellAmt,
            netAmt=excluded.netAmt,
            totalAmt=excluded.totalAmt,
            savedAt=excluded.savedAt`,
    args: [date, b.brokerCode, b.brokerName, b.purchaseAmt, b.sellAmt, b.netAmt, b.totalAmt, now],
  }));
  await db.batch(statements, "write");
  return brokers.length;
}
// Get MeroLagani broker data for a specific date
export async function getMeroLaganiBrokerDaily(date: string): Promise<MeroBrokerDaily[]> {
  const r = await db.execute({
    sql: `SELECT tradeDate, brokerCode, brokerName, purchaseAmt, sellAmt, netAmt, totalAmt
          FROM merolagani_broker_daily
          WHERE tradeDate = ?
          ORDER BY ABS(netAmt) DESC`,
    args: [date],
  });
  return r.rows.map((row) => ({
    tradeDate: String(row.tradeDate),
    brokerCode: String(row.brokerCode),
    brokerName: String(row.brokerName),
    purchaseAmt: Number(row.purchaseAmt),
    sellAmt: Number(row.sellAmt),
    netAmt: Number(row.netAmt),
    totalAmt: Number(row.totalAmt),
  }));
}
// Get latest available date for MeroLagani broker data
export async function getLatestMeroBrokerDate(): Promise<string | null> {
  const r = await db.execute("SELECT MAX(tradeDate) as d FROM merolagani_broker_daily");
  return r.rows[0]?.d ? String(r.rows[0].d) : null;
}
// Check if data exists for a date
export async function hasMeroBrokerData(date: string): Promise<boolean> {
  const r = await db.execute({
    sql: "SELECT COUNT(*) as cnt FROM merolagani_broker_daily WHERE tradeDate = ?",
    args: [date],
  });
  return Number(r.rows[0]?.cnt ?? 0) > 0;
}
// ─── Broker Daily Summary (unified cache-aside layer) ────────────────────
export type BrokerDailySummaryRow = {
  tradeDate: string;
  brokerCode: string;
  brokerName: string;
  buyAmt: number;
  sellAmt: number;
  netAmt: number;
  totalAmt: number;
  buyQty: number | null;
  sellQty: number | null;
  source: string;
};
export type BrokerHistoryRow = {
  date: string;
  source: string;
  buyQty: number | null;
  sellQty: number | null;
  netQty: number | null;
  buyAmt: number | null;
  sellAmt: number | null;
  netAmt: number | null;
};
export function computeHash(data: unknown): string {
  const s = JSON.stringify(data);
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(36);
}
// Upsert MeroLagani broker daily summary (cache-aside write)
export async function upsertBrokerDailySummary(
  date: string,
  brokers: Array<{
    brokerCode: string;
    brokerName: string;
    purchaseAmt: number;
    sellAmt: number;
    netAmt: number;
    totalAmt: number;
  }>,
): Promise<number> {
  if (!brokers.length || !date) return 0;
  const now = Date.now();
  const dataHash = computeHash(brokers);
  const statements = brokers.map((b) => ({
    sql: `INSERT INTO merolagani_broker_daily(tradeDate, brokerCode, brokerName, purchaseAmt, sellAmt, netAmt, totalAmt, savedAt, hash)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(tradeDate, brokerCode) DO UPDATE SET
            brokerName=excluded.brokerName,
            purchaseAmt=excluded.purchaseAmt,
            sellAmt=excluded.sellAmt,
            netAmt=excluded.netAmt,
            totalAmt=excluded.totalAmt,
            savedAt=excluded.savedAt,
            hash=excluded.hash`,
    args: [date, b.brokerCode, b.brokerName, b.purchaseAmt, b.sellAmt, b.netAmt, b.totalAmt, now, dataHash],
  }));
  await db.batch(statements, "write");
  return brokers.length;
}
// Get all MeroLagani broker data for a specific date
export async function getBrokerDailySummary(date: string): Promise<BrokerDailySummaryRow[]> {
  // Verified-only: broken rows (negative amounts, net/total not matching
  // purchase/sell) are filtered out here so they can never be shown,
  // even if an old bug wrote them.
  const r = await db.execute({
    sql: `SELECT tradeDate, brokerCode, brokerName, purchaseAmt, sellAmt, netAmt, totalAmt, buyQty, sellQty, hash
          FROM merolagani_broker_daily
          WHERE tradeDate = ?
            AND brokerCode != ''
            AND purchaseAmt >= 0 AND sellAmt >= 0
            AND (purchaseAmt + sellAmt) > 0
            AND ABS(netAmt - (purchaseAmt - sellAmt)) <= 1
            AND ABS(totalAmt - (purchaseAmt + sellAmt)) <= 1
          ORDER BY ABS(netAmt) DESC`,
    args: [date],
  });
  return r.rows.map((row) => ({
    tradeDate: String(row.tradeDate),
    brokerCode: String(row.brokerCode),
    brokerName: String(row.brokerName || ""),
    buyAmt: Number(row.purchaseAmt),
    sellAmt: Number(row.sellAmt),
    netAmt: Number(row.netAmt),
    totalAmt: Number(row.totalAmt),
    buyQty: row.buyQty != null ? Number(row.buyQty) : null,
    sellQty: row.sellQty != null ? Number(row.sellQty) : null,
    source: "verified",
  }));
}
// Get hash for a date (to detect changes)
export async function getBrokerDailyHash(date: string): Promise<string | null> {
  const r = await db.execute({
    sql: "SELECT hash FROM merolagani_broker_daily WHERE tradeDate = ? LIMIT 1",
    args: [date],
  });
  return r.rows.length > 0 ? String(r.rows[0].hash ?? "") : null;
}
// Get broker data from floorsheet agg for a specific date + broker
export async function getFloorBrokerData(date: string, brokerCode: string): Promise<BrokerHistoryRow | null> {
  const r = await db.execute({
    sql: `SELECT SUM(buyQty) as buyQty, SUM(buyAmt) as buyAmt,
                 SUM(sellQty) as sellQty, SUM(sellAmt) as sellAmt,
                 SUM(netQty) as netQty, SUM(netAmt) as netAmt
          FROM broker_daily_agg
          WHERE tradeDate = ? AND brokerId = ?`,
    args: [date, brokerCode],
  });
  if (!r.rows.length || r.rows[0].buyQty == null) return null;
  const row = r.rows[0];
  return {
    date,
    source: "floorsheet",
    buyQty: Number(row.buyQty),
    sellQty: Number(row.sellQty),
    netQty: Number(row.netQty),
    buyAmt: Number(row.buyAmt),
    sellAmt: Number(row.sellAmt),
    netAmt: Number(row.netAmt),
  };
}
// Get broker data from MeroLagani cache for a specific date + broker
export async function getMeroBrokerData(date: string, brokerCode: string): Promise<BrokerHistoryRow | null> {
  const r = await db.execute({
    sql: `SELECT purchaseAmt, sellAmt, netAmt, totalAmt
          FROM merolagani_broker_daily
          WHERE tradeDate = ? AND brokerCode = ?`,
    args: [date, brokerCode],
  });
  if (!r.rows.length) return null;
  const row = r.rows[0];
  return {
    date,
    source: "verified",
    buyQty: null,
    sellQty: null,
    netQty: null,
    buyAmt: Number(row.purchaseAmt),
    sellAmt: Number(row.sellAmt),
    netAmt: Number(row.netAmt),
  };
}
// ─── Sync logs ─────────────────────────────────────────────────────────
export type SyncLogRow = {
  id: number;
  ts: number;
  attempt: number;
  phase: string;
  status: string;
  detail: string;
  broker_date: string | null;
  broker_count: number;
  broker_action: string | null;
  floorsheet_date: string | null;
  floorsheet_trades: number;
  floorsheet_action: string | null;
  duration_ms: number;
  error: string | null;
};
export async function saveSyncLog(row: {
  attempt: number;
  phase: string;
  status: string;
  detail: string;
  broker_date?: string | null;
  broker_count?: number;
  broker_action?: string | null;
  floorsheet_date?: string | null;
  floorsheet_trades?: number;
  floorsheet_action?: string | null;
  duration_ms?: number;
  error?: string | null;
}): Promise<void> {
  await db.execute({
    sql: `INSERT INTO sync_logs(ts, attempt, phase, status, detail, broker_date, broker_count, broker_action, floorsheet_date, floorsheet_trades, floorsheet_action, duration_ms, error)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      Date.now(),
      row.attempt,
      row.phase,
      row.status,
      row.detail,
      row.broker_date ?? null,
      row.broker_count ?? 0,
      row.broker_action ?? null,
      row.floorsheet_date ?? null,
      row.floorsheet_trades ?? 0,
      row.floorsheet_action ?? null,
      row.duration_ms ?? 0,
      row.error ?? null,
    ],
  });
}
export async function getSyncLogs(limit = 50): Promise<SyncLogRow[]> {
  const r = await db.execute({
    sql: `SELECT id, ts, attempt, phase, status, detail, broker_date, broker_count, broker_action, floorsheet_date, floorsheet_trades, floorsheet_action, duration_ms, error
          FROM sync_logs ORDER BY id DESC LIMIT ?`,
    args: [limit],
  });
  return r.rows.map((row) => ({
    id: Number(row.id),
    ts: Number(row.ts),
    attempt: Number(row.attempt),
    phase: String(row.phase),
    status: String(row.status),
    detail: String(row.detail),
    broker_date: row.broker_date != null ? String(row.broker_date) : null,
    broker_count: Number(row.broker_count),
    broker_action: row.broker_action != null ? String(row.broker_action) : null,
    floorsheet_date: row.floorsheet_date != null ? String(row.floorsheet_date) : null,
    floorsheet_trades: Number(row.floorsheet_trades),
    floorsheet_action: row.floorsheet_action != null ? String(row.floorsheet_action) : null,
    duration_ms: Number(row.duration_ms),
    error: row.error != null ? String(row.error) : null,
  }));
}
// ─── Error logs ────────────────────────────────────────────────────────
export type ErrorLogRow = {
  id: number;
  ts: number;
  source: string;
  severity: string;
  message: string;
  stack: string | null;
  context: string | null;
};
export async function saveErrorLog(row: {
  source: string;
  severity?: string;
  message: string;
  stack?: string | null;
  context?: string | null;
}): Promise<void> {
  await db.execute({
    sql: `INSERT INTO error_logs(ts, source, severity, message, stack, context) VALUES (?, ?, ?, ?, ?, ?)`,
    args: [
      Date.now(),
      row.source,
      row.severity ?? "error",
      row.message,
      row.stack ?? null,
      row.context ?? null,
    ],
  });
}
export async function getErrorLogs(limit = 50): Promise<ErrorLogRow[]> {
  const r = await db.execute({
    sql: `SELECT id, ts, source, severity, message, stack, context FROM error_logs ORDER BY id DESC LIMIT ?`,
    args: [limit],
  });
  return r.rows.map((row) => ({
    id: Number(row.id),
    ts: Number(row.ts),
    source: String(row.source),
    severity: String(row.severity),
    message: String(row.message),
    stack: row.stack != null ? String(row.stack) : null,
    context: row.context != null ? String(row.context) : null,
  }));
}
// ─── Pipeline Run Log ────────────────────────────────────────────────────
export async function getPipelineRunStatus(runDate: string): Promise<string | null> {
  try {
    const r = await db.execute({
      sql: `SELECT status FROM pipeline_run_log WHERE run_date = ?`,
      args: [runDate],
    });
    if (r.rows.length > 0) return String(r.rows[0].status);
  } catch { /* table may not exist yet */ }
  return null;
}
export async function markPipelineRunStart(runDate: string, pipeline = "broker_ingest"): Promise<void> {
  await db.execute({
    sql: `INSERT INTO pipeline_run_log(run_date, pipeline, status, rows_written, started_at)
          VALUES (?, ?, 'running', 0, ?)
          ON CONFLICT(run_date) DO UPDATE SET status='running', started_at=excluded.started_at`,
    args: [runDate, pipeline, Date.now()],
  });
}
export async function markPipelineRunComplete(
  runDate: string, status: "success" | "partial" | "failed", rowsWritten: number,
  pipeline = "broker_ingest",
): Promise<void> {
  await db.execute({
    sql: `UPDATE pipeline_run_log SET status = ?, rows_written = ?, completed_at = ? WHERE run_date = ? AND pipeline = ?`,
    args: [status, rowsWritten, Date.now(), runDate, pipeline],
  });
}
// ─── IPO/FPO Functions ────────────────────────────────────────────────────
export async function getIPOIssues(status?: string): Promise<any[]> {
  let sql = `SELECT * FROM ipo_issues`;
  const args: any[] = [];
  if (status && status !== "all") {
    sql += ` WHERE status = ?`;
    args.push(status);
  }
  sql += ` ORDER BY closing_date ASC NULLS LAST, created_at DESC`;
  const r = await db.execute({ sql, args });
  return r.rows.map(normalizeIPOIssue);
}
export async function getIPOIssueById(id: number): Promise<any | null> {
  const r = await db.execute({ sql: `SELECT * FROM ipo_issues WHERE id = ?`, args: [id] });
  return r.rows.length > 0 ? normalizeIPOIssue(r.rows[0]) : null;
}
export async function upsertIPOIssue(issue: {
  company_name: string; symbol?: string; issue_type: string;
  units_offered?: number; price_per_unit?: number;
  min_application_units?: number; max_application_units?: number;
  eligibility?: string; opening_date?: string; closing_date?: string;
  allotment_date?: string; listing_date?: string; registrar_name?: string;
  status?: string; source_vendor: string; source_url?: string;
}): Promise<number> {
  const existing = await db.execute({
    sql: `SELECT id FROM ipo_issues WHERE company_name = ? AND opening_date = ?`,
    args: [issue.company_name, issue.opening_date ?? null],
  });
  if (existing.rows.length > 0) {
    const id = Number(existing.rows[0].id);
    await db.execute({
      sql: `UPDATE ipo_issues SET symbol=?,issue_type=?,units_offered=?,price_per_unit=?,
            min_application_units=?,max_application_units=?,eligibility=?,
            closing_date=?,allotment_date=?,listing_date=?,registrar_name=?,
            status=?,source_url=?,last_scraped_at=?,updated_at=?
            WHERE id=?`,
      args: [
        issue.symbol ?? null, issue.issue_type, issue.units_offered ?? null,
        issue.price_per_unit ?? null, issue.min_application_units ?? null,
        issue.max_application_units ?? null, issue.eligibility ?? null,
        issue.closing_date ?? null, issue.allotment_date ?? null,
        issue.listing_date ?? null, issue.registrar_name ?? null,
        issue.status ?? 'upcoming', issue.source_url ?? null,
        Date.now(), Date.now(), id,
      ],
    });
    return id;
  }
  const r = await db.execute({
    sql: `INSERT INTO ipo_issues (company_name,symbol,issue_type,units_offered,price_per_unit,
          min_application_units,max_application_units,eligibility,opening_date,closing_date,
          allotment_date,listing_date,registrar_name,status,source_vendor,source_url,last_scraped_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    args: [
      issue.company_name, issue.symbol ?? null, issue.issue_type,
      issue.units_offered ?? null, issue.price_per_unit ?? null,
      issue.min_application_units ?? null, issue.max_application_units ?? null,
      issue.eligibility ?? null, issue.opening_date ?? null,
      issue.closing_date ?? null, issue.allotment_date ?? null,
      issue.listing_date ?? null, issue.registrar_name ?? null,
      issue.status ?? 'upcoming', issue.source_vendor, issue.source_url ?? null,
      Date.now(),
    ],
  });
  return Number(r.lastInsertRowid);
}
export async function checkAllotmentCache(issueId: number, boidHash: string): Promise<any | null> {
  const sixHoursAgo = Date.now() - 6 * 3600 * 1000;
  const r = await db.execute({
    sql: `SELECT * FROM ipo_allotment_lookups WHERE issue_id = ? AND boid_hash = ? AND checked_at > ?`,
    args: [issueId, boidHash, sixHoursAgo],
  });
  return r.rows.length > 0 ? {
    result_status: String(r.rows[0].result_status),
    allotted_units: r.rows[0].allotted_units != null ? Number(r.rows[0].allotted_units) : null,
  } : null;
}
export async function saveAllotmentResult(issueId: number, boidHash: string, result: {
  result_status: string; allotted_units?: number; registrar_source?: string;
}): Promise<void> {
  await db.execute({
    sql: `INSERT INTO ipo_allotment_lookups (issue_id,boid_hash,result_status,allotted_units,registrar_source,checked_at)
          VALUES (?,?,?,?,?,?)
          ON CONFLICT(issue_id,boid_hash) DO UPDATE SET result_status=excluded.result_status,
            allotted_units=excluded.allotted_units,registrar_source=excluded.registrar_source,checked_at=excluded.checked_at`,
    args: [
      issueId, boidHash, result.result_status,
      result.allotted_units ?? null, result.registrar_source ?? null, Date.now(),
    ],
  });
}
function normalizeIPOIssue(row: any): any {
  return {
    id: Number(row.id),
    company_name: String(row.company_name),
    symbol: row.symbol != null ? String(row.symbol) : null,
    issue_type: String(row.issue_type),
    units_offered: row.units_offered != null ? Number(row.units_offered) : null,
    price_per_unit: row.price_per_unit != null ? Number(row.price_per_unit) : null,
    min_application_units: row.min_application_units != null ? Number(row.min_application_units) : null,
    max_application_units: row.max_application_units != null ? Number(row.max_application_units) : null,
    eligibility: row.eligibility != null ? String(row.eligibility) : null,
    opening_date: row.opening_date != null ? String(row.opening_date) : null,
    closing_date: row.closing_date != null ? String(row.closing_date) : null,
    allotment_date: row.allotment_date != null ? String(row.allotment_date) : null,
    listing_date: row.listing_date != null ? String(row.listing_date) : null,
    registrar_name: row.registrar_name != null ? String(row.registrar_name) : null,
    status: String(row.status),
    source_url: row.source_url != null ? String(row.source_url) : null,
    last_scraped_at: row.last_scraped_at != null ? Number(row.last_scraped_at) : null,
  };
}

