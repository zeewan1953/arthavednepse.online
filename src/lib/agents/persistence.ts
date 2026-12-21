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
    await db.execute(`CREATE TABLE IF NOT EXISTS agent_trade_telemetry (id TEXT PRIMARY KEY, run_id TEXT, idempotency_key TEXT, symbol TEXT, sector TEXT, timeframe_set TEXT, data_status TEXT, completeness_score REAL, source_ts TEXT, ingest_ts TEXT, outcome_class TEXT, exit_reason TEXT, engine_source TEXT, expected_price REAL, fill_price REAL, slippage_pct REAL, fees REAL, gross_pnl REAL, net_pnl REAL, rr_planned REAL, rr_realized REAL, mae REAL, mfe REAL, risk_veto_reason TEXT, audit_hash TEXT, created_at INTEGER NOT NULL)`);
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

export interface TelemetryRow {
  id: string; run_id?: string; idempotency_key?: string; symbol?: string; sector?: string;
  timeframe_set?: string; data_status?: string; completeness_score?: number; source_ts?: string; ingest_ts?: string;
  outcome_class?: string; exit_reason?: string; engine_source?: string; expected_price?: number; fill_price?: number;
  slippage_pct?: number; fees?: number; gross_pnl?: number; net_pnl?: number; rr_planned?: number; rr_realized?: number;
  mae?: number; mfe?: number; risk_veto_reason?: string; audit_hash?: string;
}

const memTelemetry: TelemetryRow[] = [];
export async function telemetryAppend(row: TelemetryRow): Promise<void> {
  memTelemetry.push(row);
  const db = await getDb();
  if (!db) return;
  try {
    await ensureTables();
    await db.execute(
      `INSERT INTO agent_trade_telemetry(id, run_id, idempotency_key, symbol, sector, timeframe_set, data_status, completeness_score, source_ts, ingest_ts, outcome_class, exit_reason, engine_source, expected_price, fill_price, slippage_pct, fees, gross_pnl, net_pnl, rr_planned, rr_realized, mae, mfe, risk_veto_reason, audit_hash, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [row.id, row.run_id ?? null, row.idempotency_key ?? null, row.symbol ?? null, row.sector ?? null, row.timeframe_set ?? null, row.data_status ?? null, row.completeness_score ?? null, row.source_ts ?? null, row.ingest_ts ?? null, row.outcome_class ?? null, row.exit_reason ?? null, row.engine_source ?? null, row.expected_price ?? null, row.fill_price ?? null, row.slippage_pct ?? null, row.fees ?? null, row.gross_pnl ?? null, row.net_pnl ?? null, row.rr_planned ?? null, row.rr_realized ?? null, row.mae ?? null, row.mfe ?? null, row.risk_veto_reason ?? null, row.audit_hash ?? null, Date.now()]
    );
  } catch {}
}
export function telemetryList(): TelemetryRow[] { return memTelemetry; }
export function resetTelemetryMemory(): void { memTelemetry.length = 0; }

export function resetPersistenceMemory(): void {
  memIdemp.clear();
  memJournal.length = 0;
  memCheckpoints.clear();
}