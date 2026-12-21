from pathlib import Path
p=Path("src/lib/scanner2/portfolio.ts")
s=p.read_text(encoding="utf-8-sig")
s=s.replace("export type Candidate={symbol:string;sector:string;decision:EntryDecision};","export type Candidate={symbol:string;sector:string;decision:EntryDecision;observedAt?:string};")
s=s.replace("age:number;mark:number};","age:number;mark:number;signalDate?:string;observedAt?:string;reasons?:string[]};")
s=s.replace("export type Trade={symbol:string;setup:string;opened:string;closed:string;net:number;reason:string};","export type Trade={symbol:string;setup:string;opened:string;closed:string;net:number;reason:string;quantity?:number;entry?:number;exit?:number;fees?:number;signalDate?:string;observedAt?:string;reasons?:string[]};")
s=s.replace("cash?:number;pending?:number;","cash?:number;pending?:number;allTrades?:Trade[];")
s=s.replace('closed.push({symbol:p.symbol,setup:p.setup,opened:p.opened,closed:date,net,reason});',
'''closed.push({symbol:p.symbol,setup:p.setup,opened:p.opened,closed:date,net,reason,quantity:p.quantity,
      entry:p.entry,exit:price,fees:p.entry*p.quantity*r.feePerSide+proceeds*r.feePerSide,
      signalDate:p.signalDate,observedAt:p.observedAt,reasons:p.reasons});''')
s=s.replace('opened:date,age:0,mark:b.o});','opened:date,age:0,mark:b.o,signalDate:d.date,observedAt:c.observedAt,reasons:d.reasons});')
s=s.replace('recentTrades:closed.slice(-20).reverse(),cash,','recentTrades:closed.slice(-20).reverse(),allTrades:closed.slice().reverse(),cash,')
p.write_text(s,encoding="utf-8")

