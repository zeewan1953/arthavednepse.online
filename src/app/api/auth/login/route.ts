import { NextRequest, NextResponse } from "next/server";
import { findUserByEmail, startSession, verifyPassword, displayEmail } from "@/lib/auth-server";

export const runtime = "nodejs";

/** POST /api/auth/login { email, password } */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body.email ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");

    if (!email || !password) {
      return NextResponse.json({ ok: false, error: "Enter your email and password." }, { status: 400 });
    }

    const user = await findUserByEmail(email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return NextResponse.json({ ok: false, error: "Wrong email or password." }, { status: 401 });
    }

    await startSession(user);
    return NextResponse.json({
      ok: true,
      user: { name: user.name ?? user.email.split("@")[0], email: displayEmail(user.email), mobile: user.mobile },
    });
  } catch (err) {
    console.error("login error", err);
    return NextResponse.json({ ok: false, error: "Could not sign in." }, { status: 500 });
  }
}
