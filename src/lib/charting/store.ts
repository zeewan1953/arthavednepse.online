import "server-only";
import fs from "node:fs";
import path from "node:path";
import type { Database as SqliteDb } from "better-sqlite3";

/**
 * Chart data store.
 *
 * Uses PostgreSQL when CHART_DATABASE_URL is set (production / Neon).
 * Otherwise it uses libSQL (Turso) when CHART_TURSO_DATABASE_URL +
 * CHART_TURSO_AUTH_TOKEN are set — the same database can serve both
 * Vercel and GitHub Actions and survives serverless cold starts.
 * Otherwise it uses a separate local SQLite file (data/chart.db) so work can
 * go on without cloud credentials. The app's own database (data/darisir.db) is
 * never opened here.
 */

export type SymbolKind = "stock" | "index" | "sector_index" | "mutual_fund" | "debenture";

export type SymbolRow = {
  symbol: string;
  name: string;
  sector: string | null;
  kind: SymbolKind;
  listed: boolean;
  instrumentType: string | null;
  providerId?: number | null;
};

type Engine = "pg" | "libsql" | "sqlite";

let engine: Engine | null = null;
let pool: { query: (text: string, values?: unknown[]) => Promise<{ rows: any[] }> } | null = null;
let lite: SqliteDb | null = null;
let libsql: import("@libsql/client").Client | null = null;

