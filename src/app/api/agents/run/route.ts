import { NextResponse } from "next/server";
import { atharvRun } from "@/lib/agents/atharvCeo";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const runId = `RUN-${Date.now()}`;
  const result = await atharvRun({
    runId,
    symbols: Array.isArray(body.symbols) ? body.symbols : [],
    prices: body.prices ?? {},
    equity: Number(body.equity ?? 100000),
    maxRiskPct: Number(body.maxRiskPct ?? 0.01),
    remainingDailyLossBudget: Number(body.remainingDailyLossBudget ?? 100000),
    entryPrice: Number(body.entryPrice ?? 0),
    stopLoss: Number(body.stopLoss ?? 0),
    target1: Number(body.target1 ?? 0),
    maxPositionPct: Number(body.maxPositionPct ?? 0.2),
    direction: body.direction === "SHORT" ? "SHORT" : "LONG",
    forceStale: !!body.forceStale,
  });
  return NextResponse.json({ runId, ...result });
}