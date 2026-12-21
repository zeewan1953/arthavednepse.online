import "server-only";
import path from "node:path";
import type { Database as SqliteDb } from "better-sqlite3";

/**
 * Read-only access to the isolated broker database (data/broker_history.db).
 *
 * This module never opens data/darisir.db or data/chart.db. It is a new,
 * separate layer so the existing broker pages can later read ShareHub broker
 * data without changing their own tables.
 */

let db: SqliteDb | null = null;

async function open(): Promise<SqliteDb | null> {
  if (db) return db;
  const fs = await import("node:fs");
  let file = path.join(process.cwd(), "data", "broker_history.db");
  if (process.env.VERCEL === "1") {
    file = "/tmp/broker_history.db";
    const seedPath = path.join(process.cwd(), "seed", "broker_history.db");
    const seedGz = path.join(process.cwd(), "seed", "broker_history.db.gz");
    if (!fs.existsSync(file) && fs.existsSync(seedPath)) fs.cpSync(seedPath, file);
    else if (!fs.existsSync(file) && fs.existsSync(seedGz)) {
      const { gunzipSync } = require("node:zlib");
      fs.writeFileSync(file, gunzipSync(fs.readFileSync(seedGz)));
    }
  }
  if (!file || !fs.existsSync(file)) return null;
  const Database = (await import("better-sqlite3")).default;
  db = new Database(file, { readonly: process.env.VERCEL !== "1", fileMustExist: true });
  // Perf indexes (idempotent). This DB previously had none — a buyer-broker
  // lookup scanned all 496,775 rows (~800 ms). Locally the file is writable;
  // on Vercel the /tmp copy is writable too, so creating them always works
  // but readonly local files simply skip them via try/catch.
  try {
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_bt_symbol_date ON broker_transactions(symbol, trade_date DESC);
      CREATE INDEX IF NOT EXISTS idx_bt_buyer ON broker_transactions(buyer_broker, trade_date DESC);
      CREATE INDEX IF NOT EXISTS idx_bt_seller ON broker_transactions(seller_broker, trade_date DESC);
      CREATE INDEX IF NOT EXISTS idx_bsa_broker_symbol_date ON broker_stock_activity(broker_code, symbol, trade_date DESC);
      CREATE INDEX IF NOT EXISTS idx_bsa_symbol_date ON broker_stock_activity(symbol, trade_date DESC);
      CREATE INDEX IF NOT EXISTS idx_bds_broker_date ON broker_daily_summary(broker_code, trade_date DESC);
    `);
  } catch { /* readonly file — indexes already applied by scripts/add-perf-indexes.py */ }
  return db;
}

export type BrokerRow = {
  code: string;
  name: string;
  tmsUrl: string | null;
  website: string | null;
  address: string | null;
  contacts: unknown[];
};

export async function listBrokers(): Promise<BrokerRow[]> {
  const conn = await open();
  if (!conn) return [];
  const rows = conn
    .prepare("SELECT code, name, tms_url, website, address, contacts FROM brokers ORDER BY CAST(code AS INTEGER)")
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    code: String(r.code),
    name: String(r.name ?? ""),
    tmsUrl: (r.tms_url as string) ?? null,
    website: (r.website as string) ?? null,
    address: (r.address as string) ?? null,
    contacts: r.contacts ? JSON.parse(String(r.contacts)) : [],
  }));
}

export async function brokerDailySummary(date?: string) {
  const conn = await open();
  if (!conn) return { date: date ?? null, available: false, rows: [] };
  const latest = date ?? (conn.prepare("SELECT MAX(trade_date) d FROM broker_daily_summary").get() as { d: string | null }).d;
  if (!latest) return { date: null, available: false, rows: [] };
  const rows = conn
    .prepare(`SELECT broker_code, buy_volume, sell_volume, buy_turnover, sell_turnover, net_turnover, transactions
      FROM broker_daily_summary WHERE trade_date=? ORDER BY net_turnover DESC`)
    .all(latest) as Array<Record<string, unknown>>;
  return { date: latest, available: true, rows };
}

export async function brokerStockActivity(symbol?: string, date?: string) {
  const conn = await open();
  if (!conn) return { date: date ?? null, available: false, rows: [] };
  const latest = date ?? (conn.prepare("SELECT MAX(trade_date) d FROM broker_stock_activity").get() as { d: string | null }).d;
  if (!latest) return { date: null, available: false, rows: [] };
  const base = symbol
    ? "SELECT broker_code, symbol, buy_volume, sell_volume, buy_turnover, sell_turnover, buy_transactions, sell_transactions FROM broker_stock_activity WHERE trade_date=? AND symbol=? ORDER BY buy_turnover DESC"
    : "SELECT broker_code, symbol, buy_volume, sell_volume, buy_turnover, sell_turnover, buy_transactions, sell_transactions FROM broker_stock_activity WHERE trade_date=? ORDER BY buy_turnover DESC";
  const rows = (symbol ? conn.prepare(base).all(latest, symbol) : conn.prepare(base).all(latest)) as Array<Record<string, unknown>>;
  return { date: latest, available: rows.length > 0, rows };
}

export async function brokerHistoryStatus(): Promise<{
  available: boolean;
  brokers: number;
  dailySummaries: number;
  stockActivity: number;
  transactions: number;
  blocked: Array<{ url: string; status: number; note: string | null; at: string }>;
  lastRun: string | null;
}> {
  const conn = await open();
  if (!conn) {
    return {
      available: false,
      brokers: 0,
      dailySummaries: 0,
      stockActivity: 0,
      transactions: 0,
      blocked: [],
      lastRun: null,
    };
  }
  const count = (table: string) =>
    Number((conn.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n);
  const blocked = conn
    .prepare("SELECT url, http_status, note, at FROM access_checks WHERE available = 0 ORDER BY at DESC LIMIT 20")
    .all() as Array<Record<string, unknown>>;
  const meta = conn.prepare("SELECT value FROM source_metadata WHERE key = 'last_run'").get() as
    | { value?: string }
    | undefined;

  return {
    available: true,
    brokers: count("brokers"),
    dailySummaries: count("broker_daily_summary"),
    stockActivity: count("broker_stock_activity"),
    transactions: count("broker_transactions"),
    blocked: blocked.map((b) => ({
      url: String(b.url),
      status: Number(b.http_status),
      note: (b.note as string) ?? null,
      at: String(b.at),
    })),
    lastRun: meta?.value ?? null,
  };
}
