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
    if (n < 20) return Response.json({ s: "pending", symbol, timeframe: tf, bars: n });
    const highs = agg.map((r:any)=>r.high); const lows=agg.map((r:any)=>r.low); const closes=agg.map((r:any)=>r.close); const vols=agg.map((r:any)=>r.volume??0);
    // resistance/support from last 20 bars (excluding last)
    const window = agg.slice(-21, -1);
    const resistance = Math.max(...window.map((r:any)=>r.high));
    const support = Math.min(...window.map((r:any)=>r.low));
    const last = agg[n-1];
    const lastClose = last.close;
    const breakoutBull = lastClose > resistance;
    const breakdownBear = lastClose < support;
    const avgVol = vols.slice(-21,-1).reduce((a,v)=>a+v,0)/20;
    const volConfirm = avgVol>0 ? last.volume/avgVol >= 1.5 : false;
    // retest: if breakout, check if price returned to resistance zone
    let retest = "None";
    if (breakoutBull) {
      const since = agg.slice(-5);
      const minLow = Math.min(...since.map((r:any)=>r.low));
      if (minLow <= resistance*1.01 && minLow >= resistance*0.99) retest = "Retesting";
      else if (lastClose > resistance) retest = "Holding";
    }
    if (breakdownBear) {
      const since = agg.slice(-5);
      const maxHigh = Math.max(...since.map((r:any)=>r.high));
      if (maxHigh >= support*0.99 && maxHigh <= support*1.01) retest = "Retesting";
      else if (lastClose < support) retest = "Holding";
    }
    return Response.json({
      s:"ok", symbol, timeframe: tf, bars: n,
      resistance: +resistance.toFixed(2), support: +support.toFixed(2),
      lastClose: +lastClose.toFixed(2),
      breakout: breakoutBull?"Bullish Breakout":breakdownBear?"Bearish Breakdown":"None",
      volumeConfirm: volConfirm, retest,
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}
