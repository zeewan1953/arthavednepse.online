import { NextRequest, NextResponse } from "next/server";
import {
  RESET_OTP_PURPOSE,
  displayEmail,
  emailExists,
  findUserByEmail,
  isEmail,
  isEmailServiceConfigured,
  issueOtp,
  maskedEmail,
  sendOtpEmail,
} from "@/lib/auth-server";

export const runtime = "nodejs";

/**
 * POST /api/auth/password/forgot { email }
 * Sends a one time code to the email address. The answer is the same whether
 * or not the account exists, so nobody can use this to find accounts.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body.email ?? "").trim().toLowerCase();

    if (!isEmail(email)) {
      return NextResponse.json({ ok: false, error: "Enter a valid email address." }, { status: 400 });
    }

    if (!isEmailServiceConfigured()) {
      return NextResponse.json(
        { ok: false, error: "Email service is not set up on this server. Please try again later." },
        { status: 503 }
      );
    }

    if (!(await emailExists(email))) {
      // Do not show that the account is missing.
      return NextResponse.json({ ok: true, step: "code", maskedEmail: maskedEmail(email), delivered: true });
    }

    const user = await findUserByEmail(email);
    // Mobile-only accounts have no email to send the reset code to.
    if (!user || !displayEmail(user.email)) {
      return NextResponse.json({ ok: true, step: "code", maskedEmail: maskedEmail(email), delivered: true });
    }

    const issued = await issueOtp(email, RESET_OTP_PURPOSE);
    if (!issued.ok) {
      return NextResponse.json({ ok: false, error: issued.error, retryAfter: issued.retryAfter }, { status: 429 });
    }

    const sent = await sendOtpEmail(email, issued.code, { subject: "Your Arthaved Nepse password reset code" });
    if (!sent.delivered) {
      return NextResponse.json(
        { ok: false, error: sent.note ?? "Could not send the code to your email. Please try again." },
        { status: 503 }
      );
    }
    return NextResponse.json({
      ok: true,
      step: "code",
      maskedEmail: maskedEmail(email),
      delivered: true,
    });
  } catch (err) {
    console.error("forgot password error", err);
    return NextResponse.json({ ok: false, error: "Could not send the code." }, { status: 500 });
  }
}
