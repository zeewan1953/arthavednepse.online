import { readScannerPaper } from "@/lib/scanner2/paper-service";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET() {
  try{return Response.json(readScannerPaper(),{headers:{"Cache-Control":"no-store"}});}
  catch{return Response.json({error:"Paper research unavailable"},{status:503});}
}
