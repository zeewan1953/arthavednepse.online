import { TickMarkType, type Time, type TickMarkFormatter } from "lightweight-charts";

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kathmandu", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const date = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kathmandu", day: "2-digit", month: "short", year: "numeric",
});
export const nepseTickMark: TickMarkFormatter = (time, type) => {
  if (typeof time !== "number") return null;
  if (type === TickMarkType.Time || type === TickMarkType.TimeWithSeconds) return clock.format(time * 1000);
  return null;
};
export function nepseTimeLabel(time: Time, intraday: boolean): string {
  if (typeof time !== "number") return String(time);
  const d = date.format(time * 1000);
  return intraday ? d + " " + clock.format(time * 1000) + " NPT" : d;
}
