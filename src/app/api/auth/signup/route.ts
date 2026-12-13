import { NextRequest, NextResponse } from "next/server";
import {
  createUser,
  findUserByEmail,
  isEmail,
  startSession,
  displayEmail,
} from "@/lib/auth-server";

export const runtime = "nodejs";

/**
 * POST /api/auth/signup  { name?, email, password }
 * Creates an email + password account and starts a session.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body.email ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const name = String(body.name ?? "").trim();

    if (!isEmail(email)) return NextResponse.json({ ok: false, error: "Enter a valid email address." }, { status: 400 });
    if (password.length < 8) return NextResponse.json({ ok: false, error: "Password must be at least 8 characters." }, { status: 400 });

    if (await findUserByEmail(email)) {
      return NextResponse.json({ ok: false, error: "This email is already registered. Please sign in." }, { status: 409 });
    }

    const user = await createUser({ email, password, name });
    await startSession(user);

    return NextResponse.json({
      ok: true,
      user: { name: user.name ?? email.split("@")[0], email: displayEmail(user.email), mobile: user.mobile },
    });
  } catch (err) {
    console.error("signup error", err);
    return NextResponse.json({ ok: false, error: "Could not create the account." }, { status: 500 });
  }
}
