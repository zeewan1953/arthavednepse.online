import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { GOOGLE_CLIENT_ID, hasGoogleClientId } from "@/lib/google-auth";
import { createUser, findUserByEmail, publicUser, startSession } from "@/lib/auth-server";

export const runtime = "nodejs";

/**
 * POST /api/auth/google { credential }
 * Checks the Google ID token via Google's tokeninfo endpoint, finds or
 * creates the account, and starts the same cookie session that email and
 * mobile sign-in use.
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

    // Verify the ID token with Google's tokeninfo endpoint. This avoids
    // the "No pem found" JWKS cache problem in serverless runtimes.
    let info: any;
    try {
      const res = await fetch(
        "https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(credential),
        { cache: "no-store" }
      );
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error("tokeninfo " + res.status + " " + text.slice(0, 200));
      }
      info = await res.json();
    } catch (e) {
      console.error("Google token check failed", (e as Error).message);
      return NextResponse.json(
        { ok: false, error: "Google sign-in could not be checked: " + (e as Error).message },
        { status: 401 }
      );
    }

    if (!info?.email) {
      return NextResponse.json({ ok: false, error: "Google did not share an email address." }, { status: 401 });
    }
    if (info.email_verified !== "true" && info.email_verified !== true) {
      return NextResponse.json({ ok: false, error: "Verify your Google email address first." }, { status: 401 });
    }
    if (info.aud !== GOOGLE_CLIENT_ID) {
      return NextResponse.json({ ok: false, error: "Google client ID mismatch." }, { status: 401 });
    }
    // iss check
    if (info.iss !== "accounts.google.com" && info.iss !== "https://accounts.google.com") {
      return NextResponse.json({ ok: false, error: "Invalid Google issuer." }, { status: 401 });
    }

    const email = String(info.email).toLowerCase();
    const name = info.name ?? email.split("@")[0];

    let user = await findUserByEmail(email);
    if (!user) {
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
