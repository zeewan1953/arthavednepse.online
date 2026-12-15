/**
 * Playwright worker client (step 3).
 *
 * The heavy browser runs in a child process, never in the app process. This
 * file only writes one JSON request, waits with a hard limit, and kills the
 * whole process tree on timeout so a stuck page cannot hold a slot.
 */

import { spawn } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { AGENT_UA } from "../net";
import type { BrowserEngine, BrowserRenderRequest, BrowserRenderResult } from "./types";

const MAX_STDOUT = 12 * 1024 * 1024;

function workerPath(): string {
  return path.join(process.cwd(), "scripts", "agent-browser-worker.mjs");
}

/** True only when the worker script and the Playwright package are present. */
export function browserAvailable(): boolean {
  if (process.env.AGENT_BROWSER === "off") return false;
  try {
    return fs.existsSync(workerPath()) && fs.existsSync(path.join(process.cwd(), "node_modules", "playwright", "package.json"));
  } catch {
    return false;
  }
}

function killTree(pid: number): void {
  try {
    if (process.platform === "win32") {
      spawn("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    } else {
      process.kill(-pid, "SIGKILL");
    }
  } catch {
    /* the process may already be gone */
  }
}

export const playwrightEngine: BrowserEngine = (request: BrowserRenderRequest) =>
  new Promise<BrowserRenderResult>((resolve) => {
    const worker = workerPath();
    if (!browserAvailable()) {
      resolve({ ok: false, pages: [], error: "browser worker is not available", errorKind: "worker", notes: [] });
      return;
    }

    const timeoutMs = Math.min(Math.max(Number(request.timeoutMs) || 45_000, 1_000), 120_000);
    const hardLimit = timeoutMs + 20_000;
    // A small env keeps secrets out of the browser process.
    const env: NodeJS.ProcessEnv = {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      USERPROFILE: process.env.USERPROFILE,
      TEMP: process.env.TEMP,
      TMP: process.env.TMP,
      NODE_ENV: process.env.NODE_ENV,
    };
    const child = spawn(process.execPath, [worker], {
      cwd: process.cwd(),
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
      env,
    }) as ChildProcessWithoutNullStreams;

    let out = "";
    let err = "";
    let settled = false;
    let killed = false;

    const finish = (result: BrowserRenderResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const timer = setTimeout(() => {
      killed = true;
      killTree(child.pid ?? 0);
      finish({ ok: false, pages: [], error: `browser worker timed out after ${hardLimit}ms`, errorKind: "timeout", notes: [] });
    }, hardLimit);

    child.stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString("utf8");
      if (out.length > MAX_STDOUT) {
        killed = true;
        killTree(child.pid ?? 0);
        finish({ ok: false, pages: [], error: "browser output exceeded the size limit", errorKind: "worker", notes: [] });
      }
    });
    child.stderr.on("data", (chunk: Buffer) => {
      err = (err + chunk.toString("utf8")).slice(-4_000);
    });
    child.on("error", (e) => finish({ ok: false, pages: [], error: `worker failed to start: ${e.message}`, errorKind: "launch", notes: [] }));
    child.on("close", () => {
      if (killed) return;
      try {
        const parsed = JSON.parse(out) as BrowserRenderResult;
        finish({ ...parsed, notes: [...(parsed.notes ?? []), ...(err ? [`stderr: ${err.slice(-500)}`] : [])] });
      } catch {
        finish({
          ok: false,
          pages: [],
          error: `worker returned no valid result${err ? `: ${err.slice(-500)}` : ""}`,
          errorKind: "worker",
          notes: [],
        });
      }
    });

    child.stdin.write(
      JSON.stringify({
        url: request.url,
        timeoutMs,
        waitForSelector: request.waitForSelector,
        waitMs: request.waitMs,
        pagination: request.pagination,
        userAgent: AGENT_UA,
      }),
    );
    child.stdin.end();
  });
