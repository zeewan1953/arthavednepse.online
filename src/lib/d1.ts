import "server-only";

/**
 * Minimal Cloudflare D1 adapter with the subset of the @libsql/client shape
 * the app uses (execute, batch). It lets the existing SQLite SQL run on D1
 * without changing queries. Outside a Worker (local dev/build) the binding is
 * missing and callers fall back to the existing local database path.
 */

type D1Prepared = {
  bind: (...args: unknown[]) => D1Prepared;
  all: () => Promise<{ results?: Record<string, unknown>[]; meta?: { changes?: number } }>;
};

export type D1DatabaseLike = {
  prepare: (sql: string) => D1Prepared;
  batch: (statements: D1Prepared[]) => Promise<Array<{ results?: Record<string, unknown>[]; meta?: { changes?: number } }>>;
};

type SqlArg = string | number | bigint | boolean | null | undefined | Uint8Array | ArrayBuffer | Date;

function normalizeArgs(args: unknown): SqlArg[] {
  if (args == null) return [];
  if (Array.isArray(args)) return args as SqlArg[];
  if (typeof args === "object") return Object.values(args as Record<string, unknown>) as SqlArg[];
  return [];
}

function toD1Value(v: unknown): unknown {
  if (v === undefined) return null;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (v instanceof Date) return v.toISOString();
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  return v;
}

function parseStatement(q: unknown, extraArgs?: unknown): { sql: string; args: unknown[] } {
  if (typeof q === "string") return { sql: q, args: normalizeArgs(extraArgs) };
  const o = q as { sql: string; args?: unknown };
  return { sql: o.sql, args: normalizeArgs(o.args) };
}

export function getD1Binding(name: string): D1DatabaseLike | null {
  try {
    // Loaded lazily so local Next.js runs without a Cloudflare context.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("@opennextjs/cloudflare") as {
      getCloudflareContext?: () => { env?: Record<string, unknown> };
    };
    const ctx = mod.getCloudflareContext?.();
    const binding = ctx?.env?.[name] as D1DatabaseLike | undefined;
    if (binding && typeof binding.prepare === "function") return binding;
  } catch {
    /* not running inside a Cloudflare Worker */
  }
  return null;
}

export function createD1CompatClient(binding: D1DatabaseLike) {
  return {
    async execute(q: unknown, extraArgs?: unknown) {
      const { sql, args } = parseStatement(q, extraArgs);
      const stmt = binding.prepare(sql);
      const bound = args.length ? stmt.bind(...args.map(toD1Value)) : stmt;
      const res = await bound.all();
      return {
        rows: res.results ?? [],
        rowsAffected: res.meta?.changes ?? 0,
        columns: [],
      };
    },
    async batch(statements: unknown[]) {
      const prepared = statements.map((s) => {
        const { sql, args } = parseStatement(s);
        const stmt = binding.prepare(sql);
        return args.length ? stmt.bind(...args.map(toD1Value)) : stmt;
      });
      const out = await binding.batch(prepared);
      return out.map((r) => ({
        rows: r.results ?? [],
        rowsAffected: r.meta?.changes ?? 0,
        columns: [],
      }));
    },
  };
}

export function getD1Client(name: string) {
  const binding = getD1Binding(name);
  if (!binding) return null;
  return createD1CompatClient(binding) as unknown as import("@libsql/client").Client;
}
