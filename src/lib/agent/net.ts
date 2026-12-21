/**
 * HTTP helpers for the extraction engine (step 2).
 * Atharv is the agent's name. Only this browser identity carries it; other
 * app clients keep their own names.
 *
 * Rules enforced here:
 *  - one honest User-Agent that names the bot;
 *  - a hard timeout on every request;
 *  - robots.txt is checked before a page is read;
 *  - auth walls, 403, 429 and CAPTCHA markers are reported, never bypassed.
 */

export type FetchResponse = {
  ok: boolean;
  status: number;
  headers: { get: (name: string) => string | null };
  text: () => Promise<string>;
};

export type FetchLike = (
  url: string,
  init: { method?: string; headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<FetchResponse>;

export const AGENT_UA = "Atharv/1.0 (Nepse data agent; admin contact required)";

export const defaultFetch: FetchLike = (url, init) =>
  fetch(url, init) as unknown as Promise<FetchResponse>;

export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`request timed out after ${ms}ms`);
  }
}

export class BlockedError extends Error {
  constructor(readonly kind: "auth-required" | "forbidden" | "rate-limited" | "captcha", message: string) {
    super(message);
  }
}

/** Look for clear access walls in a response. Returns null when none is found. */
export function detectBlock(status: number, body: string): BlockedError | null {
  if (status === 401) return new BlockedError("auth-required", "login required; automatic access is not allowed");
  if (status === 403) return new BlockedError("forbidden", "access denied (403)");
  if (status === 429) return new BlockedError("rate-limited", "rate limit reached (429); slower schedule needed");
  const head = body.slice(0, 20_000).toLowerCase();
  if (/g-recaptcha|hcaptcha|cf-turnstile|are you a robot|verify you are human/.test(head)) {
    return new BlockedError("captcha", "CAPTCHA present; automatic access is not allowed");
  }
  return null;
}

/** Parse robots.txt into the groups that apply to us. */
export function robotsFor(robotsTxt: string, ua = AGENT_UA): string[] {
  const lines = robotsTxt.split(/\r?\n/).map((l) => l.replace(/#.*$/, "").trim());
  const token = ua.split("/")[0].toLowerCase();
  const groups: Array<{ agents: string[]; rules: string[] }> = [];
  let current: { agents: string[]; rules: string[] } | null = null;
  let inRules = false;

  for (const line of lines) {
    if (!line) continue;
    const [rawKey, ...rest] = line.split(":");
    const key = rawKey.trim().toLowerCase();
    const value = rest.join(":").trim();
    if (key === "user-agent") {
      if (!current || inRules) {
        current = { agents: [], rules: [] };
        groups.push(current);
        inRules = false;
      }
      current.agents.push(value.toLowerCase());
    } else if (key === "disallow" || key === "allow") {
      if (!current) continue;
      inRules = true;
      if (key === "disallow" && value) current.rules.push(value);
    }
  }

  const applies = groups.filter((g) => g.agents.some((a) => a !== "*" && token.includes(a)) || g.agents.includes("*"));
  return applies.flatMap((g) => g.rules);
}

/** True when robots.txt allows this path for us. No file means allowed. */
export function robotsAllows(robotsTxt: string | null, path: string, ua = AGENT_UA): boolean {
  if (!robotsTxt) return true;
  const rules = robotsFor(robotsTxt, ua);
  return !rules.some((rule) => rule !== "/" ? path.startsWith(rule) : true);
}

export type FetchTextOptions = {
  timeoutMs?: number;
  method?: string;
  headers?: Record<string, string>;
};

/** Fetch text with a timeout. Throws TimeoutError when the clock runs out. */
export async function fetchText(
  client: FetchLike,
  url: string,
  opts: FetchTextOptions = {},
): Promise<{ status: number; body: string; contentType: string | null }> {
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await client(url, {
      method: opts.method ?? "GET",
      headers: { "user-agent": AGENT_UA, accept: "*/*", ...(opts.headers ?? {}) },
      signal: controller.signal,
    });
    const body = await res.text();
    return { status: res.status, body, contentType: res.headers.get("content-type") };
  } catch (e) {
    if (controller.signal.aborted || (e as Error)?.name === "AbortError") throw new TimeoutError(timeoutMs);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** One request per host per gap, kept in memory for this process. */
export function createHostLimiter(minGapMs = 1_000) {
  const last = new Map<string, number>();
  return async function wait(host: string, now = Date.now()): Promise<number> {
    const prev = last.get(host) ?? 0;
    const waitMs = Math.max(0, prev + minGapMs - now);
    last.set(host, now + waitMs);
    if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
    return waitMs;
  };
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}
