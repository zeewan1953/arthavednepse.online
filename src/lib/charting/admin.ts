import "server-only";

/**
 * Guard for chart admin routes.
 *
 * If CRON_SECRET is set, the caller must send `Authorization: Bearer <secret>`.
 * With no secret, only a loopback caller (this PC) may use the route.
 */
export function isChartAdmin(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (secret) return auth === `Bearer ${secret}`;
  // A production build must never accept an unauthenticated admin call: the
  // Host header can be forged by any client.
  if (process.env.NODE_ENV === "production") return false;

  const isLoop = (v: string | null) => {
    if (!v) return true;
    const first = v.split(",")[0].trim();
    return first === "127.0.0.1" || first === "::1" || first === "localhost" || first === "::ffff:127.0.0.1";
  };
  // Next.js adds x-forwarded-* even for a local call. A proxy or tunnel adds a
  // non-loopback address, and those requests are not local.
  if (!isLoop(req.headers.get("x-forwarded-for"))) return false;
  if (!isLoop(req.headers.get("x-real-ip"))) return false;

  try {
    const host = new URL(req.url).hostname;
    return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
  } catch {
    return false;
  }
}
