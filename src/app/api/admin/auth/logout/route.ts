import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { db } from "@/lib/db";

export const runtime = "nodejs";

const ADMIN_SESSION_COOKIE = "an_admin_session";

export async function POST() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(ADMIN_SESSION_COOKIE)?.value;
    if (token) {
      await db.execute({ sql: "DELETE FROM admin_sessions WHERE token = ?", args: [token] });
    }
    cookieStore.delete(ADMIN_SESSION_COOKIE);
    return NextResponse.json({ success: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message ?? "Logout failed" }, { status: 500 });
  }
}