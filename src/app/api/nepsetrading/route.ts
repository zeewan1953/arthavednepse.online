import { NextResponse, type NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UPSTREAM = "https://nepsetrading.com/api/chart-data";

// Only these upstream paths may be proxied. This keeps the proxy from being
// used as an open relay.
const ALLOWED = [
  "/market-summary/sectors-heatmap",
  "/market-summary/latest-date",
  "/market-summary/second-marquee",
  "/market-summary/top-gainers",
  "/market-summary/top-losers",
];

function isAllowed(path: string): boolean {
  return ALLOWED.includes(path);
}

export async function GET(req: NextRequest) {
  const path = req.nextUrl.searchParams.get("path") ?? "";
  if (!path || !isAllowed(path)) {
    return NextResponse.json({ error: "Path not allowed" }, { status: 400 });
  }
  const url = `${UPSTREAM}?path=${encodeURIComponent(path)}`;
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    const text = await res.text();
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
    if (!res.ok) {
      return NextResponse.json(
        { error: (data as { error?: string })?.error ?? `Upstream ${res.status}` },
        { status: res.status },
      );
    }
    return NextResponse.json(data, {
      headers: { "Cache-Control": "public, s-maxage=5, stale-while-revalidate=10" },
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error)?.message ?? "Fetch failed" },
      { status: 502 },
    );
  }
}