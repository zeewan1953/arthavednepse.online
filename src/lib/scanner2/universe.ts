import type { Bar, UniverseResult } from "./types";

export type UniverseMeta = {
  instrumentType?: string; // "stock" | "mutual_fund" | "debenture" | "promoter"
  suspended?: boolean;
  halted?: boolean;
  exchangeFlagged?: boolean;
  circuitLockedNoCounterVolume?: boolean;
  minTurnover: number;
  minPrice: number;
  enableMutualFunds?: boolean;
  enableDebentures?: boolean;
  enablePromoter?: boolean;
};

function median(arr: number[]): number {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function universeFilter(symbol: string, bars: Bar[], meta: UniverseMeta): UniverseResult {
  const reasons: string[] = [];
  if (bars.length < 200) reasons.push("history<200");
  const last30 = bars.slice(-30);
  const turnovers = last30.map((b) => b.turnover ?? b.c * b.v);
  const medTurnover = median(turnovers);
  if (medTurnover < meta.minTurnover) reasons.push("low_turnover");
  const tradedSessions = last30.filter((b) => b.v > 0).length;
  if (last30.length > 0 && tradedSessions / last30.length < 0.8) reasons.push("low_frequency");
  const last = bars[bars.length - 1];
  if (last && last.c < meta.minPrice) reasons.push("low_price");
  if (meta.circuitLockedNoCounterVolume) reasons.push("circuit_locked");
  if (meta.suspended) reasons.push("suspended");
  if (meta.halted) reasons.push("halted");
  if (meta.exchangeFlagged) reasons.push("exchange_flagged");
  const it = (meta.instrumentType || "stock").toLowerCase();
  if (it === "mutual_fund" && !meta.enableMutualFunds) reasons.push("mutual_fund");
  if (it === "debenture" && !meta.enableDebentures) reasons.push("debenture");
  if (it === "promoter" && !meta.enablePromoter) reasons.push("promoter_share");
  return { symbol, pass: reasons.length === 0, reasons };
}