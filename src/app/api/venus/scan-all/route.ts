import { getEngineOverview } from "@/lib/engines/service";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=300;
export async function GET() {
  try {
    const data=await getEngineOverview();
    const rows=data.venus.signals.map(s=>({symbol:s.symbol,sector:s.sector,ltp:s.decision.close,changePct:null,
      detected:s.decision.reasons.length,total:s.decision.reasons.length,activeFeatures:s.decision.reasons,status:s.approved?"APPROVED":"RESEARCH"}));
    return Response.json({scannedAt:Date.parse(data.generatedAt),count:rows.length,failed:0,rows});
  } catch {return Response.json({message:"Market history is temporarily unavailable."},{status:503});}
}

