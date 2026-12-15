import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

/** Atharv — the data collection agent. One name for logs and user messages. */
export const AGENT_NAME = "Atharv";

/**
 * Production detection for the auth guard.
 * `NODE_ENV=production` is the normal signal. A hosted production deploy
 * also counts: Vercel sets `VERCEL_ENV=production` for real traffic (preview
 * and development deploys stay `preview`/`development` and keep dev rules).
 */
function isProductionEnv(): boolean {
  if (process.env.NODE_ENV === "production") return true;
  const vercelEnv = (process.env.VERCEL_ENV ?? "").toLowerCase();
  return vercelEnv === "production";
}

/**
 * Guard for Atharv routes. Fails closed: in production, a missing or empty
 * CRON_SECRET denies every request, and a set secret demands the exact
 * bearer credential. The compare runs on fixed-length hashes, so timing
 * cannot leak the secret, and the secret never reaches a log or a message.
 * Outside production, local use without a secret is allowed; a set secret is
 * still required.
 */
export function agentAuthorized(req: NextRequest): boolean {
  const secret = (process.env.CRON_SECRET ?? "").trim();
  if (!secret) return !isProductionEnv();
  const header = req.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(secret).digest();
  return given.length > 0 && timingSafeEqual(a, b);
}

export function unauthorized(): Response {
  return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
}
