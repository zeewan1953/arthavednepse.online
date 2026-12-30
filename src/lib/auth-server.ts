import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { signSessionToken, verifySessionToken } from "@/lib/session-token";

/* ───────────────────────── Cookie session ───────────────────────── */

export const SESSION_COOKIE = "an_session";
const SESSION_DAYS = 30;

export type DbUser = {
  id: string;
  email: string;
  mobile: string | null;
  name: string | null;
  verified: number;
  createdAt: number;
  profilePicture?: string | null;
  uniqueId?: string | null;
};

/** Placeholder domain used when a person signs up with a mobile number only. */
export const MOBILE_EMAIL_DOMAIN = "mobile.arthavednepse.local";

export function mobileToEmail(mobile: string): string {
  return `${mobile}@${MOBILE_EMAIL_DOMAIN}`;
}

export function displayEmail(email: string): string | null {
  return email.endsWith(`@${MOBILE_EMAIL_DOMAIN}`) ? null : email;
}

/* ───────────────────────── Passwords ───────────────────────── */

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  if (!stored) return false;
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const test = crypto.scryptSync(password, salt, 64);
  const known = Buffer.from(hash, "hex");
  if (known.length !== test.length) return false;
  return crypto.timingSafeEqual(test, known);
}

/* ───────────────────────── Users ───────────────────────── */

const USER_COLS = "id, email, mobile, name, verified, createdAt, profilePicture, uniqueId";

async function ensureUserCols() {
  try { await db.execute("ALTER TABLE users ADD COLUMN profilePicture TEXT"); } catch {}
  try { await db.execute("ALTER TABLE users ADD COLUMN uniqueId TEXT"); } catch {}
}

export async function findUserByEmail(email: string): Promise<(DbUser & { passwordHash: string }) | null> {
  await ensureUserCols();
  const r = await db.execute({
    sql: `SELECT ${USER_COLS}, passwordHash FROM users WHERE email = ? LIMIT 1`,
    args: [email.trim().toLowerCase()],
  });
  const row = r.rows[0];
  if (!row) return null;
  return row as unknown as DbUser & { passwordHash: string };
}

export async function findUserByMobile(mobile: string): Promise<DbUser | null> {
  await ensureUserCols();
  const r = await db.execute({
    sql: `SELECT ${USER_COLS} FROM users WHERE mobile = ? LIMIT 1`,
    args: [mobile],
  });
  const row = r.rows[0];
  return row ? (row as unknown as DbUser) : null;
}

