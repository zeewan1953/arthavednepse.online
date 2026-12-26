import { getDailyBars } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function aggregate(rows:any[],tf:string):any[]{if(tf==="Daily")return rows;const groups=new Map<string,any[]>();for(const r of rows){const key=tf==="Weekly"?r.tradeDate.slice(0,4)+"-W"+w(r.tradeDate):r.tradeDate.slice(0,7);const arr=groups.get(key)??[];arr.push(r);groups.set(key,arr);}const out:any[]=[];for(const arr of groups.values()){const s=arr.slice().sort((a:any,b:any)=>a.tradeDate.localeCompare(b.tradeDate));out.push({tradeDate:s[s.length-1].tradeDate,open:s[0].open,high:Math.max(...s.map((x:any)=>x.high)),low:Math.min(...s.map((x:any)=>x.low)),close:s[s.length-1].close,volume:s.reduce((a:number,x:any)=>a+(x.volume??0),0)});}return out.sort((a:any,b:any)=>a.tradeDate.localeCompare(b.tradeDate));}
function w(d:string):string{const date=new Date(d+"T00:00:00Z");const tmp=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate()));const dn=tmp.getUTCDay()||7;tmp.setUTCDate(tmp.getUTCDate()+4-dn);const ys=new Date(Date.UTC(tmp.getUTCFullYear(),0,1));return String(Math.ceil(((tmp.getTime()-ys.getTime())/86400000+1)/7)).padStart(2,"0");}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = (url.searchParams.get("symbol") ?? "NABIL").toUpperCase();
  const tf = url.searchParams.get("tf") ?? "Daily";
  try {
    const rows = await getDailyBars(symbol, 0, 0, 120);
    const agg = aggregate(rows, tf);
    const n = agg.length;
    if (n < 30) return Response.json({ s: "pending", symbol, timeframe: tf, bars: n });
    const closes = agg.map((r:any)=>r.close);
    const highs = agg.map((r:any)=>r.high); const lows = agg.map((r:any)=>r.low);
    const vols = agg.map((r:any)=>r.volume??0);
    const rangeHigh = Math.max(...highs.slice(-40));
    const rangeLow = Math.min(...lows.slice(-40));
    const range = rangeHigh - rangeLow;
    const mid = (rangeHigh+rangeLow)/2;
    const lastClose = closes[n-1];
    const avgVol = vols.reduce((a,v)=>a+v,0)/n;
    const lastVol = vols[n-1];
    // phase: accumulation if price in lower half of range + volume contraction; distribution if upper half
    let phase = "Trading Range";
    if (lastClose < mid && lastVol < avgVol*0.8) phase = "Accumulation (candidate)";
    else if (lastClose > mid && lastVol < avgVol*0.8) phase = "Distribution (candidate)";
    else if (lastClose > mid) phase = "Markup (candidate)";
    else phase = "Markdown (candidate)";
    // spring: last low below rangeLow then close back above
    const spring = lows[n-1] < rangeLow && closes[n-1] > rangeLow;
    const upthrust = highs[n-1] > rangeHigh && closes[n-1] < rangeHigh;
    return Response.json({
      s:"ok", symbol, timeframe: tf, bars: n,
      rangeHigh: +rangeHigh.toFixed(2), rangeLow: +rangeLow.toFixed(2),
      mid: +mid.toFixed(2), phase, spring, upthrust,
      lastClose: +lastClose.toFixed(2),
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}
