import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import {
  createUser,
  displayEmail,
  findUserByMobile,
  mobileToEmail,
  normalizeMobile,
  startSession,
  touchUserVerified,
  verifyOtp,
} from "@/lib/auth-server";

export const runtime = "nodejs";

/**
 * POST /api/auth/otp/verify { mobile, code }
 * Checks the code. New numbers get an account, known numbers sign in.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const mobile = normalizeMobile(String(body.mobile ?? ""));
    const code = String(body.code ?? "").trim();

    if (!mobile) return NextResponse.json({ ok: false, error: "Enter a valid 10 digit mobile number." }, { status: 400 });
    if (!/^\d{6}$/.test(code)) return NextResponse.json({ ok: false, error: "Enter the 6 digit code." }, { status: 400 });

    const checked = await verifyOtp(mobile, code, "mobile-login");
    if (!checked.ok) return NextResponse.json({ ok: false, error: checked.error }, { status: 401 });

    let user = await findUserByMobile(mobile);
    if (!user) {
      user = await createUser({
        email: mobileToEmail(mobile),
        // Random password: this account signs in with the mobile code only.
        password: crypto.randomBytes(24).toString("hex"),
        mobile,
        verified: true,
      });
    } else if (!user.verified) {
      await touchUserVerified(user.id);
    }

    await startSession(user);
    return NextResponse.json({
      ok: true,
      created: !user.verified ? false : undefined,
      user: { name: user.name ?? mobile, email: displayEmail(user.email), mobile: user.mobile },
    });
  } catch (err) {
    console.error("otp verify error", err);
    return NextResponse.json({ ok: false, error: "Could not verify the code." }, { status: 500 });
  }
}