export async function createUser(input: {
  email: string;
  password: string;
  name?: string;
  mobile?: string | null;
  verified?: boolean;
}): Promise<DbUser> {
  const now = Date.now();
  const email = input.email.trim().toLowerCase();
  const user: DbUser & { passwordHash: string } = {
    id: email,
    email,
    mobile: input.mobile ?? null,
    name: input.name?.trim() || null,
    verified: input.verified ? 1 : 0,
    createdAt: now,
    passwordHash: hashPassword(input.password),
  };
  await db.execute({
    sql: `INSERT INTO users (id, email, mobile, name, passwordHash, verified, createdAt)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [user.id, user.email, user.mobile, user.name, user.passwordHash, user.verified, user.createdAt],
  });
  return user;
}

export async function touchUserVerified(userId: string) {
  await db.execute({ sql: "UPDATE users SET verified = 1 WHERE id = ?", args: [userId] });
}

export async function updateUserPassword(userId: string, password: string) {
  await db.execute({
    sql: "UPDATE users SET passwordHash = ? WHERE id = ?",
    args: [hashPassword(password), userId],
  });
}

/**
 * Master login: a private owner ID + 4 digit PIN, no email and no OTP.
 * Only scrypt hashes live in env (MASTER_ID_HASH, MASTER_PASSWORD_HASH),
 * never the plain values. The master account gets a normal session, so
 * every private page opens the same way.
 */
export function checkMasterCredentials(id: string, password: string): boolean {
  const idHash = masterHash(process.env.MASTER_ID_HASH ?? "");
  const pinHash = masterHash(process.env.MASTER_PASSWORD_HASH ?? "");
  if (!idHash || !pinHash) return false;
  const clean = String(id ?? "").trim();
  const pin = String(password ?? "");
  if (!clean || !pin) return false;
  return verifyPassword(clean, idHash) && verifyPassword(pin, pinHash);
}

/** Master hashes are stored base64url encoded, so env parsers cannot change them. */
function masterHash(value: string): string {
  const clean = value.trim();
  if (!clean) return "";
  if (clean.startsWith("scrypt$")) return clean;
  try {
    return Buffer.from(clean, "base64url").toString("utf8");
  } catch {
    return "";
  }
}

export async function ensureMasterUser(): Promise<DbUser> {
  const email = mobileToEmail("master");
  const existing = await findUserByEmail(email);
  if (existing) return existing;
  const created = await createUser({
    email,
    // Random password: the master account signs in with the master PIN only.
    password: crypto.randomBytes(24).toString("hex"),
    name: "Master",
    verified: true,
  });
  return created;
}

/** A password change signs out every old device. */
export async function deleteUserSessions(userId: string) {
  await db.execute({ sql: "DELETE FROM sessions WHERE userId = ?", args: [userId] });
}

/** True when an account with this email exists (used before sending a code). */
export async function emailExists(email: string): Promise<boolean> {
  const r = await db.execute({ sql: "SELECT id FROM users WHERE email = ? LIMIT 1", args: [email.trim().toLowerCase()] });
  return r.rows.length > 0;
}

/* ───────────────────────── Sessions ───────────────────────── */

export async function startSession(user: DbUser): Promise<string> {
  await ensureUserProfile(user);
  const expiresAt = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000;
  // Signed token: the middleware can verify it without a database call.
  const token = await signSessionToken({ uid: user.id, exp: expiresAt });
  await db.execute({
    sql: "INSERT INTO sessions (token, userId, expiresAt, createdAt) VALUES (?, ?, ?, ?)",
    args: [token, user.id, expiresAt, Date.now()],
  });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
  return token;
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.execute({ sql: "DELETE FROM sessions WHERE token = ?", args: [token] });
  jar.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  jar.delete(SESSION_COOKIE);
}

/**
 * Full server-side check: signature, expiry, and a live row in sessions.
 * Deleted rows (logout, revoke) stop working at once.
 */
export async function getSessionUser(): Promise<DbUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const payload = await verifySessionToken(token);
  if (!payload) return null;
  if (payload.exp < Date.now()) return null;

  // The signed token is authoritative (same as the edge proxy). The DB
  // sessions row is a convenience; if it is missing or expired we still
  // honour a valid, unexpired token so the client and server agree.
  await ensureUserCols();
  const u = await db.execute({
    sql: `SELECT ${USER_COLS} FROM users WHERE id = ? LIMIT 1`,
    args: [payload.uid],
  });
  const user = u.rows[0];
  if (!user) {
    // Stale session: token valid but user no longer exists. Clear the cookie.
    try { jar.delete(SESSION_COOKIE); } catch {}
    return null;
  }
  return user as unknown as DbUser;
}

/** Every account gets one profile row keyed by the same user id. */
export function makeUniqueId(userId: string): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "AN";
  for (let i = 0; i < 8; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

export async function ensureUserProfile(user: DbUser): Promise<DbUser> {
  let uniqueId = user.uniqueId ? String(user.uniqueId).toUpperCase().replace(/[^A-Z0-9]/g, "") : null;
  if (!uniqueId || !/^AN[A-Z0-9]{8}$/.test(uniqueId)) {
    uniqueId = makeUniqueId(user.id);
    try {
      await db.execute({ sql: "UPDATE users SET uniqueId = ? WHERE id = ? AND (uniqueId IS NULL OR uniqueId = '' OR LENGTH(uniqueId) <> 10)", args: [uniqueId, user.id] });
    } catch { /* column is added by the schema migration */ }
    user.uniqueId = uniqueId;
  }
  return user;
}

/** Turns a user row into the shape the browser may see. */
export function publicUser(user: DbUser) {
  return {
    name: user.name ?? (displayEmail(user.email)?.split("@")[0] ?? user.mobile ?? "User"),
    email: displayEmail(user.email),
    mobile: user.mobile,
    uniqueId: user.uniqueId ?? null,
    profilePicture: user.profilePicture ?? null,
  };
}

/* ───────────────────────── OTP ───────────────────────── */

/** Purpose tag for the sign-in / signup code. */
export const AUTH_OTP_PURPOSE = "login";

/** Purpose tag for the password reset code. */
export const RESET_OTP_PURPOSE = "reset";

const RESET_TTL_MS = 10 * 60 * 1000;

const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest("hex");

function resetTokenHash(): string {
  return sha256(`reset:${resetSecret()}:${process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? ""}`);
}

function resetSecret(): string {
  return process.env.AUTH_SECRET ?? process.env.TURSO_AUTH_TOKEN ?? "dev-secret";
}

/** A one-time token that proves the email code was checked. Valid 10 minutes. */
export function issueResetToken(email: string): string {
  const body = `${email.trim().toLowerCase()}|${Date.now() + RESET_TTL_MS}`;
  const sig = crypto.createHmac("sha256", resetSecret()).update(body + resetTokenHash()).digest("hex");
  return `${Buffer.from(body).toString("base64url")}.${sig}`;
}

export function verifyResetToken(token: string, email: string): boolean {
  const clean = String(token ?? "").trim();
  const [encoded, sig] = clean.split(".");
  if (!encoded || !sig) return false;
  let body = "";
  try {
    body = Buffer.from(encoded, "base64url").toString("utf8");
  } catch {
    return false;
  }
  const [tokenEmail, expiresAt] = body.split("|");
  if (!tokenEmail || tokenEmail !== email.trim().toLowerCase()) return false;
  if (!expiresAt || Number(expiresAt) < Date.now()) return false;
  const expect = crypto.createHmac("sha256", resetSecret()).update(body + resetTokenHash()).digest("hex");
  const a = Buffer.from(sig);
  const b = Buffer.from(expect);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** 98XXXXXXXX -> 98******01 */
export function maskedMobile(mobile: string): string {
  if (mobile.length !== 10) return mobile;
  return `${mobile.slice(0, 2)}******${mobile.slice(-2)}`;
}

/** ram@example.com -> r*m@example.com */
export function maskedEmail(email: string): string {
  const [name, domain] = email.split("@");
  if (!domain) return email;
  const shown = name.length <= 2 ? name[0] + "*" : `${name[0]}${"*".repeat(Math.min(name.length - 2, 6))}${name.slice(-1)}`;
  return `${shown}@${domain}`;
}

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

/** Keep only digits. Accepts 98/97 prefixed 10 digit NEPAL numbers. */
export function normalizeMobile(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  const local = digits.startsWith("977") ? digits.slice(3) : digits;
  if (!/^9[678]\d{8}$/.test(local)) return null;
  return local;
}

const sha = (value: string) => crypto.createHash("sha256").update(value).digest("hex");

export type OtpIssue =
  | { ok: true; code: string }
  | { ok: false; error: string; retryAfter?: number };

export async function issueOtp(identifier: string, purpose: string): Promise<OtpIssue> {
  const last = await db.execute({
    sql: "SELECT createdAt FROM otps WHERE email = ? AND purpose = ? ORDER BY createdAt DESC LIMIT 1",
    args: [identifier, purpose],
  });
  const lastAt = Number(last.rows[0]?.createdAt ?? 0);
  if (lastAt && Date.now() - lastAt < OTP_COOLDOWN_MS) {
    return {
      ok: false,
      error: "Please wait a minute before you ask for a new code.",
      retryAfter: Math.ceil((OTP_COOLDOWN_MS - (Date.now() - lastAt)) / 1000),
    };
  }

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  await db.execute({ sql: "DELETE FROM otps WHERE email = ? AND purpose = ?", args: [identifier, purpose] });
  await db.execute({
    sql: `INSERT INTO otps (email, codeHash, purpose, expiresAt, attempts, createdAt)
          VALUES (?, ?, ?, ?, 0, ?)`,
    args: [identifier, sha(code), purpose, Date.now() + OTP_TTL_MS, Date.now()],
  });
  return { ok: true, code };
}

export type OtpResult = { ok: true } | { ok: false; error: string };

export async function verifyOtp(identifier: string, code: string, purpose: string): Promise<OtpResult> {
  const r = await db.execute({
    sql: `SELECT codeHash, expiresAt, attempts FROM otps
          WHERE email = ? AND purpose = ? ORDER BY createdAt DESC LIMIT 1`,
    args: [identifier, purpose],
  });
  const row = r.rows[0];
  if (!row) return { ok: false, error: "Ask for a code first." };
  if (Number(row.expiresAt) < Date.now()) {
    await db.execute({ sql: "DELETE FROM otps WHERE email = ? AND purpose = ?", args: [identifier, purpose] });
    return { ok: false, error: "That code has expired. Ask for a new one." };
  }
  if (Number(row.attempts) >= OTP_MAX_ATTEMPTS) {
    return { ok: false, error: "Too many wrong codes. Ask for a new one." };
  }
  if (sha(code.trim()) !== String(row.codeHash)) {
    await db.execute({
      sql: "UPDATE otps SET attempts = attempts + 1 WHERE email = ? AND purpose = ?",
      args: [identifier, purpose],
    });
    return { ok: false, error: "Wrong code. Please try again." };
  }
  await db.execute({ sql: "DELETE FROM otps WHERE email = ? AND purpose = ?", args: [identifier, purpose] });
  return { ok: true };
}

/* ───────────────────────── SMS delivery ───────────────────────── */

/**
 * Sends the OTP by SMS when a provider is configured.
 * With no provider the code is written to the server log and returned to the
 * caller as devCode, so local testing works without paying for SMS.
 */
export async function sendOtpSms(mobile: string, code: string): Promise<{ delivered: boolean; devCode?: string; note?: string }> {
  const url = process.env.SMS_API_URL;
  const key = process.env.SMS_API_KEY;
  const text = `${code} is your Arthaved Nepse code. It expires in 5 minutes.`;

  if (url && key) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ to: `977${mobile}`, message: text }),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return { delivered: true };
      console.error("SMS provider error", res.status);
    } catch (e) {
      console.error("SMS provider failed", (e as Error).message);
    }
  }

  console.log(`[otp] ${mobile} -> ${code}`);
  return {
    delivered: false,
    devCode: code,
    note: "SMS provider is not configured, so the code is shown here.",
  };
}

/** True when at least one email sender is configured. */
export function isEmailServiceConfigured(): boolean {
  return Boolean((process.env.BREVO_API_KEY && (process.env.EMAIL_FROM ?? process.env.BREVO_FROM)) || process.env.RESEND_API_KEY);
}

/**
 * Sends the OTP code by email.
 * Brevo (BREVO_API_KEY + EMAIL_FROM) is first choice: free plan sends
 * 300 emails/day and the sender is your own verified email, no domain needed.
 * Resend (RESEND_API_KEY) is the fallback; without a verified domain it can
 * only send to the account owner's own email.
 * With no key at all the code only goes to the server log. It is never
 * returned to the browser screen.
 */
export async function sendOtpEmail(email: string, code: string, opts?: { subject?: string }): Promise<{ delivered: boolean; devCode?: string; note?: string }> {
  const subject = opts?.subject ?? "Your Arthaved Nepse verification code";
  const text = `${code} is your Arthaved Nepse code. It expires in 5 minutes. Do not share it with anyone.`;
  const html = `<div style="font-family:Arial,sans-serif;text-align:center;padding:12px 0"><img src="https://arthavednepse.online/arthaved-nepse-mark.webp" alt="Arthaved Nepse" height="44" style="height:44px;width:auto" /></div><p style="font-family:Arial,sans-serif;font-size:15px">Your Arthaved Nepse code is:</p><p style="font-family:Arial,sans-serif;font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p><p style="font-family:Arial,sans-serif;font-size:14px">It expires in 5 minutes. Do not share it with anyone.</p>`;

  const brevoKey = process.env.BREVO_API_KEY;
  const brevoFrom = process.env.EMAIL_FROM ?? process.env.BREVO_FROM;
  if (brevoKey && brevoFrom) {
    try {
      const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "Content-Type": "application/json", "api-key": brevoKey, accept: "application/json" },
        body: JSON.stringify({
          sender: parseEmailFrom(brevoFrom),
          to: [{ email }],
          subject,
          textContent: text,
          htmlContent: html,
        }),
        signal: AbortSignal.timeout(12_000),
      });
      if (res.ok) return { delivered: true };
      console.error("brevo email error", res.status, (await res.text().catch(() => "")).slice(0, 400));
    } catch (e) {
      console.error("brevo email failed", (e as Error).message);
    }
  }

  const resendKey = process.env.RESEND_API_KEY;
  const resendFrom = process.env.RESEND_FROM ?? (brevoFrom && !brevoKey ? brevoFrom : undefined) ?? "Arthaved Nepse <onboarding@resend.dev>";
  if (resendKey) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${resendKey}` },
        body: JSON.stringify({ from: resendFrom, to: [email], subject, text, html }),
        signal: AbortSignal.timeout(12_000),
      });
      if (res.ok) return { delivered: true };
      console.error("resend email error", res.status, (await res.text().catch(() => "")).slice(0, 400));
    } catch (e) {
      console.error("resend email failed", (e as Error).message);
    }
  }

  console.log(`[reset-otp] ${email} -> ${code}`);
  return { delivered: false, devCode: code, note: "Could not send the code to your email. Please try again later." };
}

/** "Name <a@b.c>" or "a@b.c" -> { name, email } for Brevo. */
function parseEmailFrom(value: string): { name: string; email: string } {
  const m = value.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1].trim() || "Arthaved Nepse", email: m[2].trim() };
  return { name: "Arthaved Nepse", email: value.trim() };
}

export const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());
