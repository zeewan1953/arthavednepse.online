import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSessionUser } from "@/lib/auth-server";
import { CURRENT_TERMS_VERSION } from "@/lib/terms";
import { recordTermsAcceptance, hasAcceptedCurrentTerms } from "@/lib/terms-server";
import { signTermsToken, TERMS_COOKIE, TERMS_COOKIE_MAX_AGE } from "@/lib/terms-cookie";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });

  let body: { termsVersion?: string } = {};
  try { body = await req.json(); } catch { body = {}; }
  if (body.termsVersion !== CURRENT_TERMS_VERSION) {
    return NextResponse.json({ ok: false, error: "Terms version mismatch." }, { status: 400 });
  }

  await recordTermsAcceptance(user.id);
  const accepted = await hasAcceptedCurrentTerms(user.id);
  if (!accepted) {
    return NextResponse.json({ ok: false, error: "Could not save acceptance." }, { status: 500 });
  }
  const token = await signTermsToken(user.id, CURRENT_TERMS_VERSION);
  const jar = await cookies();
  jar.set(TERMS_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: TERMS_COOKIE_MAX_AGE,
  });
  return NextResponse.json({ ok: true, accepted: true, version: CURRENT_TERMS_VERSION });
}
