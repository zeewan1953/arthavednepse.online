import { getDailyBars } from "@/lib/charting/store";
import { ema, atr } from "@/lib/charting/indicators";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function aggregate(rows:any[],tf:string):any[]{if(tf==="Daily")return rows;const groups=new Map<string,any[]>();for(const r of rows){const key=tf==="Weekly"?r.tradeDate.slice(0,4)+"-W"+w(r.tradeDate):r.tradeDate.slice(0,7);const arr=groups.get(key)??[];arr.push(r);groups.set(key,arr);}const out:any[]=[];for(const arr of groups.values()){const s=arr.slice().sort((a:any,b:any)=>a.tradeDate.localeCompare(b.tradeDate));out.push({tradeDate:s[s.length-1].tradeDate,open:s[0].open,high:Math.max(...s.map((x:any)=>x.high)),low:Math.min(...s.map((x:any)=>x.low)),close:s[s.length-1].close});}return out.sort((a:any,b:any)=>a.tradeDate.localeCompare(b.tradeDate));}
function w(d:string):string{const date=new Date(d+"T00:00:00Z");const tmp=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate()));const dn=tmp.getUTCDay()||7;tmp.setUTCDate(tmp.getUTCDate()+4-dn);const ys=new Date(Date.UTC(tmp.getUTCFullYear(),0,1));return String(Math.ceil(((tmp.getTime()-ys.getTime())/86400000+1)/7)).padStart(2,"0");}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = (url.searchParams.get("symbol") ?? "NABIL").toUpperCase();
  const tf = url.searchParams.get("tf") ?? "Daily";
  try {
    const rows = await getDailyBars(symbol, 0, 0, 500);
    const agg = aggregate(rows, tf);
    const n = agg.length;
    if (n < 60) return Response.json({ s: "pending", symbol, timeframe: tf, bars: n });
    const bars = agg.map((r:any,i:number)=>({t:i,o:r.open,h:r.high,l:r.low,c:r.close,v:0}));
    const e20 = ema(bars as any, 20); const e50 = ema(bars as any, 50);
    const atrVals = atr(bars as any, 14);
    // align: ema arrays shorter by period-1
    const offset20 = 20-1; const offset50 = 50-1;
    const trades: {entry:number;exit:number;pnl:number}[] = [];
    let inPos = false; let entryPrice = 0; let entryIdx = 0;
    for (let i = 50; i < n-1; i++) {
      const e20v = e20[i-offset20]?.value; const e50v = e50[i-offset50]?.value;
      const e20p = e20[i-1-offset20]?.value; const e50p = e50[i-1-offset50]?.value;
      const atrv = atrVals[i-1]?.value ?? 0;
      if (!inPos && e20p <= e50p && e20v > e50v) {
        inPos = true; entryPrice = agg[i+1].open; entryIdx = i+1;
      } else if (inPos) {
        const stop = entryPrice - atrv*1.5;
        if (agg[i].low <= stop || e20v < e50v) {
          const exitPrice = agg[i].close;
          trades.push({ entry: +entryPrice.toFixed(2), exit: +exitPrice.toFixed(2), pnl: +(exitPrice-entryPrice).toFixed(2) });
          inPos = false;
        }
      }
    }
    if (inPos) {
      const exitPrice = agg[n-1].close;
      trades.push({ entry: +entryPrice.toFixed(2), exit: +exitPrice.toFixed(2), pnl: +(exitPrice-entryPrice).toFixed(2) });
    }
    const wins = trades.filter(t=>t.pnl>0).length;
    const losses = trades.filter(t=>t.pnl<=0).length;
    const winRate = trades.length? (wins/trades.length*100) : 0;
    const grossProfit = trades.filter(t=>t.pnl>0).reduce((a,t)=>a+t.pnl,0);
    const grossLoss = Math.abs(trades.filter(t=>t.pnl<=0).reduce((a,t)=>a+t.pnl,0));
    const profitFactor = grossLoss>0 ? grossProfit/grossLoss : (grossProfit>0?Infinity:0);
    const netPnl = trades.reduce((a,t)=>a+t.pnl,0);
    // max drawdown on equity curve
    let peak=0, eq=0, maxDD=0;
    for (const t of trades) { eq += t.pnl; if (eq>peak) peak=eq; const dd = peak-eq; if (dd>maxDD) maxDD=dd; }
    return Response.json({
      s:"ok", symbol, timeframe: tf, bars: n,
      strategy: "EMA20/EMA50 crossover with ATR stop",
      totalTrades: trades.length, wins, losses,
      winRate: +winRate.toFixed(2),
      profitFactor: isFinite(profitFactor)? +profitFactor.toFixed(2) : null,
      netPnl: +netPnl.toFixed(2),
      maxDrawdown: +maxDD.toFixed(2),
      trades: trades.slice(-20),
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}
