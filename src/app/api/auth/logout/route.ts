import { NextResponse } from "next/server";
import { endSession } from "@/lib/auth-server";

export const runtime = "nodejs";

/** POST /api/auth/logout */
export async function POST() {
  try {
    await endSession();
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("logout error", err);
    return NextResponse.json({ ok: false, error: "Could not sign out." }, { status: 500 });
  }
}
