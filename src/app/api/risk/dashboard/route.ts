import { NextResponse } from "next/server";
import { getRiskDashboard } from "@/lib/risk/dashboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const data = await getRiskDashboard();
  return NextResponse.json(data);
}
