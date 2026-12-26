import { getDailyBars } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function aggregate(rows: any[], tf: string): any[] {
  if (tf === "Daily") return rows;
  const groups = new Map<string, any[]>();
  for (const r of rows) {
    const key = tf === "Weekly" ? r.tradeDate.slice(0, 4) + "-W" + weekNum(r.tradeDate) : r.tradeDate.slice(0, 7);
    const arr = groups.get(key) ?? [];
    arr.push(r);
    groups.set(key, arr);
  }
  const out: any[] = [];
  for (const arr of groups.values()) {
    const sorted = arr.slice().sort((a: any, b: any) => a.tradeDate.localeCompare(b.tradeDate));
    out.push({ tradeDate: sorted[sorted.length-1].tradeDate, open: sorted[0].open, high: Math.max(...sorted.map((x:any)=>x.high)), low: Math.min(...sorted.map((x:any)=>x.low)), close: sorted[sorted.length-1].close, volume: sorted.reduce((s:number,x:any)=>s+(x.volume??0),0) });
  }
  return out.sort((a:any,b:any)=>a.tradeDate.localeCompare(b.tradeDate));
}
function weekNum(d:string):string{const date=new Date(d+"T00:00:00Z");const tmp=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate()));const dn=tmp.getUTCDay()||7;tmp.setUTCDate(tmp.getUTCDate()+4-dn);const ys=new Date(Date.UTC(tmp.getUTCFullYear(),0,1));return String(Math.ceil(((tmp.getTime()-ys.getTime())/86400000+1)/7)).padStart(2,"0");}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = (url.searchParams.get("symbol") ?? "NABIL").toUpperCase();
  const tf = url.searchParams.get("tf") ?? "Daily";
  const L = 3, R = 3;
  try {
    const rows = await getDailyBars(symbol, 0, 0, 500);
    const agg = aggregate(rows, tf);
    const highs = agg.map((r:any)=>r.high); const lows = agg.map((r:any)=>r.low); const closes = agg.map((r:any)=>r.close);
    // swing detection (confirmed pivots)
    const swingHighs: number[] = []; const swingLows: number[] = [];
    for (let i = L; i < agg.length - R; i++) {
      const h = highs[i];
      let isH = true;
      for (let j = i-L; j <= i+R; j++) { if (j !== i && highs[j] >= h) { isH = false; break; } }
      if (isH) swingHighs.push(i);
      const l = lows[i];
      let isL = true;
      for (let j = i-L; j <= i+R; j++) { if (j !== i && lows[j] <= l) { isL = false; break; } }
      if (isL) swingLows.push(i);
    }
    // HH/HL/LH/LL classification
    let hh=0,hl=0,lh=0,ll=0;
    for (let k=1;k<swingHighs.length;k++){ if(highs[swingHighs[k]]>highs[swingHighs[k-1]])hh++; else lh++; }
    for (let k=1;k<swingLows.length;k++){ if(lows[swingLows[k]]>lows[swingLows[k-1]])hl++; else ll++; }
    // BOS: close beyond last swing high/low
    const lastSH = swingHighs.length? swingHighs[swingHighs.length-1] : -1;
    const lastSL = swingLows.length? swingLows[swingLows.length-1] : -1;
    const lastClose = closes[closes.length-1];
    const bosBull = lastSH>=0 && lastClose > highs[lastSH];
    const bosBear = lastSL>=0 && lastClose < lows[lastSL];
    // CHoCH: first break opposite to trend
    const trend = (hh>lh && hl>ll) ? "Bullish" : (lh>hh && ll>hl) ? "Bearish" : "Mixed";
    const chochBull = trend==="Bearish" && bosBull;
    const chochBear = trend==="Bullish" && bosBear;
    return Response.json({
      s: agg.length>=10?"ok":"pending",
      symbol, timeframe: tf, bars: agg.length,
      swingHighs: swingHighs.length, swingLows: swingLows.length,
      hh, hl, lh, ll, trend,
      bos: bosBull?"Bullish BOS":bosBear?"Bearish BOS":"None",
      choch: chochBull?"Bullish CHoCH":chochBear?"Bearish CHoCH":"None",
      lastSwingHigh: lastSH>=0? highs[lastSH]:null,
      lastSwingLow: lastSL>=0? lows[lastSL]:null,
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}
