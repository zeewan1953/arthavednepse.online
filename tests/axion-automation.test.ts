import { describe, expect, it } from "vitest";
import { CONFIGS, features, indexGate, signalAt, entryLevels, exitAt } from "@/lib/axion-automation/engine";
import { advanceLedger, newLedger } from "@/lib/axion-automation/ledger";
import type { Bar } from "@/lib/scanner2/types";

const bar=(date:string,o=100,h=102,l=98,c=101,v=1000):Bar=>({date,o,h,l,c,v});
describe("paper automation",()=>{
  it("does not use future candles for features or index gates",()=>{
    const bars=Array.from({length:240},(_,i)=>bar(String(i).padStart(4,"0"),100+i,103+i,99+i,102+i,1000));
    expect(features(bars).slice(0,220)).toEqual(features(bars.slice(0,220)));
    expect([...indexGate(bars)].slice(0,220)).toEqual([...indexGate(bars.slice(0,220))]);
    const f=features(bars);
    expect(signalAt(bars,f,230,false,CONFIGS[4])).toBeNull();
  });
  it("rejects excessive entry gaps and resolves ambiguous bars at the stop",()=>{
    const sig={date:"2026-01-01",price:100,atr:2,score:1,reasons:[]};
    expect(entryLevels(110,sig,CONFIGS[4])).toBeNull();
    expect(exitAt(bar("2026-01-02",100,110,90,102),95,105,1,10)?.reason).toBe("STOP");
  });
  it("queues at close, fills on the next bar and is idempotent",()=>{
    const sig={date:"2026-01-01",price:100,atr:2,score:1,reasons:[]};
    const first=advanceLedger(newLedger(),"2026-01-01",{ABC:bar("2026-01-01")},[{symbol:"ABC",signal:sig}],CONFIGS[4]);
    expect(first.positions).toHaveLength(0);
    expect(first.pending).toHaveLength(1);
    const next=advanceLedger(first,"2026-01-02",{ABC:bar("2026-01-02",100,101,99,100)},[],CONFIGS[4]);
    expect(next.positions).toHaveLength(1);
    expect(next.cash).toBeLessThan(first.cash);
    expect(advanceLedger(next,"2026-01-02",{},[],CONFIGS[4])).toBe(next);
  });
  it("books simulated exits and fees without opening shorts",()=>{
    const sig={date:"2026-01-01",price:100,atr:2,score:1,reasons:[]};
    const first=advanceLedger(newLedger(),sig.date,{},[{symbol:"ABC",signal:sig}],CONFIGS[4]);
    const next=advanceLedger(first,"2026-01-02",{ABC:bar("2026-01-02",100,110,90,100)},[],CONFIGS[4]);
    expect(next.positions).toHaveLength(0);
    expect(next.trades[0].reason).toBe("STOP");
    expect(next.trades[0].net).toBeLessThan(0);
    expect(next.cash).toBeLessThan(1_000_000);
  });
});
