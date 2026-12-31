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
  const wantFib = url.searchParams.get("fib") !== "0";
  const wantPivot = url.searchParams.get("pivot") !== "0";
  try {
    const rows = await getDailyBars(symbol, 0, 0, 300);
    const agg = aggregate(rows, tf);
    const highs = agg.map((r:any)=>r.high); const lows = agg.map((r:any)=>r.low);
    const bars = agg.map((r:any,i:number)=>({t:i,o:r.open,h:r.high,l:r.low,c:r.close,v:r.volume??0}));
    const atrVals = bars.length? atr(bars as any,14):[];
    const lastAtr = atrVals.length? atrVals[atrVals.length-1].value : 0;
    const zoneWidth = Math.max(lastAtr*0.2, 0.01);
    // swing pivots (support/resistance)
    const L=3,R=3;
    const supports:number[]=[]; const resistances:number[]=[];
    for(let i=L;i<agg.length-R;i++){
      let isH=true,isL=true;
      for(let j=i-L;j<=i+R;j++){if(j!==i){if(highs[j]>=highs[i])isH=false;if(lows[j]<=lows[i])isL=false;}}
      if(isH) resistances.push(highs[i]);
      if(isL) supports.push(lows[i]);
    }
    // cluster nearby levels
    function cluster(levels:number[]):{level:number;touches:number}[]{
      const out:{level:number;touches:number}[]=[];
      for(const lv of levels){
        const found=out.find(o=>Math.abs(o.level-lv)<=zoneWidth);
        if(found){found.level=(found.level+lv)/2;found.touches++;}
        else out.push({level:lv,touches:1});
      }
      return out.sort((a,b)=>b.touches-a.touches).slice(0,5);
    }
    const sup = cluster(supports); const res = cluster(resistances);
    const lastClose = agg.length? agg[agg.length-1].close : null;
    const periodHigh = agg.length? Math.max(...agg.map((r:any)=>r.high)) : null;
    const periodLow = agg.length? Math.min(...agg.map((r:any)=>r.low)) : null;
    const lastBar = agg.length? agg[agg.length-1] : null;
    // Fibonacci levels (returned as `levels` so the chart draws them)
    const fibLevels = (wantFib && periodHigh != null && periodLow != null)
      ? [0,23.6,38.2,50,61.8,78.6,100].map(p => +(periodLow! + ((periodHigh!-periodLow!)*p/100)).toFixed(2))
      : [];
    // Pivot points (returned as `extra.levels`)
    const pivotLevels = (wantPivot && lastBar)
      ? (() => {
          const pp = (lastBar.high+lastBar.low+lastBar.close)/3;
          return [
            +(lastBar.high + 2*(pp-lastBar.low)).toFixed(2),
            +(pp + (lastBar.high-lastBar.low)).toFixed(2),
            +(2*pp - lastBar.low).toFixed(2),
            +pp.toFixed(2),
            +(2*pp - lastBar.high).toFixed(2),
            +(pp - (lastBar.high-lastBar.low)).toFixed(2),
            +(lastBar.low - 2*(lastBar.high-pp)).toFixed(2),
          ];
        })()
      : [];
    return Response.json({
      s: agg.length>=10?"ok":"pending", symbol, timeframe: tf, bars: agg.length,
      atr: +lastAtr.toFixed(2), zoneWidth: +zoneWidth.toFixed(2),
      supports: sup.map(x=>({level:+x.level.toFixed(2),touches:x.touches})),
      resistances: res.map(x=>({level:+x.level.toFixed(2),touches:x.touches})),
      lastClose, periodHigh, periodLow, lastBar,
      levels: fibLevels,
      extra: { levels: pivotLevels },
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}
