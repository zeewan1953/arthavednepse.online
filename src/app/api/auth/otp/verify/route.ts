import { NextRequest, NextResponse } from "next/server";
import {
  AUTH_OTP_PURPOSE,
  displayEmail,
  findUserByEmail,
  findUserByMobile,
  isEmail,
  normalizeMobile,
  publicUser,
  startSession,
  touchUserVerified,
  verifyOtp,
} from "@/lib/auth-server";

export const runtime = "nodejs";

/**
 * POST /api/auth/otp/verify { email, code } or { mobile, code }
 * The only path that creates a session. The code must match a code issued by
 * /api/auth/login, /api/auth/signup or /api/auth/otp/send.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const rawEmail = String(body.email ?? "").trim().toLowerCase();
    const rawMobile = String(body.mobile ?? "");
    const code = String(body.code ?? "").trim();

    if (!/^\d{6}$/.test(code)) return NextResponse.json({ ok: false, error: "Enter the 6 digit code." }, { status: 400 });

    if (rawEmail) {
      if (!isEmail(rawEmail)) return NextResponse.json({ ok: false, error: "Enter a valid email address." }, { status: 400 });
      const user = await findUserByEmail(rawEmail);
      if (!user) return NextResponse.json({ ok: false, error: "No account uses this email address." }, { status: 404 });

      const checked = await verifyOtp(rawEmail, code, AUTH_OTP_PURPOSE);
      if (!checked.ok) return NextResponse.json({ ok: false, error: checked.error }, { status: 401 });

      if (!user.verified) await touchUserVerified(user.id);

      await startSession(user);
      return NextResponse.json({
        ok: true,
        user: {
          ...publicUser(user),
          email: displayEmail(user.email),
        },
      });
    }

    const mobile = normalizeMobile(rawMobile);
    if (!mobile) return NextResponse.json({ ok: false, error: "Enter a valid 10 digit mobile number." }, { status: 400 });

    const user = await findUserByMobile(mobile);
    if (!user) return NextResponse.json({ ok: false, error: "No account uses this mobile number." }, { status: 404 });

    const checked = await verifyOtp(mobile, code, AUTH_OTP_PURPOSE);
    if (!checked.ok) return NextResponse.json({ ok: false, error: checked.error }, { status: 401 });

    if (!user.verified) await touchUserVerified(user.id);

    await startSession(user);
    return NextResponse.json({
      ok: true,
      user: {
        ...publicUser(user),
        email: displayEmail(user.email),
      },
    });
  } catch (err) {
    console.error("otp verify error", err);
    return NextResponse.json({ ok: false, error: "Could not verify the code." }, { status: 500 });
  }
}
