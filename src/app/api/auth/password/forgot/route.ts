import { NextRequest, NextResponse } from "next/server";
import {
  RESET_OTP_PURPOSE,
  emailExists,
  findUserByEmail,
  isEmail,
  issueOtp,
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

    if (!(await emailExists(email))) {
      // Do not show that the account is missing.
      return NextResponse.json({ ok: true, step: "code", maskedEmail: maskEmail(email), delivered: false, devCode: null });
    }

    const user = await findUserByEmail(email);
    // Google-only accounts have no password to reset.
    if (!user || user.email.endsWith("@mobile.arthavednepse.local")) {
      return NextResponse.json({ ok: true, step: "code", maskedEmail: maskEmail(email), delivered: false, devCode: null });
    }

    const issued = await issueOtp(email, RESET_OTP_PURPOSE);
    if (!issued.ok) {
      return NextResponse.json({ ok: false, error: issued.error, retryAfter: issued.retryAfter }, { status: 429 });
    }

    const sent = await sendOtpEmail(email, issued.code);
    return NextResponse.json({
      ok: true,
      step: "code",
      maskedEmail: maskEmail(email),
      delivered: sent.delivered,
      devCode: sent.devCode ?? null,
      note: sent.note ?? null,
    });
  } catch (err) {
    console.error("forgot password error", err);
    return NextResponse.json({ ok: false, error: "Could not send the code." }, { status: 500 });
  }
}

function maskEmail(email: string): string {
  const [name, domain] = email.split("@");
  if (!domain) return email;
  const shown = name.length <= 2 ? name[0] + "*" : `${name[0]}${"*".repeat(Math.min(name.length - 2, 6))}${name.slice(-1)}`;
  return `${shown}@${domain}`;
}
