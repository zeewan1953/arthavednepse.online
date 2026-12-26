import { getDailyBars } from "@/lib/charting/store";
import { atr } from "@/lib/charting/indicators";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function aggregate(rows:any[],tf:string):any[]{if(tf==="Daily")return rows;const groups=new Map<string,any[]>();for(const r of rows){const key=tf==="Weekly"?r.tradeDate.slice(0,4)+"-W"+w(r.tradeDate):r.tradeDate.slice(0,7);const arr=groups.get(key)??[];arr.push(r);groups.set(key,arr);}const out:any[]=[];for(const arr of groups.values()){const s=arr.slice().sort((a:any,b:any)=>a.tradeDate.localeCompare(b.tradeDate));out.push({tradeDate:s[s.length-1].tradeDate,open:s[0].open,high:Math.max(...s.map((x:any)=>x.high)),low:Math.min(...s.map((x:any)=>x.low)),close:s[s.length-1].close,volume:s.reduce((a:number,x:any)=>a+(x.volume??0),0)});}return out.sort((a:any,b:any)=>a.tradeDate.localeCompare(b.tradeDate));}
function w(d:string):string{const date=new Date(d+"T00:00:00Z");const tmp=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate()));const dn=tmp.getUTCDay()||7;tmp.setUTCDate(tmp.getUTCDate()+4-dn);const ys=new Date(Date.UTC(tmp.getUTCFullYear(),0,1));return String(Math.ceil(((tmp.getTime()-ys.getTime())/86400000+1)/7)).padStart(2,"0");}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = (url.searchParams.get("symbol") ?? "NABIL").toUpperCase();
  const tf = url.searchParams.get("tf") ?? "Daily";
  const capital = parseFloat(url.searchParams.get("capital") ?? "100000");
  const riskPct = parseFloat(url.searchParams.get("riskPct") ?? "1");
  try {
    const rows = await getDailyBars(symbol, 0, 0, 120);
    const agg = aggregate(rows, tf);
    const n = agg.length;
    if (n < 20) return Response.json({ s: "pending", symbol, timeframe: tf, bars: n });
    const bars = agg.map((r:any,i:number)=>({t:i,o:r.open,h:r.high,l:r.low,c:r.close,v:r.volume??0}));
    const atrVals = atr(bars as any, 14);
    const lastAtr = atrVals.length? atrVals[atrVals.length-1].value : 0;
    const last = agg[n-1];
    const entry = last.close;
    const stopLoss = +(entry - lastAtr*1.5).toFixed(2);
    const riskPerShare = entry - stopLoss;
    const maxRisk = capital * (riskPct/100);
    const positionSize = riskPerShare>0 ? Math.floor(maxRisk / riskPerShare) : 0;
    const t1 = +(entry + riskPerShare*1).toFixed(2);
    const t2 = +(entry + riskPerShare*2).toFixed(2);
    const t3 = +(entry + riskPerShare*3).toFixed(2);
    const rr = riskPerShare>0 ? 1 : 0;
    return Response.json({
      s:"ok", symbol, timeframe: tf, bars: n,
      entry: +entry.toFixed(2), stopLoss, riskPerShare: +riskPerShare.toFixed(2),
      target1: t1, target2: t2, target3: t3,
      riskReward: rr, positionSize, maxRisk: +maxRisk.toFixed(2),
      note: "Analysis tool only. No order placed.",
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}
