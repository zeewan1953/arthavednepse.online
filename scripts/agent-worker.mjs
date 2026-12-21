#!/usr/bin/env node
/**
 * Atharv collection worker (step 4).
 *
 * A long-running process that asks the app for one scheduler tick at a fixed
 * interval. It never imports app code, so it can run next to the app (local PC)
 * or on any small always-on host. It must NOT run on Vercel.
 *
 * Start:
 *   AGENT_BASE_URL=http://127.0.0.1:3121 CRON_SECRET=... node scripts/agent-worker.mjs
 *
 * Env:
 *   AGENT_BASE_URL        app base url (default http://127.0.0.1:3121)
 *   CRON_SECRET           bearer token for the tick route
 *   AGENT_TICK_MS         gap between ticks (default 15000, min 2000)
 *   AGENT_DRY_RUN         "0" to ask for real writes (server also needs AGENT_ALLOW_WRITES=1)
 *   AGENT_MAX_RUNS        sources per tick (default 3)
 *   AGENT_MAX_FAILURES    backoff ceiling in ticks (default 12)
 *   AGENT_TICKS_MAX       stop cleanly after N ticks (default 0 = run forever)
 *
 * Stop: Ctrl+C or SIGTERM. The current tick finishes, then the lock is released.
 *
 * One worker only: a lock file holds the pid. A stale lock (dead pid) is taken
 * over, which is how a crashed worker recovers on restart.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");

export function defaultPaths() {
  const dir = path.join(ROOT, "data", "agent");
  return { lock: path.join(dir, "worker.lock"), heartbeat: path.join(dir, "worker-heartbeat.json") };
}

export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e?.code === "EPERM";
  }
}

export function readLockFile(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    return { pid: Number(data.pid), startedAt: String(data.startedAt ?? ""), baseUrl: String(data.baseUrl ?? "") };
  } catch {
    return null;
  }
}

/** Take the lock when free or stale. Returns {acquired, holder}. */
export function acquireLock(file, pid = process.pid, baseUrl = "") {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const existing = readLockFile(file);
  if (existing && existing.pid !== pid && isPidAlive(existing.pid)) {
    return { acquired: false, holder: existing };
  }
  const body = JSON.stringify({ pid, startedAt: new Date().toISOString(), baseUrl });
  try {
    // Exclusive create (audit fix F): the file appears atomically, so two
    // workers starting together cannot both believe they hold the lock. The
    // old read-then-write let a second process overwrite the first.
    fs.writeFileSync(file, body, { flag: "wx" });
    return { acquired: true, holder: null };
  } catch (e) {
    if (e?.code === "EEXIST") {
      // Someone created it first (or a stale file is still there). Re-read:
      // a live holder wins; a stale (dead-pid) file is taken over.
      const now = readLockFile(file);
      if (now && now.pid === pid) return { acquired: true, holder: null };
      if (now && isPidAlive(now.pid)) return { acquired: false, holder: now };
      fs.writeFileSync(file, body, "utf8");
      // Verify the takeover: a racing worker may have rewritten the file.
      const check = readLockFile(file);
      if (check && check.pid === pid) return { acquired: true, holder: null };
      return { acquired: false, holder: check };
    }
    throw e;
  }
}

export function releaseLock(file, pid = process.pid) {
  const existing = readLockFile(file);
  if (!existing || existing.pid === pid) {
    try {
      fs.unlinkSync(file);
    } catch {
      /* already gone */
    }
  }
}

export function writeHeartbeat(file, heartbeat) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(heartbeat, null, 2), "utf8");
  fs.renameSync(tmp, file);
}

/** One tick call. Never throws; reports what happened. */
export async function tickOnce({ baseUrl, secret, dryRun, maxRuns, timeoutMs = 240_000 }, fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${baseUrl.replace(/\/$/, "")}/api/agent/tick`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(secret ? { authorization: `Bearer ${secret}` } : {}),
      },
      body: JSON.stringify({ dryRun, maxRuns }),
      signal: controller.signal,
    });
    const body = await res.json().catch(() => ({}));
    if (res.status === 409) return { ok: true, busy: true, status: res.status };
    return { ok: res.ok && body?.ok !== false, status: res.status, body };
  } catch (e) {
    return { ok: false, status: 0, error: String(e?.message ?? e) };
  } finally {
    clearTimeout(timer);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  if (process.env.VERCEL === "1") {
    console.error("[Atharv] refusing to run on Vercel: browser work needs a long-running host");
    process.exit(3);
  }

  const baseUrl = process.env.AGENT_BASE_URL || "http://127.0.0.1:3121";
  const secret = process.env.CRON_SECRET || "";
  const tickMs = Math.max(Number(process.env.AGENT_TICK_MS) || 15_000, 2_000);
  const maxRuns = Math.min(Math.max(Number(process.env.AGENT_MAX_RUNS) || 3, 1), 10);
  const maxFailures = Math.max(Number(process.env.AGENT_MAX_FAILURES) || 12, 1);
  const maxTicks = Math.max(Number(process.env.AGENT_TICKS_MAX) || 0, 0);
  const dryRun = process.env.AGENT_DRY_RUN !== "0";
  const paths = defaultPaths();

  const lock = acquireLock(paths.lock, process.pid, baseUrl);
  if (!lock.acquired) {
    console.error(`[Atharv] another worker is running (pid ${lock.holder?.pid}); exiting`);
    process.exit(2);
  }

  const heartbeat = {
    pid: process.pid,
    state: "starting",
    startedAt: new Date().toISOString(),
    lastTickAt: null,
    lastOk: null,
    ticks: 0,
    consecutiveFailures: 0,
    lastError: null,
    baseUrl,
    dryRun,
  };
  writeHeartbeat(paths.heartbeat, heartbeat);

  let stopping = false;
  const stop = (signal) => {
    if (stopping) return;
    stopping = true;
    console.log(`[Atharv] ${signal}: finishing the current tick, then stopping`);
  };
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));

  heartbeat.state = "running";
  writeHeartbeat(paths.heartbeat, heartbeat);
  console.log(`[Atharv] started pid=${process.pid} base=${baseUrl} tick=${tickMs}ms dryRun=${dryRun}`);

  let backoffTicks = 0;
  while (!stopping) {
    const result = await tickOnce({ baseUrl, secret, dryRun, maxRuns });
    heartbeat.ticks += 1;
    heartbeat.lastTickAt = new Date().toISOString();
    heartbeat.lastOk = result.ok;
    if (result.ok) {
      heartbeat.consecutiveFailures = 0;
      heartbeat.lastError = null;
      backoffTicks = 0;
    } else {
      heartbeat.consecutiveFailures += 1;
      heartbeat.lastError = result.error ?? `HTTP ${result.status}`;
      backoffTicks = Math.min(backoffTicks + 1, maxFailures);
      console.error(`[Atharv] tick failed: ${heartbeat.lastError}`);
    }
    writeHeartbeat(paths.heartbeat, heartbeat);

    if (maxTicks && heartbeat.ticks >= maxTicks) {
      stopping = true;
      break;
    }
    await sleep(result.ok ? tickMs : Math.min(tickMs * 2 ** backoffTicks, 5 * 60_000));
  }

  heartbeat.state = "stopped";
  writeHeartbeat(paths.heartbeat, heartbeat);
  releaseLock(paths.lock, process.pid);
  console.log(`[Atharv] stopped after ${heartbeat.ticks} tick(s)`);
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  main().catch((e) => {
    console.error("[Atharv] fatal:", e?.message ?? e);
    process.exit(1);
  });
}
