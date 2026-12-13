import { NextResponse } from "next/server";
import { getSessionUser, publicUser } from "@/lib/auth-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/auth/session → the signed-in user, or 401. */
export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ ok: false }, { status: 401 });
    return NextResponse.json({ ok: true, user: publicUser(user) });
  } catch (err) {
    console.error("session error", err);
    return NextResponse.json({ ok: false }, { status: 401 });
  }
}
