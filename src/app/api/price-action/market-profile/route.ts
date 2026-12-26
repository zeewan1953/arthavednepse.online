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
    // price buckets
    const minP = Math.min(...agg.map((r:any)=>r.low));
    const maxP = Math.max(...agg.map((r:any)=>r.high));
    const buckets = 40;
    const step = (maxP-minP)/buckets;
    const volByBucket = new Array(buckets).fill(0);
    for (const r of agg) {
      const tp = (r.high+r.low+r.close)/3;
      const idx = Math.min(buckets-1, Math.max(0, Math.floor((tp-minP)/step)));
      volByBucket[idx] += r.volume??0;
    }
    let pocIdx = 0;
    for (let i=1;i<buckets;i++) if (volByBucket[i]>volByBucket[pocIdx]) pocIdx=i;
    const poc = minP + (pocIdx+0.5)*step;
    // value area 70%
    const total = volByBucket.reduce((a,v)=>a+v,0);
    const target = total*0.7;
    let vaVol = volByBucket[pocIdx];
    let lo = pocIdx, hi = pocIdx;
    while (vaVol < target && (lo>0 || hi<buckets-1)) {
      const leftVol = lo>0 ? volByBucket[lo-1] : -1;
      const rightVol = hi<buckets-1 ? volByBucket[hi+1] : -1;
      if (rightVol >= leftVol) { hi++; vaVol += volByBucket[hi]; }
      else { lo--; vaVol += volByBucket[lo]; }
    }
    const vah = minP + (hi+1)*step;
    const val = minP + lo*step;
    return Response.json({
      s:"ok", symbol, timeframe: tf, bars: n,
      poc: +poc.toFixed(2), vah: +vah.toFixed(2), val: +val.toFixed(2),
      method: "OHLCV approximation (typical price)",
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}
