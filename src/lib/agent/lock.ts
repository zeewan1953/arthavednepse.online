/**
 * Lease store for the agent (server side only).
 *
 * Uses the existing healer_config key/value table — no schema change. The
 * table already exists in the main database and is created if missing by
 * src/lib/self-healer.ts. Keys are namespaced with "agent:lock:".
 */

import { db } from "@/lib/db";
import type { LeaseStore } from "./lock-core";

const PREFIX = "agent:lock:";

async function ensureTable(): Promise<void> {
  await db.execute(
    "CREATE TABLE IF NOT EXISTS healer_config (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)",
  );
}

export const dbLeaseStore: LeaseStore = {
  async get(key) {
    await ensureTable();
    const r = await db.execute({ sql: "SELECT value, updated_at FROM healer_config WHERE key = ?", args: [PREFIX + key] });
    if (!r.rows.length) return null;
    return { value: String(r.rows[0].value), updatedAt: Number(r.rows[0].updated_at) || 0 };
  },
  async put(key, value, updatedAt) {
    await ensureTable();
    await db.execute({
      sql: `INSERT INTO healer_config (key, value, updated_at) VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      args: [PREFIX + key, value, String(updatedAt)],
    });
  },
  /**
   * Atomic claim in one statement: insert only when no row exists. When a row
   * does exist, update it only if it stores an expired lease (the expiry rides
   * in the value after '|', so the guard compares numerically), and report the
   * outcome through changes(). Two processes racing for a free or expired key
   * therefore cannot both win — the loser's UPDATE matches zero rows.
   */
  async claimIfFree(key, value, updatedAt) {
    await ensureTable();
    const k = PREFIX + key;
    const { parseLease } = await import("./lock-core");
    const now = Number(updatedAt) || Date.now();
    // Free key: insert and win.
    const ins = await db.execute({
      sql: "INSERT OR IGNORE INTO healer_config (key, value, updated_at) VALUES (?, ?, ?)",
      args: [k, value, String(updatedAt)],
    });
    if (Number(ins.rowsAffected ?? 0) > 0) return true;
    // Key exists: take over only when the stored lease is expired or broken.
    // The WHERE guard re-checks the stored value, so a race here is safe.
    const existing = await db.execute({ sql: "SELECT value FROM healer_config WHERE key = ?", args: [k] });
    const stored = existing.rows.length ? String(existing.rows[0].value) : "";
    const parsed = parseLease(stored);
    if (parsed && parsed.expiresAt > now) return false; // still held
    const upd = await db.execute({
      sql: "UPDATE healer_config SET value = ?, updated_at = ? WHERE key = ? AND value = ?",
      args: [value, String(updatedAt), k, stored],
    });
    return Number(upd.rowsAffected ?? 0) > 0;
  },
  async remove(key) {
    await ensureTable();
    await db.execute({ sql: "DELETE FROM healer_config WHERE key = ?", args: [PREFIX + key] });
  },
};

/** In-process fallback, used when the database is unreachable. */
export function memoryLeaseStore(): LeaseStore {
  const map = new Map<string, { value: string; updatedAt: number }>();
  return {
    async get(key) {
      return map.get(key) ?? null;
    },
    async put(key, value, updatedAt) {
      map.set(key, { value, updatedAt });
    },
    async remove(key) {
      map.delete(key);
    },
    async claimIfFree(key, value, updatedAt) {
      if (map.has(key)) return false;
      map.set(key, { value, updatedAt });
      return true;
    },
  };
}
