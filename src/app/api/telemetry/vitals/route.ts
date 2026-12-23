import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * In-memory Web Vitals store. No database and no personal data: only a page
 * path and four timing numbers. The buffer is capped, so a flood cannot grow
 * memory without limit. A restart clears it (it is a diagnostic, not billing).
 */
type Sample = { path: string; lcp: number; cls: number; inp: number; ttfb: number; at: number };

declare global {
  // eslint-disable-next-line no-var
  var __vitalsBuffer: Sample[] | undefined;
}

const MAX_SAMPLES = 500;

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const cleanPath = (v: unknown): string => (typeof v === "string" ? v.slice(0, 120) : "/");

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  if (!body || typeof body !== "object") return NextResponse.json({ ok: false }, { status: 400 });
  const b = body as Record<string, unknown>;
  const sample: Sample = {
    path: cleanPath(b.path),
    lcp: num(b.lcp),
    cls: num(b.cls),
    inp: num(b.inp),
    ttfb: num(b.ttfb),
    at: Date.now(),
  };
  const buf = (globalThis.__vitalsBuffer ??= []);
  buf.push(sample);
  if (buf.length > MAX_SAMPLES) buf.splice(0, buf.length - MAX_SAMPLES);
  return NextResponse.json({ ok: true });
}

function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx] * 1000) / 1000;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const path = url.searchParams.get("path");
  const buf = (globalThis.__vitalsBuffer ?? []).filter((s) => !path || s.path === path);
  const pick = (k: keyof Sample) => buf.map((s) => s[k] as number).filter((n) => Number.isFinite(n) && n > 0);
  return NextResponse.json({
    samples: buf.length,
    lcp: { p50: percentile(pick("lcp"), 50), p75: percentile(pick("lcp"), 75), p95: percentile(pick("lcp"), 95) },
    cls: { p50: percentile(pick("cls"), 50), p75: percentile(pick("cls"), 75), p95: percentile(pick("cls"), 95) },
    inp: { p50: percentile(pick("inp"), 50), p75: percentile(pick("inp"), 75), p95: percentile(pick("inp"), 95) },
    ttfb: { p50: percentile(pick("ttfb"), 50), p75: percentile(pick("ttfb"), 75), p95: percentile(pick("ttfb"), 95) },
  });
}
