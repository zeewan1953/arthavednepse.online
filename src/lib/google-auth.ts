/**
 * Google sign-in configuration.
 *
 * Only the OAuth client ID is used in the app. The client ID is public.
 * The client secret is never used or read here, so it stays on the server
 * (and is not needed at all for the Google Identity Services flow).
 *
 * Origins are driven by env so local and live sites work without code edits:
 *   NEXT_PUBLIC_AUTH_ORIGINS  comma list, e.g.
 *     "http://localhost:3121,https://axtionnepse.vercel.app"
 *   NEXT_PUBLIC_AUTH_ORIGIN   single fallback origin (optional)
 *   NEXT_PUBLIC_APP_URL       older single fallback (optional)
 */

const trimSlash = (value: string) => value.trim().replace(/\/+$/, "");

export const GOOGLE_CLIENT_ID = (
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ??
  process.env.GOOGLE_CLIENT_ID ??
  ""
).trim();

/** Every origin that may host the sign-in page. */
export function authOrigins(): string[] {
  const list = (process.env.NEXT_PUBLIC_AUTH_ORIGINS ?? "")
    .split(",")
    .map(trimSlash)
    .filter(Boolean);
  if (list.length) return list;

  const single = trimSlash(
    process.env.NEXT_PUBLIC_AUTH_ORIGIN ?? process.env.NEXT_PUBLIC_APP_URL ?? ""
  );
  return single ? [single] : [];
}

/**
 * Pick the origin to use right now.
 * 1. The current browser origin, when it is in the env list (or the list is empty).
 * 2. The first origin from the env list.
 * 3. The current origin anyway, so a new domain works before env is updated.
 */
export function resolveAuthOrigin(current?: string): string {
  const here = trimSlash(
    current ?? (typeof window !== "undefined" ? window.location.origin : "")
  );
  const list = authOrigins();

  if (here && (list.length === 0 || list.includes(here))) return here;
  if (list.length > 0) return list[0];
  return here;
}

/** Redirect target used when Google runs the redirect flow instead of popup. */
export function googleRedirectUri(current?: string): string {
  return `${resolveAuthOrigin(current)}/api/auth/google`;
}

/** True when the client ID looks usable. */
export function hasGoogleClientId(): boolean {
  return GOOGLE_CLIENT_ID.length > 0 && !GOOGLE_CLIENT_ID.includes("your-client-id");
}
