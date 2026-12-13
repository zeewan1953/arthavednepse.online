import { NextRequest, NextResponse } from "next/server";
import { issueOtp, normalizeMobile, sendOtpSms } from "@/lib/auth-server";

export const runtime = "nodejs";

/**
 * POST /api/auth/otp/send { mobile }
 * Creates a 6 digit code for this mobile number and sends it by SMS.
 * Without an SMS provider the code comes back as devCode (local testing).
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const mobile = normalizeMobile(String(body.mobile ?? ""));
    if (!mobile) {
      return NextResponse.json({ ok: false, error: "Enter a valid 10 digit mobile number." }, { status: 400 });
    }

    const issued = await issueOtp(mobile, "mobile-login");
    if (!issued.ok) {
      return NextResponse.json({ ok: false, error: issued.error, retryAfter: issued.retryAfter }, { status: 429 });
    }

    const sent = await sendOtpSms(mobile, issued.code);
    return NextResponse.json({
      ok: true,
      mobile,
      delivered: sent.delivered,
      devCode: sent.devCode ?? null,
      note: sent.note ?? null,
    });
  } catch (err) {
    console.error("otp send error", err);
    return NextResponse.json({ ok: false, error: "Could not send the code." }, { status: 500 });
  }
}