export function chartDbTarget(): { engine: Engine; target: string } {
  const url = process.env.CHART_DATABASE_URL;
  if (url) return { engine: "pg", target: url.replace(/:\/\/[^@]+@/, "://***@") };
  const turl = process.env.CHART_TURSO_DATABASE_URL || process.env.CHART_DATABASE_URL;
  if (turl && /^libsql:\/\//.test(turl)) return { engine: "libsql", target: turl.replace(/:\/\/[^@]+@/, "://***@") };
  if (process.env.VERCEL === "1") return { engine: "sqlite", target: "/tmp/chart.db (seed copy)" };
  return { engine: "sqlite", target: path.join(process.cwd(), "data", "chart.db") };
}

async function init(): Promise<void> {
  if (engine) return;
  if (process.env.CHART_DATABASE_URL) {
    const { Pool } = await import("pg");
    pool = new Pool({
      connectionString: process.env.CHART_DATABASE_URL,
      max: 5,
      ssl: /localhost|127\.0\.0\.1/.test(process.env.CHART_DATABASE_URL) ? undefined : { rejectUnauthorized: false },
    });
    engine = "pg";
    return;
  }
  const turl = process.env.CHART_TURSO_DATABASE_URL;
  const ttoken = process.env.CHART_TURSO_AUTH_TOKEN;
  if (turl && /^libsql:\/\//.test(turl) && ttoken) {
    const { createClient } = await import("@libsql/client");
    libsql = createClient({ url: turl, authToken: ttoken });
    engine = "libsql";
    return;
  }
  const Database = (await import("better-sqlite3")).default;
  // On Vercel the project files are read-only: use a writable copy in /tmp
  // seeded from seed/chart.db. Locally keep using data/chart.db.
  let file = path.join(process.cwd(), "data", "chart.db");
  if (process.env.VERCEL === "1") {
    file = "/tmp/chart.db";
    const seedPath = path.join(process.cwd(), "seed", "chart.db");
    const seedGz = path.join(process.cwd(), "seed", "chart.db.gz");
    if (!fs.existsSync(file) && fs.existsSync(seedPath)) {
      fs.cpSync(seedPath, file);
    } else if (!fs.existsSync(file) && fs.existsSync(seedGz)) {
      const { gunzipSync } = require("node:zlib");
      fs.writeFileSync(file, gunzipSync(fs.readFileSync(seedGz)));
    }
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  lite = new Database(file);
  lite.pragma("journal_mode = WAL");
  engine = "sqlite";
}

/** Turn `?` placeholders into `$1..$n` for PostgreSQL. */
function toPg(sql: string): string {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

async function query(sql: string, params: unknown[] = []): Promise<any[]> {
  await init();
  if (engine === "pg" && pool) {
    const res = await pool.query(toPg(sql), params);
    return res.rows;
  }
  if (engine === "libsql" && libsql) {
    const res = await libsql.execute({ sql, args: params as any });
    return res.rows as any[];
  }
  if (lite) return lite.prepare(sql).all(...params);
  throw new Error("Chart database not ready");
}

async function run(sql: string, params: unknown[] = []): Promise<void> {
  await init();
  if (engine === "pg" && pool) {
    await pool.query(toPg(sql), params);
    return;
  }
  if (engine === "libsql" && libsql) {
    await libsql.execute({ sql, args: params as any });
    return;
  }
  if (lite) lite.prepare(sql).run(...params);
}

/** Read rows from the chart database (shared helper for other modules). */
export async function queryRows(sql: string, params: unknown[] = []): Promise<any[]> {
  return query(sql, params);
}

/** Run one write statement on the chart database. */
export async function runStatement(sql: string, params: unknown[] = []): Promise<void> {
  return run(sql, params);
}

/**
 * Every listed stock with its sector, A-Z. Used by the Level Trading scanner
 * and by data collection, so it returns the full listed universe. Trade
 * signals filter to ordinary shares later (src/lib/instrument-filter.ts).
 */
export async function listStockSymbols(): Promise<Array<{ symbol: string; name: string; sector: string | null }>> {
  const rows = (await query(
    `SELECT symbol, name, sector FROM symbols
     WHERE kind = 'stock' AND listed IN (1, TRUE)
     ORDER BY symbol`,
  )) as Array<{ symbol: string; name: string; sector: string | null }>;
  return rows.map((r) => ({ symbol: r.symbol, name: r.name, sector: r.sector ?? null }));
}

/** Create every table. Safe to run again. */
export async function migrate(): Promise<{ engine: Engine; statements: number }> {
  await init();
  const file = engine === "pg" ? "schema.pg.sql" : "schema.sqlite.sql";
  const sql = fs.readFileSync(path.join(process.cwd(), "db", "chart", file), "utf8");
  if (engine === "pg" && pool) {
    await pool.query(sql);
  } else if (engine === "libsql" && libsql) {
    for (const stmt of sql.split(";").map((s) => s.trim()).filter(Boolean)) {
      await libsql.execute(stmt);
    }
  } else if (lite) {
    lite.exec(sql);
  }
  // Older databases need the provider id column added in place.
  try {
    if (engine === "pg" && pool) await pool.query("ALTER TABLE symbols ADD COLUMN IF NOT EXISTS provider_id INTEGER");
    else if (engine === "libsql" && libsql) await libsql.execute("ALTER TABLE symbols ADD COLUMN provider_id INTEGER");
    else if (lite) lite.exec("ALTER TABLE symbols ADD COLUMN provider_id INTEGER");
  } catch {
    // column already exists
  }

  const statements = sql.split(";").filter((s) => s.trim().length > 0).length;
  return { engine: engine as Engine, statements };
}

/** Insert or refresh the symbol list. */
export async function upsertSymbols(rows: SymbolRow[]): Promise<number> {
  await init();
  const now = new Date().toISOString();
  if (engine === "pg" && pool) {
    const client = await (pool as any).connect?.();
    try {
      const client0 = client ?? pool;
      await client0.query("BEGIN");
      for (const r of rows) {
        await client0.query(
          `INSERT INTO symbols (symbol, name, sector, kind, listed, instrument_type, provider_id, first_trade, last_seen, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now())
           ON CONFLICT (symbol) DO UPDATE SET
             name = EXCLUDED.name,
             sector = EXCLUDED.sector,
             kind = EXCLUDED.kind,
             listed = EXCLUDED.listed,
             instrument_type = EXCLUDED.instrument_type,
             provider_id = COALESCE(EXCLUDED.provider_id, symbols.provider_id),
             last_seen = EXCLUDED.last_seen,
             updated_at = now()`,
          [r.symbol, r.name, r.sector, r.kind, r.listed, r.instrumentType, r.providerId ?? null, null, now],
        );
      }
      await client0.query("COMMIT");
      return rows.length;
    } catch (e) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await ((pool as any)?.query?.("ROLLBACK") ?? Promise.resolve()).catch?.(() => {});
      throw e;
    } finally {
      client?.release?.();
    }
  }

  const stmt = lite!.prepare(
    `INSERT INTO symbols (symbol, name, sector, kind, listed, instrument_type, provider_id, first_trade, last_seen, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(symbol) DO UPDATE SET
       name = excluded.name,
       sector = excluded.sector,
       kind = excluded.kind,
       listed = excluded.listed,
       instrument_type = excluded.instrument_type,
       provider_id = COALESCE(excluded.provider_id, symbols.provider_id),
       last_seen = excluded.last_seen,
       updated_at = excluded.updated_at`,
  );
  const tx = lite!.transaction((list: SymbolRow[]) => {
    for (const r of list) {
      stmt.run(r.symbol, r.name, r.sector, r.kind, r.listed ? 1 : 0, r.instrumentType, r.providerId ?? null, null, now, now);
    }
  });
  tx(rows);
  return rows.length;
}

export type DailyBarRow = {
  symbol: string;
  tradeDate: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  prevClose: number | null;
  volume: number | null;
  turnover: number | null;
  trades: number | null;
  source: string;
  status: "ok" | "flagged" | "quarantined";
};

/** Insert or refresh daily bars. Quarantined bars are not written. */
export async function upsertDailyBars(rows: DailyBarRow[]): Promise<number> {
  const usable = rows.filter((r) => r.status !== "quarantined");
  if (usable.length === 0) return 0;
  await init();
  const fetchedAt = new Date().toISOString();

  if (engine === "pg" && pool) {
    for (const r of usable) {
      await pool.query(
        `INSERT INTO ohlcv_daily (symbol, trade_date, open, high, low, close, prev_close, volume, turnover, trades, source, fetched_at, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT (symbol, trade_date) DO UPDATE SET
           open = EXCLUDED.open, high = EXCLUDED.high, low = EXCLUDED.low, close = EXCLUDED.close,
           prev_close = EXCLUDED.prev_close, volume = EXCLUDED.volume, turnover = EXCLUDED.turnover,
           trades = EXCLUDED.trades, source = EXCLUDED.source, fetched_at = EXCLUDED.fetched_at,
           status = EXCLUDED.status
         WHERE EXCLUDED.fetched_at > ohlcv_daily.fetched_at`,
        [r.symbol, r.tradeDate, r.open, r.high, r.low, r.close, r.prevClose, r.volume, r.turnover, r.trades, r.source, fetchedAt, r.status],
      );
    }
    return usable.length;
  }

  if (engine === "libsql" && libsql) {
    const batch = usable.map((r) => ({
      sql: `INSERT INTO ohlcv_daily (symbol, trade_date, open, high, low, close, prev_close, volume, turnover, trades, source, fetched_at, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(symbol, trade_date) DO UPDATE SET
          open = excluded.open, high = excluded.high, low = excluded.low, close = excluded.close,
          prev_close = excluded.prev_close, volume = excluded.volume, turnover = excluded.turnover,
          trades = excluded.trades, source = excluded.source, fetched_at = excluded.fetched_at,
          status = excluded.status
        WHERE excluded.fetched_at > ohlcv_daily.fetched_at`,
      args: [r.symbol, r.tradeDate, r.open, r.high, r.low, r.close, r.prevClose, r.volume, r.turnover, r.trades, r.source, fetchedAt, r.status] as any,
    }));
    await libsql.batch(batch, "write");
    return usable.length;
  }

  const stmt = lite!.prepare(
    `INSERT INTO ohlcv_daily (symbol, trade_date, open, high, low, close, prev_close, volume, turnover, trades, source, fetched_at, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(symbol, trade_date) DO UPDATE SET
       open = excluded.open, high = excluded.high, low = excluded.low, close = excluded.close,
       prev_close = excluded.prev_close, volume = excluded.volume, turnover = excluded.turnover,
       trades = excluded.trades, source = excluded.source, fetched_at = excluded.fetched_at,
       status = excluded.status
     WHERE excluded.fetched_at > ohlcv_daily.fetched_at`,
  );
  const tx = lite!.transaction((list: DailyBarRow[]) => {
    for (const r of list) {
      stmt.run(r.symbol, r.tradeDate, r.open, r.high, r.low, r.close, r.prevClose, r.volume, r.turnover, r.trades, r.source, fetchedAt, r.status);
    }
  });
  tx(usable);
  return usable.length;
}

/* ── raw source snapshots ── */

let snapshotReady = false;

async function ensureSnapshotTable(): Promise<void> {
  if (snapshotReady) return;
  await init();
  if (engine === "pg" && pool) {
    await pool.query(
      `CREATE TABLE IF NOT EXISTS source_snapshots (
         id BIGSERIAL PRIMARY KEY, source TEXT NOT NULL, endpoint TEXT NOT NULL,
         fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(), rows BIGINT NOT NULL,
         payload_hash TEXT NOT NULL, payload JSONB NOT NULL,
         UNIQUE (source, endpoint, payload_hash))`,
    );
  } else if (engine === "libsql" && libsql) {
    await libsql.execute({
      sql: `CREATE TABLE IF NOT EXISTS source_snapshots (
         id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, endpoint TEXT NOT NULL,
         fetched_at TEXT NOT NULL, rows INTEGER NOT NULL, payload_hash TEXT NOT NULL,
         payload TEXT NOT NULL, UNIQUE (source, endpoint, payload_hash))`,
      args: [],
    });
  } else if (lite) {
    lite.exec(
      `CREATE TABLE IF NOT EXISTS source_snapshots (
         id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, endpoint TEXT NOT NULL,
         fetched_at TEXT NOT NULL, rows INTEGER NOT NULL, payload_hash TEXT NOT NULL,
         payload TEXT NOT NULL, UNIQUE (source, endpoint, payload_hash))`,
    );
  }
  snapshotReady = true;
}

/**
 * Keep the raw response of a source, unchanged.
 * A repeated payload is stored once, so daily reruns do not grow the table.
 */
export async function saveSnapshot(input: {
  source: string;
  endpoint: string;
  payload: unknown;
  rows: number;
}): Promise<{ stored: boolean }> {
  await ensureSnapshotTable();
  const { createHash } = await import("node:crypto");
  const json = JSON.stringify(input.payload);
  // The NEPSE envelope reorders its meta fields between calls while the data
  // stays the same, so the hash covers a key-sorted form.
  const stable = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === "object") {
      return Object.keys(value as Record<string, unknown>)
        .sort()
        .reduce<Record<string, unknown>>((acc, k) => {
          acc[k] = stable((value as Record<string, unknown>)[k]);
          return acc;
        }, {});
    }
    return value;
  };
  const hash = createHash("sha256").update(JSON.stringify(stable(input.payload))).digest("hex");
  const fetchedAt = new Date().toISOString();
  const before = await query(
    "SELECT 1 FROM source_snapshots WHERE source = ? AND endpoint = ? AND payload_hash = ?",
    [input.source, input.endpoint, hash],
  );
  if (before.length > 0) return { stored: false };
  await run(
    "INSERT INTO source_snapshots (source, endpoint, fetched_at, rows, payload_hash, payload) VALUES (?, ?, ?, ?, ?, ?)",
    [input.source, input.endpoint, fetchedAt, input.rows, hash, json],
  );
  return { stored: true };
}

