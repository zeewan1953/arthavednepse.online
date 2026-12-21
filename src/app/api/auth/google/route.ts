import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { GOOGLE_CLIENT_ID, hasGoogleClientId } from "@/lib/google-auth";
import { createUser, findUserByEmail, publicUser, startSession } from "@/lib/auth-server";

export const runtime = "nodejs";

/**
 * POST /api/auth/google { credential }
 * Checks the Google ID token, finds or creates the account, and starts the
 * same cookie session that email and mobile sign-in use.
 */
export async function POST(req: NextRequest) {
  try {
    if (!hasGoogleClientId()) {
      return NextResponse.json(
        { ok: false, error: "Google sign-in is not set up on this server." },
        { status: 500 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const credential = String(body.credential ?? "");
    if (!credential) return NextResponse.json({ ok: false, error: "Missing Google credential." }, { status: 400 });

    const client = new OAuth2Client(GOOGLE_CLIENT_ID);
    let payload;
    try {
      const ticket = await client.verifyIdToken({ idToken: credential, audience: GOOGLE_CLIENT_ID });
      payload = ticket.getPayload();
    } catch (e) {
      console.error("Google token check failed", (e as Error).message);
      return NextResponse.json(
        { ok: false, error: "Google sign-in could not be checked. Please try again." },
        { status: 401 }
      );
    }

    if (!payload?.email) {
      return NextResponse.json({ ok: false, error: "Google did not share an email address." }, { status: 401 });
    }
    if (payload.email_verified === false) {
      return NextResponse.json({ ok: false, error: "Verify your Google email address first." }, { status: 401 });
    }

    const email = payload.email.toLowerCase();
    const name = payload.name ?? email.split("@")[0];

    let user = await findUserByEmail(email);
    if (!user) {
      // The account has no password (Google only), so a random hash is stored.
      const created = await createUser({
        email,
        name,
        password: crypto.randomBytes(24).toString("hex"),
        verified: true,
      });
      user = await findUserByEmail(email);
      if (!user) throw new Error("Could not create the Google account");
      void created;
    }

    await startSession(user);

    return NextResponse.json({ ok: true, user: publicUser(user) });
  } catch (err) {
    console.error("Google auth error", err);
    return NextResponse.json({ ok: false, error: "Google sign-in failed. Please try again." }, { status: 500 });
  }
}
