import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const key = process.env.VAPID_PUBLIC_KEY;
  if (!key) return NextResponse.json({ s: "error", error: "VAPID_PUBLIC_KEY not set" }, { status: 500 });
  return NextResponse.json({ s: "ok", publicKey: key });
}