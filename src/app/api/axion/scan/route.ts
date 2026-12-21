import { getSetupScan } from "@/lib/scanner2/service";
import { scannerValidation } from "@/lib/scanner2/validation";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET() {
  try {
    const scan=await getSetupScan(),validation=scannerValidation();
    return Response.json({...scan,validation,
      suppressedCount:validation.passed?0:scan.top20.length,
      allScores:validation.passed?scan.allScores:[],top20:validation.passed?scan.top20:[],watchlist:validation.passed?scan.watchlist:[]});
  } catch(e){return Response.json({error:e instanceof Error?e.message:"Scan failed"},{status:500});}
}
