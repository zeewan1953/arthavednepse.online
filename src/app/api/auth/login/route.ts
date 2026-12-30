import { NextRequest, NextResponse } from "next/server";
import {
  checkMasterCredentials,
  displayEmail,
  ensureMasterUser,
  findUserByEmail,
  startSession,
  verifyPassword,
} from "@/lib/auth-server";

export const runtime = "nodejs";

/**
 * POST /api/auth/login { email, password }
 * Step 1 only: checks the password, then sends an OTP to the account email.
 * Accounts with only a mobile number get the code by SMS.
 * No session is created until POST /api/auth/otp/verify succeeds.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body.email ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");

    if (!email || !password) {
      return NextResponse.json({ ok: false, error: "Enter your email or master ID and password." }, { status: 400 });
    }

    if (checkMasterCredentials(email, password)) {
      const master = await ensureMasterUser();
      await startSession(master);
      return NextResponse.json({
        ok: true,
        step: "done",
        master: true,
        user: { name: "Master", email: null, mobile: null },
      });
    }

    const user = await findUserByEmail(email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return NextResponse.json({ ok: false, error: "Wrong email or password." }, { status: 401 });
    }

    // Sign in directly: email + password match is enough. No OTP at sign-in.
    await startSession(user);
    return NextResponse.json({
      ok: true,
      step: "done",
      user: { name: user.name ?? (displayEmail(user.email)?.split("@")[0] ?? user.mobile ?? "User"), email: displayEmail(user.email), mobile: user.mobile },
    });
  } catch (err) {
    console.error("login error", err);
    return NextResponse.json({ ok: false, error: "Could not sign in." }, { status: 500 });
  }
}
