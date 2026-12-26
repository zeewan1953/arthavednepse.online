import { getDailyBars } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function aggregate(rows:any[],tf:string):any[]{if(tf==="Daily")return rows;const groups=new Map<string,any[]>();for(const r of rows){const key=tf==="Weekly"?r.tradeDate.slice(0,4)+"-W"+w(r.tradeDate):r.tradeDate.slice(0,7);const arr=groups.get(key)??[];arr.push(r);groups.set(key,arr);}const out:any[]=[];for(const arr of groups.values()){const s=arr.slice().sort((a:any,b:any)=>a.tradeDate.localeCompare(b.tradeDate));out.push({tradeDate:s[s.length-1].tradeDate,open:s[0].open,high:Math.max(...s.map((x:any)=>x.high)),low:Math.min(...s.map((x:any)=>x.low)),close:s[s.length-1].close,volume:s.reduce((a:number,x:any)=>a+(x.volume??0),0)});}return out.sort((a:any,b:any)=>a.tradeDate.localeCompare(b.tradeDate));}
function w(d:string):string{const date=new Date(d+"T00:00:00Z");const tmp=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate()));const dn=tmp.getUTCDay()||7;tmp.setUTCDate(tmp.getUTCDate()+4-dn);const ys=new Date(Date.UTC(tmp.getUTCFullYear(),0,1));return String(Math.ceil(((tmp.getTime()-ys.getTime())/86400000+1)/7)).padStart(2,"0");}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = (url.searchParams.get("symbol") ?? "NABIL").toUpperCase();
  const tf = url.searchParams.get("tf") ?? "Daily";
  const countback = Math.min(parseInt(url.searchParams.get("countback") ?? "200", 10) || 200, 500);
  try {
    const rows = await getDailyBars(symbol, 0, 0, countback);
    const agg = aggregate(rows, tf);
    const t = agg.map((r:any) => r.tradeDate);
    // convert tradeDate to unix timestamp (seconds) for chart
    const ts = agg.map((r:any) => Math.floor(new Date(r.tradeDate + "T00:00:00Z").getTime()/1000));
    return Response.json({
      s: agg.length ? "ok" : "pending",
      symbol, timeframe: tf, count: agg.length,
      t: ts, o: agg.map((r:any)=>r.open), h: agg.map((r:any)=>r.high),
      l: agg.map((r:any)=>r.low), c: agg.map((r:any)=>r.close), v: agg.map((r:any)=>r.volume??0),
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}