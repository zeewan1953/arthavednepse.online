/**
 * Job state store — a small JSON file, not a new database table.
 *
 * The file is written atomically. On Vercel it goes to /tmp because the
 * project folder is read-only, and the agent does not run there in any case.
 */

import fs from "node:fs/promises";
import path from "node:path";

import type { JobState } from "./types";

function statePath(): string {
  const dir = process.env.VERCEL === "1" ? "/tmp/agent" : path.join(process.cwd(), "data", "agent");
  return path.join(dir, "state.json");
}

export async function readState(): Promise<Record<string, JobState>> {
  try {
    const text = await fs.readFile(statePath(), "utf-8");
    const parsed = JSON.parse(text) as { jobs?: Record<string, JobState> };
    return parsed?.jobs && typeof parsed.jobs === "object" ? parsed.jobs : {};
  } catch {
    return {};
  }
}

export async function writeState(jobs: Record<string, JobState>): Promise<void> {
  const file = statePath();
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify({ updatedAt: new Date().toISOString(), jobs }, null, 2), "utf-8");
  await fs.rename(tmp, file);
}
