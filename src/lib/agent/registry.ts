/**
 * Source registry — the one place an administrator adds a website.
 *
 * Stored as a plain JSON file (config/collection-agent/sources.json), so no
 * database schema change is needed. Every write is atomic (temp file + rename)
 * and every entry is validated before it is saved.
 *
 * Built-in sources are listed with managedBy="existing". They are recorded for
 * visibility only. The agent never runs them, so no existing collector is
 * duplicated.
 */

import fs from "node:fs/promises";
import path from "node:path";

import type { DatasetKind, RegistryFile, Schedule, SourceDefinition, SourceMethod } from "./types";

export const DEFAULT_REGISTRY_PATH = path.join("config", "collection-agent", "sources.json");

const METHODS: SourceMethod[] = ["existing", "json-api", "html", "browser", "dataset"];
const DATASETS: DatasetKind[] = ["daily-bars", "index-daily", "broker-summary", "floorsheet", "news", "fundamentals"];

export class RegistryError extends Error {}

export function emptyRegistry(now = Date.now()): RegistryFile {
  return { version: 1, updatedAt: new Date(now).toISOString(), sources: [] };
}

/** Check one definition. Throws RegistryError with every problem found. */
export function validateDefinition(input: unknown): SourceDefinition {
  const problems: string[] = [];
  const raw = (input ?? {}) as Record<string, unknown>;

  const id = String(raw.id ?? "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(id)) {
    problems.push("id must be 2-40 chars: a-z, 0-9 and dash only");
  }
  const name = String(raw.name ?? "").trim();
  if (!name) problems.push("name is required");

  let url = "";
  try {
    const parsed = new URL(String(raw.url ?? ""));
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      problems.push("url must use http or https");
    }
    url = parsed.toString();
  } catch {
    problems.push("url must be a full website address");
  }

  const method = String(raw.method ?? "json-api") as SourceMethod;
  if (!METHODS.includes(method)) problems.push(`method must be one of ${METHODS.join(", ")}`);

  const datasets = Array.isArray(raw.datasets) ? raw.datasets.map((d) => String(d)) : [];
  if (!datasets.length) problems.push("at least one dataset is required");
  for (const d of datasets) {
    if (!DATASETS.includes(d as DatasetKind)) problems.push(`unknown dataset "${d}"`);
  }

  const schedule = raw.schedule as Schedule | undefined;
  if (!schedule || typeof schedule !== "object") {
    problems.push("schedule is required");
  } else if (schedule.kind === "interval") {
    const minutes = Number(schedule.minutes);
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) {
      problems.push("interval minutes must be 1-1440");
    }
  } else if (schedule.kind === "daily") {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(schedule.time))) {
      problems.push('daily time must look like "15:30"');
    }
  } else {
    problems.push("schedule kind must be interval or daily");
  }

  const rateIn = (raw.rateLimit ?? {}) as Record<string, unknown>;
  const minIntervalMs = Number(rateIn.minIntervalMs ?? 60_000);
  const maxPerHour = Number(rateIn.maxPerHour ?? 30);
  if (!Number.isFinite(minIntervalMs) || minIntervalMs < 1_000) problems.push("rateLimit.minIntervalMs must be >= 1000");
  if (!Number.isFinite(maxPerHour) || maxPerHour < 1 || maxPerHour > 3_600) problems.push("rateLimit.maxPerHour must be 1-3600");

  const managedBy = raw.managedBy === "existing" ? "existing" : "agent";
  const requiresBrowser = method === "browser" ? true : raw.requiresBrowser === true;

  // Optional extraction settings. Mapping values must name a source field.
  const mappingIn = raw.mapping;
  let mapping: Record<string, string> | undefined;
  if (mappingIn != null) {
    if (typeof mappingIn !== "object" || Array.isArray(mappingIn)) {
      problems.push("mapping must be an object of internal field -> source field");
    } else {
      const clean: Record<string, string> = {};
      for (const [k, v] of Object.entries(mappingIn as Record<string, unknown>)) {
        if (typeof v !== "string" || !v.trim()) problems.push(`mapping.${k} must be a non-empty source field name`);
        else clean[k] = v.trim();
      }
      mapping = clean;
    }
  }
  const recordPath = raw.recordPath == null ? undefined : String(raw.recordPath).trim();
  if (raw.recordPath != null && !recordPath) problems.push("recordPath must not be empty");
  const tableIndex = raw.tableIndex == null ? undefined : Number(raw.tableIndex);
  if (tableIndex != null && (!Number.isInteger(tableIndex) || tableIndex < 0)) {
    problems.push("tableIndex must be a whole number >= 0");
  }

  const waitForSelector = raw.waitForSelector == null ? undefined : String(raw.waitForSelector).trim();
  if (raw.waitForSelector != null && !waitForSelector) problems.push("waitForSelector must not be empty");

  let pagination: { nextSelector: string; maxPages: number } | undefined;
  if (raw.pagination != null) {
    const p = raw.pagination as Record<string, unknown>;
    const nextSelector = String(p?.nextSelector ?? "").trim();
    const maxPages = Number(p?.maxPages ?? 2);
    if (!nextSelector) problems.push("pagination.nextSelector is required");
    if (!Number.isInteger(maxPages) || maxPages < 2 || maxPages > 10) problems.push("pagination.maxPages must be 2-10");
    if (nextSelector && Number.isInteger(maxPages) && maxPages >= 2 && maxPages <= 10) pagination = { nextSelector, maxPages };
  }

  if (problems.length) throw new RegistryError(problems.join("; "));

  const stamp = new Date().toISOString();
  return {
    id,
    name,
    url,
    enabled: raw.enabled !== false,
    managedBy,
    method,
    datasets: datasets as DatasetKind[],
    schedule: schedule as Schedule,
    rateLimit: { minIntervalMs, maxPerHour },
    requiresBrowser,
    mapping,
    recordPath,
    tableIndex,
    waitForSelector,
    pagination,
    notes: raw.notes == null ? undefined : String(raw.notes),
    createdAt: raw.createdAt ? String(raw.createdAt) : stamp,
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : stamp,
  };
}

