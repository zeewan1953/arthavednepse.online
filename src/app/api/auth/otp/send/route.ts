import { NextRequest, NextResponse } from "next/server";
import {
  AUTH_OTP_PURPOSE,
  displayEmail,
  findUserByEmail,
  findUserByMobile,
  isEmail,
  issueOtp,
  maskedEmail,
  maskedMobile,
  normalizeMobile,
  sendOtpEmail,
  sendOtpSms,
} from "@/lib/auth-server";

export const runtime = "nodejs";

/**
 * POST /api/auth/otp/send { email } or { mobile }
 * Sends a new sign-in code. Rate limited to one code a minute.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const rawEmail = String(body.email ?? "").trim().toLowerCase();
    const rawMobile = String(body.mobile ?? "");

    if (rawEmail) {
      if (!isEmail(rawEmail)) {
        return NextResponse.json({ ok: false, error: "Enter a valid email address." }, { status: 400 });
      }
      const user = await findUserByEmail(rawEmail);
      const realEmail = user ? displayEmail(user.email) : null;
      if (!user || !realEmail) {
        return NextResponse.json({ ok: false, error: "No account uses this email address." }, { status: 404 });
      }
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
        channel: "email",
        email: realEmail,
        maskedEmail: maskedEmail(realEmail),
        delivered: true,
      });
    }

    const mobile = normalizeMobile(rawMobile);
    if (!mobile) {
      return NextResponse.json({ ok: false, error: "Enter a valid 10 digit mobile number." }, { status: 400 });
    }
    if (!(await findUserByMobile(mobile))) {
      return NextResponse.json({ ok: false, error: "No account uses this mobile number." }, { status: 404 });
    }

    const issued = await issueOtp(mobile, AUTH_OTP_PURPOSE);
    if (!issued.ok) {
      return NextResponse.json({ ok: false, error: issued.error, retryAfter: issued.retryAfter }, { status: 429 });
    }

    const sent = await sendOtpSms(mobile, issued.code);
    return NextResponse.json({
      ok: true,
      channel: "sms",
      mobile,
      maskedMobile: maskedMobile(mobile),
      delivered: sent.delivered,
      note: sent.note ?? null,
    });
  } catch (err) {
    console.error("otp send error", err);
    return NextResponse.json({ ok: false, error: "Could not send the code." }, { status: 500 });
  }
}
