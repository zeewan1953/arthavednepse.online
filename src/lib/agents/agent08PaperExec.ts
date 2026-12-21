import { makeEnvelope, type DataStatus } from "./envelope";
import { idempSeen, idempMark } from "./persistence";
import { makeKey } from "./idempotency";

export interface PaperExecResult {
  order_id:string|null;
  action:"OPEN"|"MODIFY"|"CLOSE"|"SKIP";
  fill_price:number|null;
  slippage:number|null;
  fees:number|null;
  order_book_synced:boolean;
}
const inFlight=new Set<string>();
const skipped=():PaperExecResult=>({order_id:null,action:"SKIP",fill_price:null,slippage:null,fees:null,order_book_synced:false});
export async function runPaperExec(runId:string,symbol:string,action:"OPEN"|"MODIFY"|"CLOSE",executor?:(symbol:string,action:string)=>Promise<{ok:boolean;orderId?:string;fillPrice?:number;slippage?:number;fees?:number}>):Promise<PaperExecResult> {
  const key=makeKey([runId,symbol,action]);
  if(!executor || inFlight.has(key)) return skipped();
  inFlight.add(key);
  try {
    if(await idempSeen(key)) return skipped();
    const r=await executor(symbol,action);
    if(!r.ok || !r.orderId) return skipped();
    await idempMark(key);
    return {order_id:r.orderId,action,fill_price:r.fillPrice??null,slippage:r.slippage??null,fees:r.fees??null,order_book_synced:true};
  } finally {inFlight.delete(key);}
}
export function envelope(runId:string,key:string,r:PaperExecResult,dataStatus:DataStatus) {
  return makeEnvelope("agent08",runId,key,dataStatus,r,1,r.action==="SKIP"?"DEGRADED":"OK");
}
