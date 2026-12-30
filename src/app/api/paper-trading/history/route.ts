import { ensureAccount, getTradeHistory } from "@/lib/paper-trading/matcher";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const uid = req.headers.get("x-user-id") || "default";
    const account = await ensureAccount(uid);
    const trades = await getTradeHistory(account.id);
    return Response.json({ trades });
  } catch (e: any) {
    return Response.json({ error: e.message ?? "Failed to fetch history" }, { status: 500 });
  }
}
