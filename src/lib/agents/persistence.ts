async function getDb() {
  try { const m = await import("@/lib/db"); return m; } catch { return null; }
}

let tablesReady = false;
async function ensureTables() {
  if (tablesReady) return;
  const db = await getDb();
  if (!db) return;
  try {
    await db.execute(`CREATE TABLE IF NOT EXISTS agent_idempotency (key TEXT PRIMARY KEY, created_at INTEGER NOT NULL)`);
    await db.execute(`CREATE TABLE IF NOT EXISTS agent_journal (journal_entry_id TEXT PRIMARY KEY, lifecycle_state TEXT NOT NULL, audit_hash TEXT NOT NULL, report_refs TEXT, created_at INTEGER NOT NULL)`);
    await db.execute(`CREATE TABLE IF NOT EXISTS agent_checkpoint (run_id TEXT NOT NULL, idempotency_key TEXT NOT NULL, state TEXT NOT NULL, data TEXT, created_at INTEGER NOT NULL, PRIMARY KEY(run_id, idempotency_key))`);
    tablesReady = true;
  } catch {
    tablesReady = false;
  }
}

const memIdemp = new Set<string>();
const memJournal: any[] = [];
const memCheckpoints = new Map<string, any>();

export async function idempSeen(key: string): Promise<boolean> {
  if (memIdemp.has(key)) return true;
  const db = await getDb();
  if (!db) return false;
  try {
    await ensureTables();
    const r = await db.execute("SELECT 1 FROM agent_idempotency WHERE key = ?", [key]);
    if (r.rows.length) { memIdemp.add(key); return true; }
  } catch {}
  return false;
}

export async function idempMark(key: string): Promise<void> {
  memIdemp.add(key);
  const db = await getDb();
  if (!db) return;
  try {
    await ensureTables();
    await db.execute("INSERT OR IGNORE INTO agent_idempotency(key, created_at) VALUES (?, ?)", [key, Date.now()]);
  } catch {}
}

export async function journalAppend(row: { journal_entry_id: string; lifecycle_state: string; audit_hash: string; report_refs: string[] }): Promise<void> {
  memJournal.push(row);
  const db = await getDb();
  if (!db) return;
  try {
    await ensureTables();
    await db.execute("INSERT INTO agent_journal(journal_entry_id, lifecycle_state, audit_hash, report_refs, created_at) VALUES (?,?,?,?,?)",
      [row.journal_entry_id, row.lifecycle_state, row.audit_hash, JSON.stringify(row.report_refs), Date.now()]);
  } catch {}
}

export function journalList(): any[] { return memJournal; }

export async function checkpointSave(runId: string, key: string, state: string, data: any): Promise<void> {
  memCheckpoints.set(`${runId}|${key}`, { runId, key, state, data });
  const db = await getDb();
  if (!db) return;
  try {
    await ensureTables();
    await db.execute("INSERT OR REPLACE INTO agent_checkpoint(run_id, idempotency_key, state, data, created_at) VALUES (?,?,?,?,?)",
      [runId, key, state, JSON.stringify(data), Date.now()]);
  } catch {}
}

export async function checkpointLoad(runId: string, key: string): Promise<any | null> {
  const m = memCheckpoints.get(`${runId}|${key}`);
  if (m) return m;
  const db = await getDb();
  if (!db) return null;
  try {
    await ensureTables();
    const r = await db.execute("SELECT state, data FROM agent_checkpoint WHERE run_id=? AND idempotency_key=?", [runId, key]);
    const row = r.rows[0] as any;
    if (row) return { runId, key, state: row.state, data: JSON.parse(row.data ?? "{}") };
  } catch {}
  return null;
}

export function resetPersistenceMemory(): void {
  memIdemp.clear();
  memJournal.length = 0;
  memCheckpoints.clear();
}