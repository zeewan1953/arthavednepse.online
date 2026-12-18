// Edge-safe signed cookie that records Terms acceptance. The middleware can
// verify it without a database call; the database remains the source of truth.
export const TERMS_COOKIE = "an_terms";
export const TERMS_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

function secret(): string {
  return process.env.AUTH_SECRET ?? process.env.TURSO_AUTH_TOKEN ?? "dev-secret";
}

function b64url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hmac(payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return b64url(sig);
}

export async function signTermsToken(uid: string, version: string): Promise<string> {
  const body = JSON.stringify({ uid, v: version, exp: Date.now() + TERMS_COOKIE_MAX_AGE * 1000 });
  const payload = b64url(new TextEncoder().encode(body).buffer);
  const sig = await hmac(payload);
  return `${payload}.${sig}`;
}

export async function verifyTermsToken(token: string | undefined | null): Promise<{ uid: string; version: string } | null> {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = await hmac(payload);
  if (expected !== sig) return null;
  try {
    const body = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    if (!body?.uid || !body?.v || !body?.exp) return null;
    if (Number(body.exp) < Date.now()) return null;
    return { uid: body.uid, version: body.v };
  } catch {
    return null;
  }
}
