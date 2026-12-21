"use client";
import { useCallback, useEffect, useState } from "react";
import type { EngineOverview } from "@/lib/engines/types";

let pending:Promise<EngineOverview>|undefined;
function request():Promise<EngineOverview> {
  if(!pending) {
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),120000);
    pending=fetch("/api/engines/overview",{signal:controller.signal,cache:"no-store"})
      .then(async r=>{if(!r.ok)throw new Error("unavailable");return await r.json() as EngineOverview;})
      .finally(()=>{clearTimeout(timer);pending=undefined;});
  }
  return pending;
}
export function useEngineOverview() {
  const [data,setData]=useState<EngineOverview|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState(false);
  const load=useCallback(async()=>{
    setLoading(true);
    try {const value=await request();setData(value);setError(false);}
    catch {setError(true);}
    finally {setLoading(false);}
  },[]);
  useEffect(()=>{
    void load();
    const timer=setInterval(()=>{if(document.visibilityState==="visible")void load();},300000);
    return ()=>clearInterval(timer);
  },[load]);
  return {data,loading,error,load};
}

