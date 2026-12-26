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
    const n = agg.length;
    if (n < 30) return Response.json({ s: "pending", symbol, timeframe: tf, bars: n });
    const highs = agg.map((r:any)=>r.high); const lows = agg.map((r:any)=>r.low);
    const L=3,R=3;
    const pivotsH:number[]=[]; const pivotsL:number[]=[];
    for(let i=L;i<n-R;i++){
      let isH=true,isL=true;
      for(let j=i-L;j<=i+R;j++){if(j!==i){if(highs[j]>=highs[i])isH=false;if(lows[j]<=lows[i])isL=false;}}
      if(isH)pivotsH.push(i); if(isL)pivotsL.push(i);
    }
    const patterns:string[]=[];
    // Double Top: last two swing highs within 2%
    if(pivotsH.length>=2){
      const a=pivotsH[pivotsH.length-2], b=pivotsH[pivotsH.length-1];
      const ha=highs[a], hb=highs[b];
      if(Math.abs(ha-hb)/((ha+hb)/2) <= 0.02) patterns.push("Double Top");
    }
    // Double Bottom
    if(pivotsL.length>=2){
      const a=pivotsL[pivotsL.length-2], b=pivotsL[pivotsL.length-1];
      const la=lows[a], lb=lows[b];
      if(Math.abs(la-lb)/((la+lb)/2) <= 0.02) patterns.push("Double Bottom");
    }
    // Ascending triangle: higher lows + flat resistance
    if(pivotsL.length>=2 && pivotsH.length>=2){
      const l1=lows[pivotsL[pivotsL.length-2]], l2=lows[pivotsL[pivotsL.length-1]];
      const h1=highs[pivotsH[pivotsH.length-2]], h2=highs[pivotsH[pivotsH.length-1]];
      if(l2>l1 && Math.abs(h1-h2)/h1 <= 0.015) patterns.push("Ascending Triangle");
      if(l2<l1 && Math.abs(h1-h2)/h1 <= 0.015) patterns.push("Descending Triangle");
      if(l2>l1 && h2<h1) patterns.push("Symmetrical Triangle");
    }
    return Response.json({
      s:"ok", symbol, timeframe: tf, bars: n,
      swingHighs: pivotsH.length, swingLows: pivotsL.length,
      patterns: patterns.length? patterns : ["None detected"],
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}
