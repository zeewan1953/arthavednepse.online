import { getDailyBars, listStockSymbols } from "@/lib/charting/store";
import { isOrdinaryShare } from "@/lib/instrument-filter";
import { ema } from "@/lib/charting/indicators";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const tf = url.searchParams.get("tf") ?? "Daily";
  try {
    const symbols = await listStockSymbols();
    const ordinary = symbols.filter(s => isOrdinaryShare(s.symbol, s.name, null));
    let bullish=0, bearish=0, neutral=0, strong=0;
    const top: {symbol:string;score:number;bias:string}[] = [];
    for (const s of ordinary.slice(0, 80)) {
      const rows = await getDailyBars(s.symbol, 0, 0, 120).catch(()=>[]);
      if (!rows || rows.length < 50) { neutral++; continue; }
      const bars = rows.map((r:any,i:number)=>({t:i,o:r.open,h:r.high,l:r.low,c:r.close,v:r.volume??0}));
      const e20 = ema(bars as any, 20); const e50 = ema(bars as any, 50); const e200 = ema(bars as any, 200);
      const a = e20.length? e20[e20.length-1].value : null;
      const b = e50.length? e50[e50.length-1].value : null;
      const c = e200.length? e200[e200.length-1].value : null;
      let bias = "Mixed";
      if (a!=null && b!=null && c!=null) {
        if (a>b && b>c) { bias="Bullish"; bullish++; }
        else if (a<b && b<c) { bias="Bearish"; bearish++; }
        else { bias="Mixed"; neutral++; }
      } else neutral++;
      const score = (bias==="Bullish"?70: bias==="Bearish"?30:50);
      if (score>=65) strong++;
      top.push({ symbol: s.symbol, score, bias });
    }
    top.sort((x,y)=>y.score-x.score);
    return Response.json({
      s:"ok", timeframe: tf,
      totalEligible: ordinary.length, scanned: Math.min(ordinary.length,80),
      bullish, bearish, neutral, strongSetups: strong,
      top: top.slice(0,10),
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}
