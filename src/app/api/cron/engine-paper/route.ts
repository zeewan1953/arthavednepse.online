import { tickEnginePaper } from "@/lib/engines/paper";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=300;
export async function GET(req:Request) {
  const secret=process.env.CRON_SECRET;
  if(process.env.VERCEL&&(!secret||req.headers.get("authorization")!=="Bearer "+secret))
    return Response.json({ok:false},{status:401});
  if(secret&&req.headers.get("authorization")!=="Bearer "+secret)return Response.json({ok:false},{status:401});
  const result=await tickEnginePaper();
  return Response.json({ok:result.available,lastDate:result.lastDate,message:result.message},{status:result.available?200:503});
}

