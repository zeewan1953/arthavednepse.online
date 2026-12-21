from pathlib import Path
p=Path("src/lib/engines/service.ts");s=p.read_text(encoding="utf-8-sig")
s=s.replace('import { getIndexDaily } from "../db";','''import { createClient } from "@libsql/client";
import { pathToFileURL } from "node:url";
import path from "node:path";
import fs from "node:fs";''')
s=s.replace('async function load():Promise<EngineOverview> {','''async function recentIndexBars():Promise<Bar[]> {
  const local=path.join(process.cwd(),"data","darisir.db");
  if(!process.env.TURSO_DATABASE_URL&&!fs.existsSync(local))return [];
  const c=createClient(process.env.TURSO_DATABASE_URL?{url:process.env.TURSO_DATABASE_URL,authToken:process.env.TURSO_AUTH_TOKEN}:{url:pathToFileURL(local).href});
  try {
    const r=await c.execute({sql:"SELECT tradeDate,open,high,low,close,volume FROM index_daily WHERE indexName=? ORDER BY tradeDate DESC LIMIT 320",args:["NEPSE Index"]});
    return r.rows.map(x=>({date:String(x.tradeDate),o:Number(x.open),h:Number(x.high),l:Number(x.low),c:Number(x.close),v:Number(x.volume??0)})).reverse();
  } finally {c.close();}
}
async function load():Promise<EngineOverview> {''')
s=s.replace('getIndexDaily("NEPSE Index",320).catch(()=>[])','recentIndexBars().catch(()=>[])')
s=s.replace('for(const r of recentIndex)if(r.tradeDate<=cutoff&&trading(r.tradeDate))idxMap.set(r.tradeDate,\n    {date:r.tradeDate,o:r.open,h:r.high,l:r.low,c:r.close,v:r.volume??0});','for(const r of recentIndex)if(r.date<=cutoff&&trading(r.date))idxMap.set(r.date,r);')
p.write_text(s,encoding="utf-8")
p=Path("src/lib/scanner2/portfolio.ts");s=p.read_text(encoding="utf-8-sig")
s=s.replace('if(!b||b.v<=0||d.stage!==','if(c.observedAt&&Date.parse(c.observedAt)>Date.parse(date+"T10:00:00+05:45"))continue;\n      if(!b||b.v<=0||d.stage!==')
p.write_text(s,encoding="utf-8")
p=Path("src/instrumentation.ts");s=p.read_text(encoding="utf-8-sig")
s=s.replace('    startScannerPaper();','''    startScannerPaper();
    const { startEnginePaper } = await import("./lib/engines/paper");
    startEnginePaper();''')
p.write_text(s,encoding="utf-8")

