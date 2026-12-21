import { getEngineOverview } from "@/lib/engines/service";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=300;
export async function GET() {
  try {
    const data=await getEngineOverview();
    const rows=data.observations.map(o=>({symbol:o.symbol,sector:o.sector,ltp:o.close,changePct:null,
      detected:o.events.length,total:8,activeSignals:o.events,readiness:0,gate:"SHADOW_ONLY",noData:false,status:"OK",
      events:o.events.map(type=>({type,status:"DETECTED"})),structure:o.structure}));
    return Response.json({scannedAt:Date.parse(data.generatedAt),count:rows.length,failed:0,rows});
  } catch {return Response.json({message:"Market history is temporarily unavailable."},{status:503});}
}

