import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  emptyRegistry,
  loadRegistry,
  RegistryError,
  removeSource,
  runnableSources,
  saveRegistry,
  setEnabled,
  upsertSource,
  validateDefinition,
} from "@/lib/agent/registry";

let dir = "";
let file = "";

const good = {
  id: "example-site",
  name: "Example market site",
  url: "https://example.com/market",
  method: "json-api",
  datasets: ["daily-bars"],
  schedule: { kind: "interval", minutes: 15 },
  rateLimit: { minIntervalMs: 60000, maxPerHour: 20 },
};

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "agent-reg-"));
  file = path.join(dir, "nested", "sources.json");
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe("validateDefinition", () => {
  it("accepts a good source and defaults safely", () => {
    const def = validateDefinition(good);
    expect(def.id).toBe("example-site");
    expect(def.managedBy).toBe("agent");
    expect(def.enabled).toBe(true);
    expect(def.url).toBe("https://example.com/market");
  });

  it("rejects a bad url, bad id, unknown dataset and bad schedule", () => {
    expect(() => validateDefinition({ ...good, url: "not a url" })).toThrow(RegistryError);
    expect(() => validateDefinition({ ...good, id: "Bad Id!" })).toThrow(RegistryError);
    expect(() => validateDefinition({ ...good, datasets: ["prices"] })).toThrow(RegistryError);
    expect(() => validateDefinition({ ...good, schedule: { kind: "daily", time: "25:00" } })).toThrow(RegistryError);
    expect(() => validateDefinition({ ...good, rateLimit: { minIntervalMs: 10, maxPerHour: 0 } })).toThrow(RegistryError);
  });
});

describe("registry file", () => {
  it("returns an empty registry when the file is missing", async () => {
    const reg = await loadRegistry(file);
    expect(reg.sources).toEqual([]);
    expect(reg.version).toBe(1);
  });

  it("adds, updates, disables and removes a source", async () => {
    await upsertSource(good, file);
    let reg = await loadRegistry(file);
    expect(reg.sources).toHaveLength(1);

    await upsertSource({ ...good, name: "Renamed" }, file);
    reg = await loadRegistry(file);
    expect(reg.sources).toHaveLength(1);
    expect(reg.sources[0].name).toBe("Renamed");

    await setEnabled("example-site", false, file);
    reg = await loadRegistry(file);
    expect(reg.sources[0].enabled).toBe(false);
    expect(runnableSources(reg)).toHaveLength(0);

    expect(await removeSource("example-site", file)).toBe(true);
    expect((await loadRegistry(file)).sources).toHaveLength(0);
    expect(await removeSource("missing", file)).toBe(false);
  });

  it("never runs a source owned by an existing collector", async () => {
    const reg = emptyRegistry();
    reg.sources = [
      validateDefinition({ ...good, id: "old-one", managedBy: "existing" }),
      validateDefinition({ ...good, id: "new-one" }),
    ];
    await saveRegistry(reg, file);
    expect(runnableSources(await loadRegistry(file)).map((s) => s.id)).toEqual(["new-one"]);
  });

  it("keeps an explicit mapping, record path and table index", async () => {
    const saved = await upsertSource(
      { ...good, mapping: { symbol: "Symbol", close: "LTP" }, recordPath: "data.content", tableIndex: 1 },
      file,
    );
    expect(saved.mapping).toEqual({ symbol: "Symbol", close: "LTP" });
    expect(saved.recordPath).toBe("data.content");
    expect(saved.tableIndex).toBe(1);
    expect((await loadRegistry(file)).sources[0].mapping?.close).toBe("LTP");
  });

  it("rejects a bad mapping or table index", () => {
    expect(() => validateDefinition({ ...good, mapping: { close: 5 } })).toThrow(RegistryError);
    expect(() => validateDefinition({ ...good, mapping: { close: "" } })).toThrow(RegistryError);
    expect(() => validateDefinition({ ...good, tableIndex: -1 })).toThrow(RegistryError);
    expect(() => validateDefinition({ ...good, tableIndex: 1.5 })).toThrow(RegistryError);
  });

  it("writes a valid JSON file", async () => {
    await upsertSource(good, file);
    const text = await fs.readFile(file, "utf-8");
    expect(JSON.parse(text).sources[0].id).toBe("example-site");
  });
});
