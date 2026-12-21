import "server-only";
import fs from "node:fs";
import path from "node:path";
import type { Database as SqliteDb } from "better-sqlite3";

/**
 * In-app Apify dataset importer.
 *
 * Token comes from env APIFY_TOKEN only. Writes only to
 * data/historical_market.db (apify_* tables). The older tables in that file
 * and data/darisir.db / data/chart.db are never opened for writing here.
 */

const DB_FILE = path.join(process.cwd(), "data", "historical_market.db");

let dbPromise: Promise<SqliteDb> | null = null;

async function openDb(): Promise<SqliteDb> {
  if (!dbPromise) {
    dbPromise = (async () => {
      fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
      const Database = (await import("better-sqlite3")).default;
      const conn = new Database(DB_FILE);
      conn.pragma("journal_mode = WAL");
      conn.exec(`
CREATE TABLE IF NOT EXISTS apify_crawl_items (
  dataset_id TEXT NOT NULL, url TEXT NOT NULL, title TEXT, http_status INTEGER,
  loaded_at TEXT, text TEXT, markdown TEXT, screenshot_url TEXT,
  source TEXT NOT NULL, retrieved_at TEXT NOT NULL,
  PRIMARY KEY (dataset_id, url)
);
CREATE INDEX IF NOT EXISTS idx_apify_url ON apify_crawl_items(url);
CREATE TABLE IF NOT EXISTS apify_import_jobs (
  dataset_id TEXT PRIMARY KEY, item_count INTEGER NOT NULL DEFAULT 0,
  saved INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL, last_error TEXT,
  started_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS apify_import_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, level TEXT NOT NULL, message TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS source_metadata (
  key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL
);
`);
      return conn;
    })();
  }
  return dbPromise;
}

const nowIso = () => new Date().toISOString();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url: string, token: string, attempt = 1): Promise<{ status: number; body: unknown }> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 60000);
  try {
    const res = await fetch(url, { headers: { authorization: `Bearer ${token}` }, signal: ac.signal });
    if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
    if (!res.ok) return { status: res.status, body: null };
    return { status: res.status, body: await res.json() };
  } catch (e) {
    if (attempt >= 3) throw e;
    await sleep(800 * attempt);
    return fetchJson(url, token, attempt + 1);
  } finally {
    clearTimeout(timer);
  }
}

export type ApifyImportResult = {
  dataset: string;
  items: number;
  saved: number;
  database: string;
  status: "ok" | "failed";
  error?: string;
};

/** Import one Apify dataset into apify_crawl_items. Idempotent by (dataset, url). */
export async function importApifyDataset(datasetId: string): Promise<ApifyImportResult> {
  const token = process.env.APIFY_TOKEN ?? "";
  if (!token) {
    throw new Error("APIFY_TOKEN is not set");
  }
  const conn = await openDb();
  const log = (level: string, message: string) =>
    conn.prepare("INSERT INTO apify_import_logs (at,level,message) VALUES (?,?,?)").run(nowIso(), level, message);
  const meta = (key: string, value: string) =>
    conn.prepare("INSERT INTO source_metadata (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at")
      .run(key, String(value), nowIso());

  conn.prepare(`INSERT INTO apify_import_jobs (dataset_id,item_count,saved,status,started_at,updated_at)
    VALUES (?,?,?,?,?,?)
    ON CONFLICT(dataset_id) DO UPDATE SET status='running',started_at=excluded.started_at,updated_at=excluded.updated_at`)
    .run(datasetId, 0, 0, "running", nowIso(), nowIso());
  log("info", `import started dataset=${datasetId}`);

  const { status, body } = await fetchJson(
    `https://api.apify.com/v2/datasets/${datasetId}/items?clean=true&limit=5000`,
    token,
  );
  if (status !== 200 || !Array.isArray(body)) {
    const msg = `dataset items HTTP ${status}`;
    conn.prepare("UPDATE apify_import_jobs SET status='failed',last_error=?,updated_at=? WHERE dataset_id=?")
      .run(msg, nowIso(), datasetId);
    log("error", msg);
    return { dataset: datasetId, items: 0, saved: 0, database: DB_FILE, status: "failed", error: msg };
  }

  const upsert = conn.prepare(`
INSERT INTO apify_crawl_items
(dataset_id,url,title,http_status,loaded_at,text,markdown,screenshot_url,source,retrieved_at)
VALUES (@dataset_id,@url,@title,@http_status,@loaded_at,@text,@markdown,@screenshot_url,@source,@retrieved_at)
ON CONFLICT(dataset_id,url) DO UPDATE SET title=excluded.title,http_status=excluded.http_status,
  loaded_at=excluded.loaded_at,text=excluded.text,markdown=excluded.markdown,
  screenshot_url=excluded.screenshot_url,retrieved_at=excluded.retrieved_at`);

  const list = body as Array<Record<string, any>>;
  const write = conn.transaction((rows: Array<Record<string, any>>) => {
    let saved = 0;
    for (const it of rows) {
      const url = it.url as string | undefined;
      if (!url) continue;
      upsert.run({
        dataset_id: datasetId,
        url,
        title: it.metadata?.title ?? null,
        http_status: it.crawl?.httpStatusCode ?? null,
        loaded_at: it.crawl?.loadedTime ?? null,
        text: it.text ?? null,
        markdown: it.markdown ?? null,
        screenshot_url: it.screenshotUrl ?? null,
        source: `apify dataset ${datasetId}`,
        retrieved_at: nowIso(),
      });
      saved++;
    }
    return saved;
  });
  const saved = write(list);

  conn.prepare("UPDATE apify_import_jobs SET item_count=?,saved=?,status='ok',last_error=NULL,updated_at=? WHERE dataset_id=?")
    .run(list.length, saved, nowIso(), datasetId);
  meta("apify_last_dataset", datasetId);
  meta("apify_last_import_at", nowIso());
  log("info", `import done dataset=${datasetId} items=${list.length} saved=${saved}`);
  return { dataset: datasetId, items: list.length, saved, database: DB_FILE, status: "ok" };
}

export async function apifyImportStatus() {
  const conn = await openDb();
  const jobs = conn.prepare("SELECT * FROM apify_import_jobs ORDER BY updated_at DESC").all();
  const counts = conn.prepare("SELECT dataset_id, COUNT(*) n FROM apify_crawl_items GROUP BY dataset_id").all();
  return { jobs, counts };
}
