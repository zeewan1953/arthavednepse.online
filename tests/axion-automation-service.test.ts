import { afterEach, expect, it, vi } from "vitest";
import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let temp:string|undefined;
afterEach(()=>{
  vi.restoreAllMocks(); vi.useRealTimers(); vi.resetModules();
  if(temp && path.dirname(temp)===os.tmpdir() && path.basename(temp).startsWith("axion-test-")) fs.rmSync(temp,{recursive:true,force:true});
  temp=undefined;
});
it("runs a completed-session paper cycle in an isolated ledger",async()=>{
  temp=fs.mkdtempSync(path.join(os.tmpdir(),"axion-test-"));
  fs.mkdirSync(path.join(temp,"data"));
  const chart=new Database(path.join(temp,"data","chart.db"));
  chart.exec("CREATE TABLE symbols(symbol TEXT,instrument_type TEXT); CREATE TABLE ohlcv_daily(symbol TEXT,trade_date TEXT,open REAL,high REAL,low REAL,close REAL,volume REAL)");
  const sym=chart.prepare("INSERT INTO symbols VALUES(?,?)");
  const bar=chart.prepare("INSERT INTO ohlcv_daily VALUES(?,?,?,?,?,?,?)");
  const day=(offset:number)=>new Date(Date.UTC(2026,11,17)-offset*86400000).toISOString().slice(0,10);
  chart.transaction(()=>{
    for(let i=259;i>=0;i--) {const c=100+(259-i)*0.1;bar.run("NEPSE",day(i),c,c+1,c-1,c,1000);}
    for(let k=0;k<100;k++){
      const s="S"+k;sym.run(s,"Equity");
      for(let i=259;i>=0;i--){const c=100+(259-i)*0.1;bar.run(s,day(i),c,c+1,c-1,c,10000);}
    }
  })();chart.close();
  const recent=new Database(path.join(temp,"data","darisir.db"));
  recent.exec("CREATE TABLE stock_daily_ohlcv(symbol TEXT,tradeDate TEXT,open REAL,high REAL,low REAL,close REAL,volume REAL); CREATE TABLE index_daily(indexName TEXT,tradeDate TEXT,open REAL,high REAL,low REAL,close REAL,volume REAL)");
  const add=recent.prepare("INSERT INTO stock_daily_ohlcv VALUES(?,?,?,?,?,?,?)");
  const idx=recent.prepare("INSERT INTO index_daily VALUES(?,?,?,?,?,?,?)");
  const session=(date:string,open:number,high:number,low:number,close:number,volume:number)=>{
    recent.transaction(()=>{
      idx.run("NEPSE Index",date,130,132,129,131,1000);
      for(let k=0;k<100;k++)add.run("S"+k,date,open,high,low,close,volume);
    })();
  };
  session("2026-12-18",126,132,125,131.5,30000);
  vi.spyOn(process,"cwd").mockReturnValue(temp);
  vi.useFakeTimers();vi.setSystemTime(new Date("2026-12-18T10:00:00Z"));
  const service=await import("@/lib/axion-automation/service");
  expect((await service.tickPaperAutomation()).state).toBe("completed");
  expect(service.readPaperStatus().ledger?.pending).toBeGreaterThan(0);
  session("2026-12-21",131.5,132.5,130.5,132,15000);
  vi.setSystemTime(new Date("2026-12-21T10:00:00Z"));
  expect((await service.tickPaperAutomation()).state).toBe("completed");
  expect(service.readPaperStatus().ledger?.positions.length).toBe(5);
  expect((await service.tickPaperAutomation()).state).toBe("up_to_date");
  recent.close();
});
