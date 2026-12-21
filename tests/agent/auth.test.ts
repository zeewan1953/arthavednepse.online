/**
 * Atharv auth regression tests (audit defect G, now approved).
 *
 * Rule: in production the guard fails closed — with no CRON_SECRET every
 * request is denied. In development and test, local use without a secret
 * stays allowed, and a set secret is always required.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { NextRequest } from "next/server";

import { agentAuthorized } from "@/lib/agent/http";

const prevEnv = { ...process.env };

function reqWith(auth?: string): NextRequest {
  const headers = new Headers();
  if (auth) headers.set("authorization", auth);
  return { headers } as unknown as NextRequest;
}

function setEnv(nodeEnv: string | undefined, secret: string | undefined) {
  const env = process.env as Record<string, string | undefined>;
  if (nodeEnv === undefined) delete env.NODE_ENV;
  else env.NODE_ENV = nodeEnv;
  if (secret === undefined) delete env.CRON_SECRET;
  else env.CRON_SECRET = secret;
  delete env.VERCEL_ENV;
}

afterEach(() => {
  process.env = { ...prevEnv };
});

describe("agentAuthorized in production", () => {
  it("denies every request when CRON_SECRET is missing", () => {
    setEnv("production", undefined);
    expect(agentAuthorized(reqWith())).toBe(false);
    expect(agentAuthorized(reqWith("Bearer anything"))).toBe(false);
  });

  it("denies every request when CRON_SECRET is empty or blank", () => {
    setEnv("production", "");
    expect(agentAuthorized(reqWith("Bearer "))).toBe(false);
    setEnv("production", "   ");
    expect(agentAuthorized(reqWith("Bearer    "))).toBe(false);
  });

  it("denies a missing or incorrect credential", () => {
    setEnv("production", "s3cret-value");
    expect(agentAuthorized(reqWith())).toBe(false);
    expect(agentAuthorized(reqWith("Bearer wrong"))).toBe(false);
    expect(agentAuthorized(reqWith("Bearer s3cret"))).toBe(false);
    expect(agentAuthorized(reqWith("Basic s3cret-value"))).toBe(false);
  });

  it("allows only the exact bearer credential", () => {
    setEnv("production", "s3cret-value");
    expect(agentAuthorized(reqWith("Bearer s3cret-value"))).toBe(true);
  });
});

describe("agentAuthorized in development and test", () => {
  it("allows local use without a secret", () => {
    setEnv("development", undefined);
    expect(agentAuthorized(reqWith())).toBe(true);
    setEnv("test", undefined);
    expect(agentAuthorized(reqWith())).toBe(true);
  });

  it("still requires the credential when a secret is set", () => {
    setEnv("development", "dev-secret");
    expect(agentAuthorized(reqWith())).toBe(false);
    expect(agentAuthorized(reqWith("Bearer nope"))).toBe(false);
    expect(agentAuthorized(reqWith("Bearer dev-secret"))).toBe(true);
    setEnv("test", "test-secret");
    expect(agentAuthorized(reqWith("Bearer test-secret"))).toBe(true);
  });
});

describe("every agent route is guarded", () => {
  it("each exported handler checks agentAuthorized before any other work", async () => {
    const root = path.join(process.cwd(), "src", "app", "api", "agent");
    const files: string[] = [];
    async function walk(dir: string) {
      for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) await walk(full);
        else if (entry.name === "route.ts") files.push(full);
      }
    }
    await walk(root);
    expect(files.length).toBeGreaterThanOrEqual(11);

    const unguarded: string[] = [];
    for (const file of files) {
      const text = await fs.readFile(file, "utf-8");
      const handlers = [...text.matchAll(/export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\s*\(/g)];
      const guards = [...text.matchAll(/agentAuthorized\(req\)/g)];
      if (handlers.length === 0 || guards.length < handlers.length) {
        unguarded.push(`${path.relative(root, file)}: ${handlers.length} handler(s), ${guards.length} guard(s)`);
        continue;
      }
      // The guard for a handler must sit inside that handler, before the next one.
      for (let i = 0; i < handlers.length; i++) {
        const start = handlers[i].index ?? 0;
        const end = i + 1 < handlers.length ? (handlers[i + 1].index ?? text.length) : text.length;
        const slice = text.slice(start, end);
        const guardAt = slice.indexOf("agentAuthorized(req)");
        if (guardAt < 0 || guardAt > 300) {
          unguarded.push(`${path.relative(root, file)}: ${handlers[i][1]} not guarded first`);
        }
      }
    }
    expect(unguarded).toEqual([]);
  });
});
