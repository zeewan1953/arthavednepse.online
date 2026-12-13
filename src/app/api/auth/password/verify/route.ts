import { NextRequest, NextResponse } from "next/server";
import {
  RESET_OTP_PURPOSE,
  findUserByEmail,
  isEmail,
  issueResetToken,
  verifyOtp,
} from "@/lib/auth-server";

export const runtime = "nodejs";

/**
 * POST /api/auth/password/verify { email, code }
 * Checks the 6 digit code sent by email. On success it returns a short-lived
 * reset token. The new password can only be set with this token, so nobody
 * can set a password before the code is verified.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body.email ?? "").trim().toLowerCase();
    const code = String(body.code ?? "").trim();

    if (!isEmail(email)) {
      return NextResponse.json({ ok: false, error: "Enter a valid email address." }, { status: 400 });
    }
    if (!/^\d{6}$/.test(code)) {
      return NextResponse.json({ ok: false, error: "Enter the 6 digit code." }, { status: 400 });
    }

    const user = await findUserByEmail(email);
    if (!user) return NextResponse.json({ ok: false, error: "Code is not valid." }, { status: 401 });

    const checked = await verifyOtp(email, code, RESET_OTP_PURPOSE);
    if (!checked.ok) return NextResponse.json({ ok: false, error: checked.error }, { status: 401 });

    return NextResponse.json({ ok: true, resetToken: issueResetToken(email) });
  } catch (err) {
    console.error("verify reset code error", err);
    return NextResponse.json({ ok: false, error: "Could not check the code." }, { status: 500 });
  }
}
