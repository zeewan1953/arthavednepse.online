/**
 * Worker heartbeat file (step 4).
 *
 * The separate worker process writes this file every tick, so the app can
 * show whether the worker is alive without a database table.
 */

import fs from "node:fs/promises";
import path from "node:path";

export type WorkerHeartbeat = {
  pid: number;
  state: "starting" | "running" | "stopped";
  startedAt: string;
  lastTickAt: string | null;
  lastOk: boolean | null;
  ticks: number;
  consecutiveFailures: number;
  lastError: string | null;
  baseUrl: string;
  dryRun: boolean;
};

export function heartbeatPath(custom?: string): string {
  if (custom) return custom;
  const dir = process.env.VERCEL === "1" ? "/tmp/agent" : path.join(process.cwd(), "data", "agent");
  return path.join(dir, "worker-heartbeat.json");
}

export async function readHeartbeat(custom?: string): Promise<WorkerHeartbeat | null> {
  try {
    const text = await fs.readFile(heartbeatPath(custom), "utf-8");
    return JSON.parse(text) as WorkerHeartbeat;
  } catch {
    return null;
  }
}

export function heartbeatAgeMs(hb: WorkerHeartbeat | null, now = Date.now()): number | null {
  if (!hb?.lastTickAt) return null;
  const at = Date.parse(hb.lastTickAt);
  if (!Number.isFinite(at)) return null;
  return Math.max(0, now - at);
}

/** Alive when the last tick was under two tick windows ago. */
export function workerAlive(hb: WorkerHeartbeat | null, now = Date.now(), windowMs = 60_000): boolean {
  const age = heartbeatAgeMs(hb, now);
  if (hb?.state === "stopped") return false;
  return age != null && age <= windowMs;
}
