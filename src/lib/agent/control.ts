/**
 * Administrator pause/resume controls (step 4).
 *
 * Stored in a small JSON file, not a database table, so no schema change is
 * needed. The worker reads it on every tick.
 */

import fs from "node:fs/promises";
import path from "node:path";

export type ControlState = {
  pausedAll: boolean;
  paused: string[];
  updatedAt: string;
};

export const EMPTY_CONTROL: ControlState = { pausedAll: false, paused: [], updatedAt: "" };

function controlPath(): string {
  const dir = process.env.VERCEL === "1" ? "/tmp/agent" : path.join(process.cwd(), "data", "agent");
  return path.join(dir, "control.json");
}

export async function readControl(file = controlPath()): Promise<ControlState> {
  try {
    const text = await fs.readFile(file, "utf-8");
    const parsed = JSON.parse(text) as Partial<ControlState>;
    return {
      pausedAll: parsed.pausedAll === true,
      paused: Array.isArray(parsed.paused) ? parsed.paused.map(String) : [],
      updatedAt: String(parsed.updatedAt ?? ""),
    };
  } catch {
    return { ...EMPTY_CONTROL };
  }
}

export async function writeControl(next: ControlState, file = controlPath()): Promise<ControlState> {
  const dir = path.dirname(file);
  await fs.mkdir(dir, { recursive: true });
  const body: ControlState = {
    pausedAll: next.pausedAll === true,
    paused: [...new Set(next.paused.filter(Boolean))].sort(),
    updatedAt: new Date().toISOString(),
  };
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(body, null, 2), "utf-8");
  await fs.rename(tmp, file);
  return body;
}

export function isPaused(control: ControlState, sourceId: string): boolean {
  return control.pausedAll || control.paused.includes(sourceId);
}

export type ControlAction = "pause-all" | "resume-all" | "pause" | "resume";

export async function applyAction(
  control: ControlState,
  action: ControlAction,
  sourceId?: string,
  file = controlPath(),
): Promise<ControlState> {
  const next: ControlState = { ...control, paused: [...control.paused] };
  switch (action) {
    case "pause-all":
      next.pausedAll = true;
      break;
    case "resume-all":
      next.pausedAll = false;
      next.paused = [];
      break;
    case "pause": {
      if (!sourceId) throw new Error("sourceId is required to pause one source");
      next.paused = [...new Set([...next.paused, sourceId])];
      break;
    }
    case "resume": {
      if (!sourceId) throw new Error("sourceId is required to resume one source");
      next.paused = next.paused.filter((id) => id !== sourceId);
      break;
    }
    default:
      throw new Error(`unknown action "${action}"`);
  }
  return writeControl(next, file);
}
