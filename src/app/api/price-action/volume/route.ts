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
    const vols = agg.map((r:any)=>r.volume??0);
    const closes = agg.map((r:any)=>r.close);
    const lastVol = vols[n-1];
    const avg20 = vols.slice(-21,-1).reduce((a,v)=>a+v,0)/Math.max(1,vols.slice(-21,-1).length);
    const rvol = avg20>0 ? lastVol/avg20 : 0;
    // OBV
    let obv=0;
    for(let i=1;i<n;i++){if(closes[i]>closes[i-1])obv+=vols[i];else if(closes[i]<closes[i-1])obv-=vols[i];}
    // VWAP (session = all bars)
    let pv=0,vv=0;
    for(const r of agg){const tp=(r.high+r.low+r.close)/3; pv+=tp*(r.volume??0); vv+=(r.volume??0);}
    const vwap = vv>0? pv/vv : null;
    // MFI 14
    const period=14;
    let posMF=0,negMF=0;
    for(let i=n-period;i<n;i++){
      if(i<=0)continue;
      const tp=(agg[i].high+agg[i].low+agg[i].close)/3;
      const prevTp=(agg[i-1].high+agg[i-1].low+agg[i-1].close)/3;
      const mf=tp*(agg[i].volume??0);
      if(tp>prevTp)posMF+=mf;else if(tp<prevTp)negMF+=mf;
    }
    const mfi = negMF===0?100 : 100 - 100/(1+posMF/negMF);
    // CMF 20
    const cmfN=Math.min(20,n);
    let mfvs=0,vols20=0;
    for(let i=n-cmfN;i<n;i++){
      const h=agg[i].high,l=agg[i].low,c=agg[i].close;
      const mfm = h===l?0:((c-l)-(h-c))/(h-l);
      mfvs += mfm*(agg[i].volume??0);
      vols20 += agg[i].volume??0;
    }
    const cmf = vols20>0? mfvs/vols20 : 0;
    const volumeSpike = rvol >= 2;
    return Response.json({
      s:"ok", symbol, timeframe: tf, bars: n,
      lastVolume: lastVol, avgVolume20: +avg20.toFixed(0), rvol: +rvol.toFixed(2),
      obv, vwap: vwap?+vwap.toFixed(2):null, mfi: +mfi.toFixed(2), cmf: +cmf.toFixed(3),
      volumeSpike,
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}
