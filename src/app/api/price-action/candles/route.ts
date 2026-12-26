import { getDailyBars } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function aggregate(rows: any[], tf: string): any[] {
  if (tf === "Daily") return rows;
  const groups = new Map<string, any[]>();
  for (const r of rows) {
    const key = tf === "Weekly" ? r.tradeDate.slice(0, 4) + "-W" + w(r.tradeDate) : r.tradeDate.slice(0, 7);
    const arr = groups.get(key) ?? []; arr.push(r); groups.set(key, arr);
  }
  const out: any[] = [];
  for (const arr of groups.values()) {
    const s = arr.slice().sort((a:any,b:any)=>a.tradeDate.localeCompare(b.tradeDate));
    out.push({ tradeDate: s[s.length-1].tradeDate, open: s[0].open, high: Math.max(...s.map((x:any)=>x.high)), low: Math.min(...s.map((x:any)=>x.low)), close: s[s.length-1].close, volume: s.reduce((a:number,x:any)=>a+(x.volume??0),0) });
  }
  return out.sort((a:any,b:any)=>a.tradeDate.localeCompare(b.tradeDate));
}
function w(d:string):string{const date=new Date(d+"T00:00:00Z");const tmp=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate()));const dn=tmp.getUTCDay()||7;tmp.setUTCDate(tmp.getUTCDate()+4-dn);const ys=new Date(Date.UTC(tmp.getUTCFullYear(),0,1));return String(Math.ceil(((tmp.getTime()-ys.getTime())/86400000+1)/7)).padStart(2,"0");}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = (url.searchParams.get("symbol") ?? "NABIL").toUpperCase();
  const tf = url.searchParams.get("tf") ?? "Daily";
  try {
    const rows = await getDailyBars(symbol, 0, 0, 200);
    const agg = aggregate(rows, tf);
    const n = agg.length;
    if (n < 3) return Response.json({ s: "pending", symbol, timeframe: tf, bars: n });
    const last = agg[n-1], prev = agg[n-2], prev2 = n>=3?agg[n-3]:null;
    const body = Math.abs(last.close-last.open);
    const range = last.high-last.low;
    const upperWick = last.high - Math.max(last.open,last.close);
    const lowerWick = Math.min(last.open,last.close) - last.low;
    const bodyRatio = range>0 ? body/range : 0;
    const patterns: string[] = [];
    // Doji
    if (range>0 && body/range <= 0.1) patterns.push("Doji");
    // Hammer
    if (range>0 && lowerWick >= 2*body && upperWick <= 0.25*range && bodyRatio>0) patterns.push("Hammer");
    // Shooting Star
    if (range>0 && upperWick >= 2*body && lowerWick <= 0.25*range) patterns.push("Shooting Star");
    // Bullish Engulfing
    if (prev.close < prev.open && last.close > last.open && last.open <= prev.close && last.close >= prev.open) patterns.push("Bullish Engulfing");
    // Bearish Engulfing
    if (prev.close > prev.open && last.close < last.open && last.open >= prev.close && last.close <= prev.open) patterns.push("Bearish Engulfing");
    // Inside Bar
    if (last.high < prev.high && last.low > prev.low) patterns.push("Inside Bar");
    // Outside Bar
    if (last.high > prev.high && last.low < prev.low) patterns.push("Outside Bar");
    // Morning Star
    if (prev2 && prev2.close < prev2.open && Math.abs(prev.close-prev.open) <= (prev2.open-prev2.close)*0.3 && last.close > last.open && last.close > (prev2.open+prev2.close)/2) patterns.push("Morning Star");
    // Evening Star
    if (prev2 && prev2.close > prev2.open && Math.abs(prev.close-prev.open) <= (prev2.close-prev2.open)*0.3 && last.close < last.open && last.close < (prev2.open+prev2.close)/2) patterns.push("Evening Star");
    const direction = last.close >= last.open ? "Bullish" : "Bearish";
    return Response.json({
      s: "ok", symbol, timeframe: tf, bars: n,
      lastClose: last.close, body: +body.toFixed(2), range: +range.toFixed(2),
      upperWick: +upperWick.toFixed(2), lowerWick: +lowerWick.toFixed(2),
      bodyRatio: +bodyRatio.toFixed(3), direction,
      patterns: patterns.length? patterns : ["None"],
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}