export async function snapshotStats(): Promise<Array<{ source: string; snapshots: number; last: string | null }>> {
  await ensureSnapshotTable();
  const rows = await query(
    "SELECT source, COUNT(*) AS n, MAX(fetched_at) AS last FROM source_snapshots GROUP BY source",
  );
  return rows.map((r: any) => ({ source: String(r.source), snapshots: Number(r.n), last: r.last ?? null }));
}

export type QualityRow = {
  symbol: string | null;
  tradeDate: string | null;
  checkName: string;
  severity: "info" | "warn" | "error";
  detail: unknown;
};

export async function logQuality(rows: QualityRow[]): Promise<void> {
  if (rows.length === 0) return;
  await init();
  const runAt = new Date().toISOString();
  for (const r of rows) {
    await run(
      "INSERT INTO data_quality (run_at, symbol, trade_date, check_name, severity, detail) VALUES (?, ?, ?, ?, ?, ?)",
      [runAt, r.symbol, r.tradeDate, r.checkName, r.severity, JSON.stringify(r.detail ?? {})],
    );
  }
}

/** Symbols the chart can show: listed stocks and indices. */
export async function listChartSymbols(limit = 500): Promise<Array<{ symbol: string; kind: string; name: string }>> {
  return (await query(
    "SELECT symbol, kind, name FROM symbols WHERE listed = TRUE OR listed = 1 ORDER BY CASE kind WHEN 'index' THEN 0 WHEN 'sector_index' THEN 1 ELSE 2 END, symbol LIMIT ?",
    [limit],
  )) as Array<{ symbol: string; kind: string; name: string }>;
}

