import { NextRequest, NextResponse } from "next/server";
import {
  AUTH_OTP_PURPOSE,
  displayEmail,
  findUserByEmail,
  issueOtp,
  maskedMobile,
  sendOtpSms,
  startSession,
  verifyPassword,
} from "@/lib/auth-server";

export const runtime = "nodejs";

/**
 * POST /api/auth/login { email, password }
 * Step 1 only: checks the password, then sends an OTP to the account mobile.
 * No session is created until POST /api/auth/otp/verify succeeds.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body.email ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");

    if (!email || !password) {
      return NextResponse.json({ ok: false, error: "Enter your email and password." }, { status: 400 });
    }

    const user = await findUserByEmail(email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return NextResponse.json({ ok: false, error: "Wrong email or password." }, { status: 401 });
    }

    // Accounts without a mobile (for example Google accounts) sign in directly.
    if (!user.mobile) {
      await startSession(user);
      return NextResponse.json({
        ok: true,
        step: "done",
        user: { name: user.name ?? user.email.split("@")[0], email: displayEmail(user.email), mobile: null },
      });
    }

    const issued = await issueOtp(user.mobile, AUTH_OTP_PURPOSE);
    if (!issued.ok) {
      return NextResponse.json({ ok: false, error: issued.error, retryAfter: issued.retryAfter }, { status: 429 });
    }

    const sent = await sendOtpSms(user.mobile, issued.code);
    return NextResponse.json({
      ok: true,
      step: "otp",
      mobile: user.mobile,
      maskedMobile: maskedMobile(user.mobile),
      delivered: sent.delivered,
      devCode: sent.devCode ?? null,
      note: sent.note ?? null,
    });
  } catch (err) {
    console.error("login error", err);
    return NextResponse.json({ ok: false, error: "Could not sign in." }, { status: 500 });
  }
}
