#!/usr/bin/env node
/**
 * Apify dataset importer (isolated).
 *
 * Downloads one Apify dataset and stores every item in
 * data/historical_market.db -> apify_crawl_items.
 *
 * Writes only to data/historical_market.db. Old tables are never touched.
 * The Apify token is read from env APIFY_TOKEN, never from this file.
 *
 * Usage:
 *   APIFY_TOKEN=... node scripts/collect-apify-dataset.mjs --dataset=BuvHYwh8Ej7plTqRl
 *   node scripts/collect-apify-dataset.mjs --dataset=03jXdTbg5ebjJEnVw
 *
 * Env:
 *   APIFY_TOKEN   (required) Apify API token
 *   APP_BASE      default http://127.0.0.1:3000 (used by the cron route)
 */
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const ROOT = process.cwd();
const DB_FILE = path.join(ROOT, "data", "historical_market.db");
const TOKEN = process.env.APIFY_TOKEN ?? "";
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  }),
);
const DATASET = String(args.dataset ?? "");
const LIMIT = args.limit ? Number(args.limit) : 5000;
const now = () => new Date().toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!TOKEN) {
  console.error("APIFY_TOKEN is not set. Refusing to run without it.");
  process.exit(2);
}
if (!DATASET) {
  console.error("Usage: --dataset=<id>");
  process.exit(2);
}

fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
const db = new Database(DB_FILE);
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS apify_crawl_items (
  dataset_id TEXT NOT NULL,
  url TEXT NOT NULL,
  title TEXT,
  http_status INTEGER,
  loaded_at TEXT,
  text TEXT,
  markdown TEXT,
  screenshot_url TEXT,
  source TEXT NOT NULL,
  retrieved_at TEXT NOT NULL,
  PRIMARY KEY (dataset_id, url)
);
CREATE INDEX IF NOT EXISTS idx_apify_url ON apify_crawl_items(url);
CREATE TABLE IF NOT EXISTS apify_import_jobs (
  dataset_id TEXT PRIMARY KEY,
  item_count INTEGER NOT NULL DEFAULT 0,
  saved INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  last_error TEXT,
  started_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS apify_import_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL, level TEXT NOT NULL, message TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS source_metadata (
  key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL
);
`);

const log = (level, message) =>
  db.prepare("INSERT INTO apify_import_logs (at,level,message) VALUES (?,?,?)").run(now(), level, message);
const meta = (key, value) =>
  db.prepare("INSERT INTO source_metadata (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at")
    .run(key, String(value), now());

const upsert = db.prepare(`
INSERT INTO apify_crawl_items
(dataset_id,url,title,http_status,loaded_at,text,markdown,screenshot_url,source,retrieved_at)
VALUES (@dataset_id,@url,@title,@http_status,@loaded_at,@text,@markdown,@screenshot_url,@source,@retrieved_at)
ON CONFLICT(dataset_id,url) DO UPDATE SET title=excluded.title,http_status=excluded.http_status,
  loaded_at=excluded.loaded_at,text=excluded.text,markdown=excluded.markdown,
  screenshot_url=excluded.screenshot_url,retrieved_at=excluded.retrieved_at`);

async function fetchJson(url, attempt = 1) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 60000);
  try {
    const res = await fetch(url, { headers: { authorization: `Bearer ${TOKEN}` }, signal: ac.signal });
    if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
    if (!res.ok) return { status: res.status, body: null };
    return { status: res.status, body: await res.json() };
  } catch (e) {
    if (attempt >= 3) throw e;
    await sleep(800 * attempt);
    return fetchJson(url, attempt + 1);
  } finally {
    clearTimeout(t);
  }
}

async function main() {
  const started = now();
  db.prepare(`INSERT INTO apify_import_jobs (dataset_id,item_count,saved,status,started_at,updated_at)
    VALUES (?,?,0,'running',?,?)
    ON CONFLICT(dataset_id) DO UPDATE SET status='running',started_at=excluded.started_at,updated_at=excluded.updated_at`)
    .run(DATASET, 0, started, started);
  log("info", `import started dataset=${DATASET}`);

  const itemsUrl = `https://api.apify.com/v2/datasets/${DATASET}/items?clean=true&limit=${LIMIT}`;
  const { status, body } = await fetchJson(itemsUrl);
  if (status !== 200 || !Array.isArray(body)) {
    const msg = `dataset items HTTP ${status}`;
    db.prepare("UPDATE apify_import_jobs SET status='failed',last_error=?,updated_at=? WHERE dataset_id=?")
      .run(msg, now(), DATASET);
    log("error", msg);
    console.error(msg);
    process.exitCode = 1;
    return;
  }

  const write = db.transaction((list) => {
    let saved = 0;
    for (const it of list) {
      const url = it.url;
      if (!url) continue;
      upsert.run({
        dataset_id: DATASET,
        url,
        title: it.metadata?.title ?? null,
        http_status: it.crawl?.httpStatusCode ?? null,
        loaded_at: it.crawl?.loadedTime ?? null,
        text: it.text ?? null,
        markdown: it.markdown ?? null,
        screenshot_url: it.screenshotUrl ?? null,
        source: `apify dataset ${DATASET}`,
        retrieved_at: now(),
      });
      saved++;
    }
    return saved;
  });

  const saved = write(body);
  db.prepare(`UPDATE apify_import_jobs SET item_count=?,saved=?,status='ok',last_error=NULL,updated_at=? WHERE dataset_id=?`)
    .run(body.length, saved, now(), DATASET);
  meta("apify_last_dataset", DATASET);
  meta("apify_last_import_at", now());
  log("info", `import done dataset=${DATASET} items=${body.length} saved=${saved}`);
  console.log(JSON.stringify({ dataset: DATASET, items: body.length, saved, database: DB_FILE }));
}

main().catch((e) => {
  log("fatal", String(e?.stack ?? e));
  console.error(e);
  process.exitCode = 1;
});