export type SymbolInfo = {
  symbol: string;
  name: string;
  kind: SymbolKind;
  sector: string | null;
  listed: boolean;
};

/** Chart symbol for an index comes from the source as "NEPSE INDEX". */
export function canonicalSymbol(input: string): string {
  const s = input.trim().toUpperCase();
  if (s === "NEPSE" || s === "NEPSE:INDEX") return "NEPSE INDEX";
  return s;
}

export async function findSymbol(input: string): Promise<SymbolInfo | null> {
  const symbol = canonicalSymbol(input);
  const rows = (await query(
    "SELECT symbol, name, kind, sector, listed FROM symbols WHERE symbol = ? LIMIT 1",
    [symbol],
  )) as Array<{ symbol: string; name: string; kind: SymbolKind; sector: string | null; listed: boolean | number }>;
  if (rows.length === 0) return null;
  const r = rows[0];
  return { ...r, listed: Boolean(r.listed) };
}

/** Prefix match on the symbol first, then a name search.
 *  Indices always come before stocks so the chart search shows them first. */
export async function searchChartSymbols(q: string, limit = 30): Promise<SymbolInfo[]> {
  const term = q.trim().toUpperCase();
  if (!term) return [];
  const rows = (await query(
    `SELECT symbol, name, kind, sector, listed FROM symbols
     WHERE symbol LIKE ? OR UPPER(name) LIKE ?
     ORDER BY CASE WHEN kind IN ('index','sector_index') THEN 0 WHEN symbol LIKE ? THEN 1 ELSE 2 END, symbol
     LIMIT ?`,
    [`${term}%`, `%${term}%`, `${term}%`, limit],
  )) as Array<{ symbol: string; name: string; kind: SymbolKind; sector: string | null; listed: boolean | number }>;
  return rows.map((r) => ({ ...r, listed: Boolean(r.listed) }));
}

