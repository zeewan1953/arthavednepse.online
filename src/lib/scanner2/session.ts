export function completedSessionDate(now=new Date()):string {
  const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kathmandu",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(now);
  const v=(k:string)=>parts.find(p=>p.type===k)?.value??"";
  const date=v("year")+"-"+v("month")+"-"+v("day");
  return Number(v("hour"))*60+Number(v("minute"))>=930?date:new Date(Date.parse(date+"T00:00:00Z")-86400000).toISOString().slice(0,10);
}
