import "server-only";
import crypto from "node:crypto";
import { db } from "@/lib/db";

let schemaReady = false;

export async function ensureChatSchema() {
  if (schemaReady) return;
  // Add AN ID column to existing users table (additive, never destructive).
  try { await db.execute("ALTER TABLE users ADD COLUMN chatAnId TEXT"); } catch {}
  try { await db.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_chatAnId ON users(chatAnId)"); } catch {}
  // Unify identity: strip legacy hyphens and make uniqueId equal to the AN ID everywhere.
  try { await db.execute("UPDATE users SET chatAnId = REPLACE(chatAnId, '-', '') WHERE chatAnId LIKE 'AN-%'"); } catch {}
  try { await db.execute("UPDATE users SET uniqueId = REPLACE(uniqueId, '-', '') WHERE uniqueId LIKE 'AN-%'"); } catch {}
  try { await db.execute("UPDATE users SET uniqueId = chatAnId WHERE chatAnId IS NOT NULL AND (uniqueId IS NULL OR uniqueId = '' OR uniqueId <> chatAnId)"); } catch {}
  try { await db.execute("CREATE INDEX IF NOT EXISTS idx_users_chatAnId ON users(chatAnId)"); } catch {}

  await db.execute(`CREATE TABLE IF NOT EXISTS chat_profiles (
    userId TEXT PRIMARY KEY,
    displayName TEXT,
    bio TEXT,
    status TEXT NOT NULL DEFAULT 'offline',
    lastSeen INTEGER NOT NULL DEFAULT 0,
    messagePrivacy TEXT NOT NULL DEFAULT 'everyone',
    callPrivacy TEXT NOT NULL DEFAULT 'friends',
    FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
  )`);

  await db.execute(`CREATE TABLE IF NOT EXISTS chat_follows (
    followerId TEXT NOT NULL,
    followeeId TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (followerId, followeeId),
    FOREIGN KEY (followerId) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (followeeId) REFERENCES users(id) ON DELETE CASCADE
  )`);

  await db.execute(`CREATE TABLE IF NOT EXISTS chat_friend_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fromUserId TEXT NOT NULL,
    toUserId TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL,
    UNIQUE (fromUserId, toUserId),
    FOREIGN KEY (fromUserId) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (toUserId) REFERENCES users(id) ON DELETE CASCADE
  )`);
  await db.execute("CREATE INDEX IF NOT EXISTS idx_cfr_to ON chat_friend_requests(toUserId, status)");
  await db.execute("CREATE INDEX IF NOT EXISTS idx_cfr_from ON chat_friend_requests(fromUserId, status)");

  await db.execute(`CREATE TABLE IF NOT EXISTS chat_conversations (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL CHECK (type IN ('direct','group')),
    name TEXT,
    description TEXT,
    isPublic INTEGER NOT NULL DEFAULT 0,
    createdBy TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  )`);

  await db.execute(`CREATE TABLE IF NOT EXISTS chat_conversation_members (
    conversationId TEXT NOT NULL,
    userId TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member',
    joinedAt INTEGER NOT NULL,
    muted INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (conversationId, userId),
    FOREIGN KEY (conversationId) REFERENCES chat_conversations(id) ON DELETE CASCADE,
    FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
  )`);
  await db.execute("CREATE INDEX IF NOT EXISTS idx_ccm_user ON chat_conversation_members(userId)");

  await db.execute(`CREATE TABLE IF NOT EXISTS chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversationId TEXT NOT NULL,
    senderId TEXT NOT NULL,
    text TEXT NOT NULL,
    replyToId INTEGER,
    createdAt INTEGER NOT NULL,
    editedAt INTEGER,
    deletedAt INTEGER,
    FOREIGN KEY (conversationId) REFERENCES chat_conversations(id) ON DELETE CASCADE,
    FOREIGN KEY (senderId) REFERENCES users(id) ON DELETE CASCADE
  )`);
  await db.execute("CREATE INDEX IF NOT EXISTS idx_cm_conv_created ON chat_messages(conversationId, createdAt)");

  await db.execute(`CREATE TABLE IF NOT EXISTS chat_message_reactions (
    messageId INTEGER NOT NULL,
    userId TEXT NOT NULL,
    emoji TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (messageId, userId, emoji),
    FOREIGN KEY (messageId) REFERENCES chat_messages(id) ON DELETE CASCADE
  )`);

  await db.execute(`CREATE TABLE IF NOT EXISTS chat_blocks (
    blockerId TEXT NOT NULL,
    blockedId TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (blockerId, blockedId)
  )`);

  await db.execute(`CREATE TABLE IF NOT EXISTS chat_calls (
    id TEXT PRIMARY KEY,
    conversationId TEXT,
    callerId TEXT NOT NULL,
    calleeId TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('audio','video')),
    status TEXT NOT NULL DEFAULT 'calling',
    offer TEXT,
    answer TEXT,
    createdAt INTEGER NOT NULL,
    ringingAckAt INTEGER,
    acceptedAt INTEGER,
    endedAt INTEGER,
    endedReason TEXT
  )`);
  await db.execute("CREATE INDEX IF NOT EXISTS idx_calls_callee ON chat_calls(calleeId, status)");

  await db.execute(`CREATE TABLE IF NOT EXISTS chat_call_candidates (
    callId TEXT NOT NULL,
    side TEXT NOT NULL,
    candidate TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  )`);
  await db.execute("CREATE INDEX IF NOT EXISTS idx_candidates_call ON chat_call_candidates(callId, side, createdAt)");

  await db.execute(`CREATE TABLE IF NOT EXISTS chat_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId TEXT NOT NULL,
    type TEXT NOT NULL,
    payload TEXT,
    read INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL
  )`);
  await db.execute("CREATE INDEX IF NOT EXISTS idx_cn_user ON chat_notifications(userId, read, createdAt)");

  try { await db.execute("ALTER TABLE chat_calls ADD COLUMN ringingAckAt INTEGER"); } catch {}
  try { await db.execute("ALTER TABLE chat_calls ADD COLUMN acceptedAt INTEGER"); } catch {}
  try { await db.execute("ALTER TABLE chat_calls ADD COLUMN endedReason TEXT"); } catch {}
  try { await db.execute("CREATE INDEX IF NOT EXISTS idx_chat_follows_followee ON chat_follows(followeeId)"); } catch {}
  try { await db.execute("CREATE INDEX IF NOT EXISTS idx_chat_follows_follower ON chat_follows(followerId)"); } catch {}
  schemaReady = true;
  // Backfill AN IDs for any user missing one (best effort, capped).
  try {
    const missing = await db.execute("SELECT id FROM users WHERE chatAnId IS NULL OR chatAnId = '' LIMIT 100");
    for (const row of missing.rows) {
      await ensureAnId(String(row.id)).catch(() => {});
    }
  } catch {}
}

function newAnId() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "AN";
  for (let i = 0; i < 8; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

export function normalizeAnId(raw: any): string {
  return String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function isValidAnId(raw: any): boolean {
  return /^AN[A-Z0-9]{8}$/.test(normalizeAnId(raw));
}

export async function ensureAnId(userId: string): Promise<string> {
  await ensureChatSchema();
  const r = await db.execute({ sql: "SELECT chatAnId, uniqueId FROM users WHERE id = ?", args: [userId] });
  let id = r.rows[0]?.chatAnId ? normalizeAnId(r.rows[0].chatAnId) : null;
  if (id && !isValidAnId(id)) id = null;
  // Reuse the profile's AN ID if chatAnId is missing, so both stay identical.
  if (!id) {
    const uid = r.rows[0]?.uniqueId ? normalizeAnId(r.rows[0].uniqueId) : null;
    if (uid && isValidAnId(uid)) {
      await db.execute({ sql: "UPDATE users SET chatAnId = ? WHERE id = ? AND (chatAnId IS NULL OR chatAnId = '')", args: [uid, userId] }).catch(() => {});
      const r2 = await db.execute({ sql: "SELECT chatAnId FROM users WHERE id = ?", args: [userId] });
      const v = r2.rows[0]?.chatAnId ? normalizeAnId(r2.rows[0].chatAnId) : null;
      id = v && isValidAnId(v) ? v : null;
    }
  }
  if (id) {
    await db.execute({ sql: "UPDATE users SET uniqueId = ? WHERE id = ?", args: [id, userId] }).catch(() => {});
    return id;
  }
  for (let i = 0; i < 10; i++) {
    const cand = newAnId();
    try {
      await db.execute({ sql: "UPDATE users SET chatAnId = ? WHERE id = ? AND (chatAnId IS NULL OR chatAnId = '')", args: [cand, userId] });
      const r2 = await db.execute({ sql: "SELECT chatAnId FROM users WHERE id = ?", args: [userId] });
      id = r2.rows[0]?.chatAnId ? String(r2.rows[0].chatAnId) : null;
      if (id) {
        await db.execute({ sql: "UPDATE users SET uniqueId = ? WHERE id = ?", args: [id, userId] }).catch(() => {});
        return id;
      }
    } catch {}
  }
  // Fallback deterministic
  const fallback = "AN" + userId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase().padEnd(8, "X");
  await db.execute({ sql: "UPDATE users SET chatAnId = ? WHERE id = ?", args: [fallback, userId] }).catch(() => {});
  await db.execute({ sql: "UPDATE users SET uniqueId = ? WHERE id = ?", args: [fallback, userId] }).catch(() => {});
  return fallback;
}

export async function ensureChatProfile(userId: string, displayName: string | null) {
  await ensureChatSchema();
  await db.execute({
    sql: `INSERT INTO chat_profiles (userId, displayName, status, lastSeen) VALUES (?, ?, 'online', ?)
          ON CONFLICT(userId) DO UPDATE SET displayName = COALESCE(chat_profiles.displayName, excluded.displayName), lastSeen = excluded.lastSeen, status='online'`,
    args: [userId, displayName, Date.now()],
  });
}

export async function touchPresence(userId: string) {
  await ensureChatSchema();
  await db.execute({ sql: "UPDATE chat_profiles SET lastSeen = ?, status='online' WHERE userId = ?", args: [Date.now(), userId] });
}

export function sanitizeId(s: string) {
  return s.replace(/[.#$/\[\]]/g, "_");
}

export function convIdFor(a: string, b: string) {
  return "d_" + [a, b].sort().join("_").replace(/[^a-zA-Z0-9_]/g, "_");
}

export async function followUser(followerId: string, followeeId: string) {
  await ensureChatSchema();
  if (followerId === followeeId) return false;
  await db.execute({ sql: "INSERT OR IGNORE INTO chat_follows (followerId, followeeId, createdAt) VALUES (?,?,?)", args: [followerId, followeeId, Date.now()] });
  return true;
}

export async function unfollowUser(followerId: string, followeeId: string) {
  await ensureChatSchema();
  await db.execute({ sql: "DELETE FROM chat_follows WHERE followerId=? AND followeeId=?", args: [followerId, followeeId] });
}

export async function isFollowing(followerId: string, followeeId: string): Promise<boolean> {
  await ensureChatSchema();
  const r = await db.execute({ sql: "SELECT 1 FROM chat_follows WHERE followerId=? AND followeeId=? LIMIT 1", args: [followerId, followeeId] });
  return r.rows.length > 0;
}

export async function isMutualFollow(a: string, b: string): Promise<boolean> {
  const ab = await isFollowing(a, b);
  const ba = await isFollowing(b, a);
  return ab && ba;
}

export async function followerCount(userId: string): Promise<number> {
  await ensureChatSchema();
  const r = await db.execute({ sql: "SELECT COUNT(*) AS c FROM chat_follows WHERE followeeId=?", args: [userId] });
  return Number((r.rows[0] as any)?.c ?? 0);
}

export async function followingCount(userId: string): Promise<number> {
  await ensureChatSchema();
  const r = await db.execute({ sql: "SELECT COUNT(*) AS c FROM chat_follows WHERE followerId=?", args: [userId] });
  return Number((r.rows[0] as any)?.c ?? 0);
}

export async function mutualCount(userId: string): Promise<number> {
  await ensureChatSchema();
  const r = await db.execute({
    sql: `SELECT COUNT(*) AS c FROM chat_follows f1 JOIN chat_follows f2 ON f1.followerId=f2.followeeId AND f1.followeeId=f2.followerId WHERE f1.followerId=?`,
    args: [userId],
  });
  return Number((r.rows[0] as any)?.c ?? 0);
}

export async function getFollowers(userId: string, limit = 50) {
  await ensureChatSchema();
  const r = await db.execute({ sql: "SELECT followerId FROM chat_follows WHERE followeeId=? ORDER BY createdAt DESC LIMIT ?", args: [userId, limit] });
  return r.rows.map((row: any) => String(row.followerId));
}

export async function getFollowing(userId: string, limit = 50) {
  await ensureChatSchema();
  const r = await db.execute({ sql: "SELECT followeeId FROM chat_follows WHERE followerId=? ORDER BY createdAt DESC LIMIT ?", args: [userId, limit] });
  return r.rows.map((row: any) => String(row.followeeId));
}