export async function loadRegistry(file = DEFAULT_REGISTRY_PATH): Promise<RegistryFile> {
  try {
    const text = await fs.readFile(path.resolve(process.cwd(), file), "utf-8");
    const parsed = JSON.parse(text) as RegistryFile;
    if (!parsed || !Array.isArray(parsed.sources)) return emptyRegistry();
    return { version: 1, updatedAt: String(parsed.updatedAt ?? ""), sources: parsed.sources };
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === "ENOENT") return emptyRegistry();
    throw e;
  }
}

export async function saveRegistry(reg: RegistryFile, file = DEFAULT_REGISTRY_PATH): Promise<void> {
  const target = path.resolve(process.cwd(), file);
  await fs.mkdir(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.tmp`;
  const body: RegistryFile = { version: 1, updatedAt: new Date().toISOString(), sources: reg.sources };
  await fs.writeFile(tmp, JSON.stringify(body, null, 2), "utf-8");
  await fs.rename(tmp, target);
}

/** Add one source, or replace the entry with the same id. */
export async function upsertSource(input: unknown, file = DEFAULT_REGISTRY_PATH): Promise<SourceDefinition> {
  const next = validateDefinition(input);
  const reg = await loadRegistry(file);
  const index = reg.sources.findIndex((s) => s.id === next.id);
  if (index >= 0) {
    next.createdAt = reg.sources[index].createdAt;
    next.updatedAt = new Date().toISOString();
    reg.sources[index] = next;
  } else {
    reg.sources.push(next);
  }
  await saveRegistry(reg, file);
  return next;
}

/** Turn one source on or off. */
export async function setEnabled(id: string, enabled: boolean, file = DEFAULT_REGISTRY_PATH): Promise<SourceDefinition> {
  const reg = await loadRegistry(file);
  const found = reg.sources.find((s) => s.id === id);
  if (!found) throw new RegistryError(`source "${id}" not found`);
  found.enabled = enabled;
  found.updatedAt = new Date().toISOString();
  await saveRegistry(reg, file);
  return found;
}

export async function removeSource(id: string, file = DEFAULT_REGISTRY_PATH): Promise<boolean> {
  const reg = await loadRegistry(file);
  const before = reg.sources.length;
  reg.sources = reg.sources.filter((s) => s.id !== id);
  if (reg.sources.length === before) return false;
  await saveRegistry(reg, file);
  return true;
}

/** Sources the agent may run: enabled and not owned by an older collector. */
export function runnableSources(reg: RegistryFile): SourceDefinition[] {
  return reg.sources.filter((s) => s.enabled && s.managedBy === "agent");
}
