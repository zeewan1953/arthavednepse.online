import { syncLiveOnce } from "./live-sync";

export function startLivePolling() {
  const shared=globalThis as typeof globalThis & {__nepseLiveTimer?:ReturnType<typeof setInterval>};
  if(shared.__nepseLiveTimer||process.env.VERCEL)return;
  const tick=()=>{void syncLiveOnce("timer").catch(()=>{});};
  setTimeout(tick,2000).unref();
  shared.__nepseLiveTimer=setInterval(tick,20000);
  shared.__nepseLiveTimer.unref();
}