/** Every index and sector index, NEPSE first, then sector indices A-Z. Used
 *  in the chart so all index charts are one click away, before any stock. */
export async function listIndexSymbols(): Promise<SymbolInfo[]> {
  const rows = (await query(
    `SELECT symbol, name, kind, sector, listed FROM symbols
     WHERE kind IN ('index','sector_index')
     ORDER BY CASE WHEN symbol = 'NEPSE INDEX' THEN 0 WHEN kind = 'index' THEN 1 ELSE 2 END, symbol`,
  )) as Array<{ symbol: string; name: string; kind: SymbolKind; sector: string | null; listed: boolean | number }>;
  return rows.map((r) => ({ ...r, listed: Boolean(r.listed) }));
}

/** Stocks that have no stored daily bar yet. */
export async function listSymbolsMissingBars(limit = 400): Promise<Array<{ symbol: string; kind: string }>> {
  return (await query(
    `SELECT s.symbol, s.kind FROM symbols s
     WHERE s.kind = 'stock' AND s.listed IN (1, TRUE)
       AND NOT EXISTS (SELECT 1 FROM ohlcv_daily d WHERE d.symbol = s.symbol)
     ORDER BY s.symbol LIMIT ?`,
    [limit],
  )) as Array<{ symbol: string; kind: string }>;
}

/** Provider id saved at sync time, used when the keymap lookup fails. */
export async function getProviderId(symbol: string): Promise<number | null> {
  const rows = (await query("SELECT provider_id FROM symbols WHERE symbol = ? LIMIT 1", [symbol])) as any[];
  const id = rows[0]?.provider_id;
  return id == null ? null : Number(id);
}

export type BarRow = {
  tradeDate: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
};

/**
 * Daily bars for a symbol, oldest first.
 * `countback` returns the most recent N bars that end at `to`.
 */
export async function getDailyBars(
  symbol: string,
  fromSec: number,
  toSec: number,
  countback?: number,
): Promise<BarRow[]> {
  const iso = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 10);
  const toDate = iso(toSec || Math.floor(Date.now() / 1000));
  const fromDate = fromSec > 0 ? iso(fromSec) : "0000-01-01";

  if (countback && countback > 0) {
    const rows = (await query(
      "SELECT trade_date, open, high, low, close, volume FROM ohlcv_daily WHERE symbol = ? AND trade_date <= ? ORDER BY trade_date DESC LIMIT ?",
      [symbol, toDate, countback],
    )) as any[];
    return rows
      .map((r) => ({
        tradeDate: String(r.trade_date),
        open: r.open == null ? null : Number(r.open),
        high: r.high == null ? null : Number(r.high),
        low: r.low == null ? null : Number(r.low),
        close: r.close == null ? null : Number(r.close),
        volume: r.volume == null ? null : Number(r.volume),
      }))
      .reverse();
  }

  const rows = (await query(
    "SELECT trade_date, open, high, low, close, volume FROM ohlcv_daily WHERE symbol = ? AND trade_date >= ? AND trade_date <= ? ORDER BY trade_date ASC",
    [symbol, fromDate, toDate],
  )) as any[];
  return rows.map((r) => ({
    tradeDate: String(r.trade_date),
    open: r.open == null ? null : Number(r.open),
    high: r.high == null ? null : Number(r.high),
    low: r.low == null ? null : Number(r.low),
    close: r.close == null ? null : Number(r.close),
    volume: r.volume == null ? null : Number(r.volume),
  }));
}

