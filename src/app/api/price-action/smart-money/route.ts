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
    const rows = await getDailyBars(symbol, 0, 0, 200);
    const agg = aggregate(rows, tf);
    const n = agg.length;
    if (n < 5) return Response.json({ s: "pending", symbol, timeframe: tf, bars: n });
    // FVG detection (last 20)
    const fvgs: {type:string;low:number;high:number;size:number}[] = [];
    for (let i=2;i<n;i++){
      const a=agg[i-2], b=agg[i-1], c=agg[i];
      // bullish FVG: c.low > a.high
      if (c.low > a.high) {
        fvgs.push({ type:"Bullish FVG", low:+a.high.toFixed(2), high:+c.low.toFixed(2), size:+(c.low-a.high).toFixed(2) });
      }
      // bearish FVG: c.high < a.low
      if (c.high < a.low) {
        fvgs.push({ type:"Bearish FVG", low:+c.high.toFixed(2), high:+a.low.toFixed(2), size:+(a.low-c.high).toFixed(2) });
      }
    }
    const recent = fvgs.slice(-8);
    // Order Block: last opposing candle before a strong displacement (last 3 bars)
    const obs: {type:string;low:number;high:number}[] = [];
    const last3 = agg.slice(-4);
    for (let i=1;i<last3.length;i++){
      const prev=last3[i-1], cur=last3[i];
      const body=Math.abs(cur.close-cur.open);
      const disp = body > 0 && (Math.abs(cur.close-cur.open)/(cur.high-cur.low||1)) > 0.6;
      if (disp) {
        if (cur.close > cur.open && prev.close < prev.open) obs.push({ type:"Bullish OB", low:+prev.low.toFixed(2), high:+prev.high.toFixed(2) });
        if (cur.close < cur.open && prev.close > prev.open) obs.push({ type:"Bearish OB", low:+prev.low.toFixed(2), high:+prev.high.toFixed(2) });
      }
    }
    // Liquidity sweep: last bar wick beyond recent swing high/low then close back
    const recentHighs = agg.slice(-21,-1).map((r:any)=>r.high);
    const recentLows = agg.slice(-21,-1).map((r:any)=>r.low);
    const sh = Math.max(...recentHighs); const sl = Math.min(...recentLows);
    const last = agg[n-1];
    const sweepBuy = last.high > sh && last.close < sh;
    const sweepSell = last.low < sl && last.close > sl;
    return Response.json({
      s:"ok", symbol, timeframe: tf, bars: n,
      fvgs: recent, orderBlocks: obs,
      liquiditySweep: sweepBuy?"Buy-side Sweep":sweepSell?"Sell-side Sweep":"None",
      lastSwingHigh: +sh.toFixed(2), lastSwingLow: +sl.toFixed(2),
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}
