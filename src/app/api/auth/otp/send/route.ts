import { NextRequest, NextResponse } from "next/server";
import {
  AUTH_OTP_PURPOSE,
  findUserByMobile,
  issueOtp,
  maskedMobile,
  normalizeMobile,
  sendOtpSms,
} from "@/lib/auth-server";

export const runtime = "nodejs";

/**
 * POST /api/auth/otp/send { mobile }
 * Sends a new code to a registered number. Rate limited to one code a minute.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const mobile = normalizeMobile(String(body.mobile ?? ""));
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
      mobile,
      maskedMobile: maskedMobile(mobile),
      delivered: sent.delivered,
      devCode: sent.devCode ?? null,
      note: sent.note ?? null,
    });
  } catch (err) {
    console.error("otp send error", err);
    return NextResponse.json({ ok: false, error: "Could not send the code." }, { status: 500 });
  }
}
