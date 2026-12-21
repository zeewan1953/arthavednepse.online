import { db } from "@/lib/db";
import { getLiveSyncStatus } from "@/lib/live-sync";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET() {
  try {
    const r=await db.execute("SELECT symbol,lastTradedPrice,updatedAt FROM stocks");
    const sync=getLiveSyncStatus(),checkedAt=["ok","unchanged"].includes(sync.lastStatus)?sync.lastSuccessAt:0;
    return Response.json({readAt:Date.now(),checkedAt,quotes:r.rows.map(x=>({symbol:String(x.symbol),price:Number(x.lastTradedPrice),ingestedAt:Number(x.updatedAt)}))});
  } catch {return Response.json({error:"Quote cache unavailable"},{status:503});}
}
