import { getDailyBars } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function aggregate(rows:any[],tf:string):any[]{if(tf==="Daily")return rows;const groups=new Map<string,any[]>();for(const r of rows){const key=tf==="Weekly"?r.tradeDate.slice(0,4)+"-W"+w(r.tradeDate):r.tradeDate.slice(0,7);const arr=groups.get(key)??[];arr.push(r);groups.set(key,arr);}const out:any[]=[];for(const arr of groups.values()){const s=arr.slice().sort((a:any,b:any)=>a.tradeDate.localeCompare(b.tradeDate));out.push({tradeDate:s[s.length-1].tradeDate,open:s[0].open,high:Math.max(...s.map((x:any)=>x.high)),low:Math.min(...s.map((x:any)=>x.low)),close:s[s.length-1].close});}return out.sort((a:any,b:any)=>a.tradeDate.localeCompare(b.tradeDate));}
function w(d:string):string{const date=new Date(d+"T00:00:00Z");const tmp=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate()));const dn=tmp.getUTCDay()||7;tmp.setUTCDate(tmp.getUTCDate()+4-dn);const ys=new Date(Date.UTC(tmp.getUTCFullYear(),0,1));return String(Math.ceil(((tmp.getTime()-ys.getTime())/86400000+1)/7)).padStart(2,"0");}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = (url.searchParams.get("symbol") ?? "NABIL").toUpperCase();
  const tf = url.searchParams.get("tf") ?? "Daily";
  try {
    const rows = await getDailyBars(symbol, 0, 0, 200);
    const agg = aggregate(rows, tf);
    const highs=agg.map((r:any)=>r.high); const lows=agg.map((r:any)=>r.low);
    // find swing high/low over last 60 bars
    const slice = agg.slice(-60);
    const sh = Math.max(...slice.map((r:any)=>r.high));
    const sl = Math.min(...slice.map((r:any)=>r.low));
    const range = sh - sl;
    const retraceLevels = [0.236,0.382,0.5,0.618,0.786];
    const extLevels = [1.0,1.272,1.618,2.0,2.618];
    const uptrend = agg[agg.length-1].close >= agg[agg.length-60]?.close;
    const retracements = retraceLevels.map(lv => ({
      level: lv,
      price: uptrend ? +(sh - range*lv).toFixed(2) : +(sl + range*lv).toFixed(2),
    }));
    const extensions = extLevels.map(lv => ({
      level: lv,
      price: uptrend ? +(sl + range*lv).toFixed(2) : +(sh - range*lv).toFixed(2),
    }));
    return Response.json({
      s: agg.length>=20?"ok":"pending", symbol, timeframe: tf, bars: agg.length,
      swingHigh: +sh.toFixed(2), swingLow: +sl.toFixed(2), range: +range.toFixed(2),
      direction: uptrend?"Uptrend":"Downtrend",
      retracements, extensions,
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}