/** All stored corporate actions for one symbol, oldest first. Used for
 *  adjusted chart prices. Returns [] when the table is absent/empty. */
/** Total market (all stocks) daily volume per trade date. Used to give the
 *  NEPSE INDEX a real volume series, since its own stored volume is sparse. */
export async function getMarketDailyVolume(fromDate?: string, toDate?: string): Promise<Map<string, number>> {
  const rows = (await query(
    "SELECT trade_date, COALESCE(SUM(volume), 0) AS v FROM ohlcv_daily WHERE symbol NOT LIKE '%INDEX%' AND trade_date >= ? AND trade_date <= ? GROUP BY trade_date",
    [fromDate || "0000-01-01", toDate || "9999-12-31"],
  )) as any[];
  const m = new Map<string, number>();
  for (const r of rows) m.set(String(r.trade_date), Number(r.v) || 0);
  return m;
}

export async function getCorporateActions(symbol: string): Promise<
  Array<{ exDate: string; action: string; ratioPct: number | null; cashPerShare: number | null; rightPrice: number | null; factor: number }>
> {
  try {
    const rows = (await query(
      "SELECT ex_date, action, ratio_pct, cash_per_share, right_price, factor FROM corporate_actions WHERE symbol = ? ORDER BY ex_date ASC, action ASC",
      [symbol.toUpperCase()],
    )) as any[];
    return rows.map((r) => ({
      exDate: String(r.ex_date).slice(0, 10),
      action: String(r.action ?? ""),
      ratioPct: r.ratio_pct == null ? null : Number(r.ratio_pct),
      cashPerShare: r.cash_per_share == null ? null : Number(r.cash_per_share),
      rightPrice: r.right_price == null ? null : Number(r.right_price),
      factor: r.factor == null ? 1 : Number(r.factor),
    }));
  } catch {
    return [];
  }
}

/** Oldest stored bar for a symbol (used for UDF nextTime). */
export async function oldestBarDate(symbol: string): Promise<string | null> {
  const rows = (await query("SELECT MIN(trade_date) AS d FROM ohlcv_daily WHERE symbol = ?", [symbol])) as any[];
  return (rows[0]?.d as string | null) ?? null;
}

/** Newest stored bar for a symbol (used for the no_data reason). */
export async function newestBarDate(symbol: string): Promise<string | null> {
  const rows = (await query("SELECT MAX(trade_date) AS d FROM ohlcv_daily WHERE symbol = ?", [symbol])) as any[];
  return (rows[0]?.d as string | null) ?? null;
}

/** Cache key fragment: changes as soon as new bars land. */
export async function getDataVersion(): Promise<string> {
  const rows = (await query("SELECT COUNT(*) AS n, MAX(fetched_at) AS v FROM ohlcv_daily")) as any[];
  return `${rows[0]?.n ?? 0}:${rows[0]?.v ?? "none"}`;
}

export type ChartStoreStatus = {
  engine: Engine;
  target: string;
  total: number;
  byKind: Array<{ kind: string; n: number }>;
  dailyBars: number;
  dailyDays: number;
  lastDailyDate: string | null;
};

export async function status(): Promise<ChartStoreStatus> {
  const t = chartDbTarget();
  const total = await query("SELECT COUNT(*) AS n FROM symbols").catch(() => [{ n: 0 }]);
  const byKind = await query("SELECT kind, COUNT(*) AS n FROM symbols GROUP BY kind ORDER BY n DESC").catch(() => []);
  const bars = await query("SELECT COUNT(*) AS n FROM ohlcv_daily").catch(() => [{ n: 0 }]);
  const days = await query("SELECT COUNT(DISTINCT trade_date) AS n FROM ohlcv_daily").catch(() => [{ n: 0 }]);
  const last = await query("SELECT MAX(trade_date) AS d FROM ohlcv_daily").catch(() => [{ d: null }]);
  return {
    engine: t.engine,
    target: t.target,
    total: Number(total[0]?.n ?? 0),
    byKind: (byKind as any[]).map((r) => ({ kind: String(r.kind), n: Number(r.n) })),
    dailyBars: Number(bars[0]?.n ?? 0),
    dailyDays: Number(days[0]?.n ?? 0),
    lastDailyDate: (last[0]?.d as string | null) ?? null,
  };
}
