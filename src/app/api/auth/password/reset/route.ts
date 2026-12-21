import { NextRequest, NextResponse } from "next/server";
import {
  deleteUserSessions,
  findUserByEmail,
  isEmail,
  updateUserPassword,
  verifyResetToken,
} from "@/lib/auth-server";

export const runtime = "nodejs";

/**
 * POST /api/auth/password/reset { email, resetToken, password }
 * The reset token comes only from POST /api/auth/password/verify after the
 * 6 digit code is correct. It is valid for 10 minutes and one use.
 * Saves the new password and signs out every old session.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body.email ?? "").trim().toLowerCase();
    const resetToken = String(body.resetToken ?? "").trim();
    const password = String(body.password ?? "");

    if (!isEmail(email)) return NextResponse.json({ ok: false, error: "Enter a valid email address." }, { status: 400 });
    if (password.length < 8) {
      return NextResponse.json({ ok: false, error: "Password must be at least 8 characters." }, { status: 400 });
    }
    if (!verifyResetToken(resetToken, email)) {
      return NextResponse.json(
        { ok: false, error: "First verify the code from your email, then set a new password." },
        { status: 401 }
      );
    }

    const user = await findUserByEmail(email);
    if (!user) return NextResponse.json({ ok: false, error: "Account not found." }, { status: 401 });

    await updateUserPassword(user.id, password);
    await deleteUserSessions(user.id);

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("reset password error", err);
    return NextResponse.json({ ok: false, error: "Could not change the password." }, { status: 500 });
  }
}
