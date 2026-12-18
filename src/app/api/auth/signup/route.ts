import { NextRequest, NextResponse } from "next/server";
import {
  AUTH_OTP_PURPOSE,
  createUser,
  findUserByEmail,
  findUserByMobile,
  isEmail,
  issueOtp,
  maskedEmail,
  normalizeMobile,
  sendOtpEmail,
} from "@/lib/auth-server";

export const runtime = "nodejs";

/**
 * POST /api/auth/signup { name, email, mobile, password }
 * Creates the account but does NOT sign in. The account is only usable after
 * POST /api/auth/otp/verify succeeds with the code sent to the email.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body.email ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const name = String(body.name ?? "").trim();
    const mobileRaw = String(body.mobile ?? "");
    const mobile = normalizeMobile(mobileRaw);

    if (!name) return NextResponse.json({ ok: false, error: "Enter your full name." }, { status: 400 });
    if (!isEmail(email)) return NextResponse.json({ ok: false, error: "Enter a valid email address." }, { status: 400 });
    if (!mobile) {
      return NextResponse.json({ ok: false, error: "Enter a valid 10 digit mobile number." }, { status: 400 });
    }
    if (password.length < 8) {
      return NextResponse.json({ ok: false, error: "Password must be at least 8 characters." }, { status: 400 });
    }

    if (await findUserByEmail(email)) {
      return NextResponse.json({ ok: false, error: "This email is already registered. Please sign in." }, { status: 409 });
    }
    if (await findUserByMobile(mobile)) {
      return NextResponse.json({ ok: false, error: "This mobile number is already registered. Please sign in." }, { status: 409 });
    }

    await createUser({ email, password, name, mobile, verified: false });

    const issued = await issueOtp(email, AUTH_OTP_PURPOSE);
    if (!issued.ok) {
      return NextResponse.json({ ok: false, error: issued.error, retryAfter: issued.retryAfter }, { status: 429 });
    }

    const sent = await sendOtpEmail(email, issued.code, { subject: "Verify your Arthaved Nepse email" });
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
      email,
      maskedEmail: maskedEmail(email),
      delivered: true,
    });
  } catch (err) {
    console.error("signup error", err);
    return NextResponse.json({ ok: false, error: "Could not create the account." }, { status: 500 });
  }
}
