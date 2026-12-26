import { getDailyBars, listStockSymbols } from "@/lib/charting/store";
import { isOrdinaryShare } from "@/lib/instrument-filter";
import { ema } from "@/lib/charting/indicators";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function agg(rows:any[],tf:string):any[]{if(tf==="Daily")return rows;const groups=new Map<string,any[]>();for(const r of rows){const key=tf==="Weekly"?r.tradeDate.slice(0,4)+"-W"+w(r.tradeDate):r.tradeDate.slice(0,7);const arr=groups.get(key)??[];arr.push(r);groups.set(key,arr);}const out:any[]=[];for(const arr of groups.values()){const s=arr.slice().sort((a:any,b:any)=>a.tradeDate.localeCompare(b.tradeDate));out.push({tradeDate:s[s.length-1].tradeDate,open:s[0].open,high:Math.max(...s.map((x:any)=>x.high)),low:Math.min(...s.map((x:any)=>x.low)),close:s[s.length-1].close});}return out.sort((a:any,b:any)=>a.tradeDate.localeCompare(b.tradeDate));}
function w(d:string):string{const date=new Date(d+"T00:00:00Z");const tmp=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate()));const dn=tmp.getUTCDay()||7;tmp.setUTCDate(tmp.getUTCDate()+4-dn);const ys=new Date(Date.UTC(tmp.getUTCFullYear(),0,1));return String(Math.ceil(((tmp.getTime()-ys.getTime())/86400000+1)/7)).padStart(2,"0");}

function biasOf(rows:any[]):string{
  if(rows.length<50)return "Insufficient";
  const bars=rows.map((r:any,i:number)=>({t:i,o:r.open,h:r.high,l:r.low,c:r.close,v:0}));
  const e20=ema(bars as any,20);const e50=ema(bars as any,50);const e200=ema(bars as any,200);
  const a=e20.length?e20[e20.length-1].value:null;
  const b=e50.length?e50[e50.length-1].value:null;
  const c=e200.length?e200[e200.length-1].value:null;
  if(a==null||b==null||c==null)return "Insufficient";
  if(a>b && b>c) return "Bullish";
  if(a<b && b<c) return "Bearish";
  return "Mixed";
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  try {
    const symbols = await listStockSymbols();
    const ordinary = symbols.filter(s => isOrdinaryShare(s.symbol, s.name, null));
    const rows: {symbol:string;daily:string;weekly:string;monthly:string;aligned:string}[] = [];
    let aligned=0;
    for (const s of ordinary.slice(0, 60)) {
      const r = await getDailyBars(s.symbol, 0, 0, 200).catch(()=>[]);
      if (!r || r.length < 50) continue;
      const daily = biasOf(r);
      const weekly = biasOf(agg(r,"Weekly"));
      const monthly = biasOf(agg(r,"Monthly"));
      const al = daily===weekly && weekly===monthly && daily!=="Mixed" && daily!=="Insufficient";
      if (al) aligned++;
      rows.push({ symbol: s.symbol, daily, weekly, monthly, aligned: al?"Aligned":"Not aligned" });
    }
    return Response.json({ s:"ok", scanned: rows.length, totalEligible: ordinary.length, aligned, rows });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}
