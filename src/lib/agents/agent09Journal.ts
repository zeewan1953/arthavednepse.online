import { makeEnvelope, type DataStatus } from "./envelope";

export interface JournalEntry {
  journal_entry_id: string;
  lifecycle_state: string;
  audit_hash: string;
  report_refs: string[];
}

const ledger: JournalEntry[] = [];

export async function appendJournal(entry: Omit<JournalEntry, "journal_entry_id" | "audit_hash">): Promise<JournalEntry> {
  const id = `J-${ledger.length + 1}`;
  const hash = simpleHash(JSON.stringify({ id, ...entry }));
  const full: JournalEntry = { ...entry, journal_entry_id: id, audit_hash: hash };
  ledger.push(full);
  const { journalAppend } = await import("./persistence");
  await journalAppend({ journal_entry_id: id, lifecycle_state: entry.lifecycle_state, audit_hash: hash, report_refs: entry.report_refs });
  return full;
}

export function getLedger(): readonly JournalEntry[] { return ledger; }

function simpleHash(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

export function envelope(runId: string, key: string, e: JournalEntry, dataStatus: DataStatus) {
  return makeEnvelope("agent09", runId, key, dataStatus, e, 1, "OK");
}