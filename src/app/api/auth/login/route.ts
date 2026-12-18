import { NextRequest, NextResponse } from "next/server";
import {
  AUTH_OTP_PURPOSE,
  checkMasterCredentials,
  displayEmail,
  ensureMasterUser,
  findUserByEmail,
  issueOtp,
  maskedEmail,
  maskedMobile,
  sendOtpEmail,
  sendOtpSms,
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
      return NextResponse.json({ ok: false, error: "Enter your email and password." }, { status: 400 });
    }

    // Master login: ID + 4 digit PIN, no email, no OTP, no mobile check.
    if (checkMasterCredentials(email, password)) {
      const master = await ensureMasterUser();
      await startSession(master);
      return NextResponse.json({
        ok: true,
        step: "done",
        user: { name: "Master", email: null, mobile: null },
      });
    }

    const user = await findUserByEmail(email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return NextResponse.json({ ok: false, error: "Wrong email or password." }, { status: 401 });
    }

    // Real email accounts get the code by email.
    const realEmail = displayEmail(user.email);
    if (realEmail) {
      const issued = await issueOtp(user.email, AUTH_OTP_PURPOSE);
      if (!issued.ok) {
        return NextResponse.json({ ok: false, error: issued.error, retryAfter: issued.retryAfter }, { status: 429 });
      }
      const sent = await sendOtpEmail(realEmail, issued.code, { subject: "Your Arthaved Nepse sign-in code" });
      if (!sent.delivered) {
        return NextResponse.json(
          { ok: false, error: sent.note ?? "Could not send the code to your email. Please try again." },
          { status: 503 }
        );
      }
      return NextResponse.json({
        ok: true,
        step: "otp",
        channel: "email",
        email: realEmail,
        maskedEmail: maskedEmail(realEmail),
        delivered: true,
      });
    }

    // Mobile-only accounts keep the SMS code path.
    if (user.mobile) {
      const issued = await issueOtp(user.mobile, AUTH_OTP_PURPOSE);
      if (!issued.ok) {
        return NextResponse.json({ ok: false, error: issued.error, retryAfter: issued.retryAfter }, { status: 429 });
      }
      const sent = await sendOtpSms(user.mobile, issued.code);
      return NextResponse.json({
        ok: true,
        step: "otp",
        channel: "sms",
        mobile: user.mobile,
        maskedMobile: maskedMobile(user.mobile),
        delivered: sent.delivered,
        note: sent.note ?? null,
      });
    }

    // No email and no mobile: nothing to verify against.
    await startSession(user);
    return NextResponse.json({
      ok: true,
      step: "done",
      user: { name: user.name ?? user.email.split("@")[0], email: null, mobile: null },
    });
  } catch (err) {
    console.error("login error", err);
    return NextResponse.json({ ok: false, error: "Could not sign in." }, { status: 500 });
  }
}
