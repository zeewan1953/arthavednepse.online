import { getEngineOverview } from "@/lib/engines/service";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=300;
export async function GET() {
  try {return Response.json(await getEngineOverview(),{headers:{"Cache-Control":"no-store"}});}
  catch {return Response.json({message:"Market history is temporarily unavailable."},{status:503});}
}

