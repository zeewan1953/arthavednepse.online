/**
 * Append-only self-healing audit log (step 5).
 *
 * Every entry carries the hash of the previous entry, so a removed or edited
 * line breaks the chain and `verifyAudit` reports where. One JSONL file under
 * data/agent/audit/.
 */

import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export type AuditAction =
  | "failure"
  | "diagnosis"
  | "proposal"
  | "sandbox"
  | "approval"
  | "rejection"
  | "activation"
  | "disable"
  | "rollback"
  | "notification"
  | "learning"
  | "no-action";

export type AuditCore = {
  at: string;
  actor: "agent" | "admin" | "system";
  action: AuditAction;
  sourceId: string;
  detail: string;
  meta?: Record<string, unknown>;
};

export type AuditEntry = AuditCore & { prevHash: string; hash: string };

export function auditDir(custom?: string): string {
  if (custom) return custom;
  const base = process.env.VERCEL === "1" ? "/tmp/agent" : path.join(process.cwd(), "data", "agent");
  return path.join(base, "audit");
}

export function auditFile(dir = auditDir()): string {
  return path.join(dir, "healing.jsonl");
}

export function hashEntry(core: AuditCore, prevHash: string): string {
  return createHash("sha256").update(`${prevHash}|${JSON.stringify(core)}`).digest("hex");
}

async function lastHash(file: string): Promise<string> {
  try {
    const text = await fs.readFile(file, "utf-8");
    const lines = text.trim().split("\n").filter(Boolean);
    if (!lines.length) return "";
    const last = JSON.parse(lines[lines.length - 1]) as AuditEntry;
    return String(last.hash ?? "");
  } catch {
    return "";
  }
}

export async function appendAudit(core: AuditCore, dir = auditDir()): Promise<AuditEntry> {
  const file = auditFile(dir);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const prevHash = await lastHash(file);
  const entry: AuditEntry = { ...core, prevHash, hash: hashEntry(core, prevHash) };
  await fs.appendFile(file, `${JSON.stringify(entry)}\n`, "utf-8");
  return entry;
}

export async function readAudit(dir = auditDir(), limit = 200): Promise<AuditEntry[]> {
  try {
    const text = await fs.readFile(auditFile(dir), "utf-8");
    const lines = text.trim().split("\n").filter(Boolean);
    return lines.slice(-limit).map((line) => JSON.parse(line) as AuditEntry);
  } catch {
    return [];
  }
}

/** Recompute the whole chain. Reports the first broken line. */
export async function verifyAudit(dir = auditDir()): Promise<{
  ok: boolean;
  entries: number;
  brokenAt: number | null;
  reason?: string;
}> {
  let text = "";
  try {
    text = await fs.readFile(auditFile(dir), "utf-8");
  } catch {
    return { ok: true, entries: 0, brokenAt: null };
  }
  const lines = text.trim().split("\n").filter(Boolean);
  let prev = "";
  for (let i = 0; i < lines.length; i++) {
    let entry: AuditEntry;
    try {
      entry = JSON.parse(lines[i]) as AuditEntry;
    } catch {
      return { ok: false, entries: lines.length, brokenAt: i, reason: "line is not valid JSON" };
    }
    if (entry.prevHash !== prev) {
      return { ok: false, entries: lines.length, brokenAt: i, reason: "previous hash does not match" };
    }
    const core: AuditCore = {
      at: entry.at,
      actor: entry.actor,
      action: entry.action,
      sourceId: entry.sourceId,
      detail: entry.detail,
      meta: entry.meta,
    };
    if (hashEntry(core, prev) !== entry.hash) {
      return { ok: false, entries: lines.length, brokenAt: i, reason: "entry hash does not match" };
    }
    prev = entry.hash;
  }
  return { ok: true, entries: lines.length, brokenAt: null };
}
