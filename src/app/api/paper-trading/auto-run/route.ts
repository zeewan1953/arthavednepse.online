import { NextResponse } from "next/server";
import { ensureAccount, getHolding, hasOpenTrade, placeOrder, resolveLtpMap } from "@/lib/paper-trading/matcher";
import { db, execute } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RISK_PCT = 0.01; // 1% of capital per trade

export async function POST(req: Request) {
  try {
    const uid = req.headers.get("x-user-id") || "default";
    const res = await fetch(new URL("/api/paper-trading/consensus", process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000").toString(), { cache: "no-store" });
    const data = await res.json();
    if (data.s !== "ok") throw new Error(data.error ?? "Consensus failed");

    const account = await ensureAccount(uid);
    const ltpMap = await resolveLtpMap();

    const qualified = (data.consensus ?? []) as Array<{ symbol: string; direction: string; supporting: string[]; buyVotes: number; sellVotes: number }>;

    const results: Array<{ symbol: string; direction: string; action: string; detail?: string }> = [];

    for (const q of qualified) {
      const ltp = ltpMap[q.symbol];
      if (!ltp || ltp <= 0) { results.push({ symbol: q.symbol, direction: q.direction, action: "skipped", detail: "no LTP" }); continue; }

      if (q.direction === "BUY") {
        const holding = await getHolding(account.id, q.symbol);
        if (holding && holding.quantity > 0) { results.push({ symbol: q.symbol, direction: "BUY", action: "skipped", detail: "already holding" }); continue; }
        if (await hasOpenTrade(q.symbol)) { results.push({ symbol: q.symbol, direction: "BUY", action: "skipped", detail: "trade still open" }); continue; }
        const budget = account.cash_balance * RISK_PCT;
        const qty = Math.max(1, Math.floor(budget / ltp));
        const r = await placeOrder(account.id, q.symbol, "BUY", ltp, qty);
        if (!r.ok) results.push({ symbol: q.symbol, direction: "BUY", action: "rejected", detail: r.error });
        else results.push({ symbol: q.symbol, direction: "BUY", action: "opened", detail: `qty ${qty} @ ${ltp}` });
      } else if (q.direction === "SELL") {
        // Simulated short: record as filtered_signal (existing table) since true short not supported
        try {
          await execute(
            `INSERT INTO filtered_signal (symbol, position_type, entry_price, rejection_reason, status, created_at)
             VALUES (?, 'SHORT', ?, ?, 'QUALIFIED SELL', ?)`,
            [q.symbol, ltp, `Consensus SELL ${q.sellVotes}/10`, Date.now()],
          );
        } catch { /* table may not exist in some env */ }
        results.push({ symbol: q.symbol, direction: "SELL", action: "recorded-short", detail: `@ ${ltp}` });
      }
    }

    return NextResponse.json({ ok: true, account: account.id, opened: results.filter((r) => r.action === "opened").length, results });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message ?? "Failed" }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({ info: "POST to run auto-consensus paper trading" });
}