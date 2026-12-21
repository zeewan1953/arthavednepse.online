import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSessionUser } from "@/lib/auth-server";
import { CURRENT_TERMS_VERSION } from "@/lib/terms";
import { hasAcceptedCurrentTerms } from "@/lib/terms-server";
import { signTermsToken, TERMS_COOKIE, TERMS_COOKIE_MAX_AGE } from "@/lib/terms-cookie";

export const runtime = "nodejs";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
  const accepted = await hasAcceptedCurrentTerms(user.id);
  if (accepted) {
    const token = await signTermsToken(user.id, CURRENT_TERMS_VERSION);
    const jar = await cookies();
    jar.set(TERMS_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: TERMS_COOKIE_MAX_AGE,
    });
  }
  return NextResponse.json({ ok: true, accepted, currentVersion: CURRENT_TERMS_VERSION });
}
