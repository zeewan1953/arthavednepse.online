import { NextRequest, NextResponse } from "next/server";
import {
  RESET_OTP_PURPOSE,
  deleteUserSessions,
  findUserByEmail,
  isEmail,
  updateUserPassword,
  verifyOtp,
} from "@/lib/auth-server";

export const runtime = "nodejs";

/**
 * POST /api/auth/password/reset { email, code, password }
 * Checks the emailed code, saves the new password and signs out every old
 * session. The person then signs in with the new password.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body.email ?? "").trim().toLowerCase();
    const code = String(body.code ?? "").trim();
    const password = String(body.password ?? "");

    if (!isEmail(email)) return NextResponse.json({ ok: false, error: "Enter a valid email address." }, { status: 400 });
    if (!/^\d{6}$/.test(code)) return NextResponse.json({ ok: false, error: "Enter the 6 digit code." }, { status: 400 });
    if (password.length < 8) {
      return NextResponse.json({ ok: false, error: "Password must be at least 8 characters." }, { status: 400 });
    }

    const user = await findUserByEmail(email);
    if (!user) return NextResponse.json({ ok: false, error: "Code is not valid." }, { status: 401 });

    const checked = await verifyOtp(email, code, RESET_OTP_PURPOSE);
    if (!checked.ok) return NextResponse.json({ ok: false, error: checked.error }, { status: 401 });

    await updateUserPassword(user.id, password);
    await deleteUserSessions(user.id);

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("reset password error", err);
    return NextResponse.json({ ok: false, error: "Could not change the password." }, { status: 500 });
  }
}
