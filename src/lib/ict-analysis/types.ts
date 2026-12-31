export type IctBar = { t: number; o: number; h: number; l: number; c: number; v: number | null };

export type IctLevel = { name: string; price: number; kind: "bull" | "bear" | "neutral" };

export type IctAnalysis = {
  symbol: string;
  timeframe: string;
  bars: number;
  structure: "Bullish" | "Bearish" | "Ranging";
  bos: string[];
  choch: string[];
  mss: boolean;
  bullishOB: IctLevel[];
  bearishOB: IctLevel[];
  fvg: IctLevel[];
  liquidityPools: IctLevel[];
  bsl: number | null;
  ssl: number | null;
  sweeps: string[];
  equalHighs: number[];
  equalLows: number[];
  dealingRange: { high: number; low: number } | null;
  equilibrium: number | null;
  premium: string;
  discount: string;
  ote: { low: number; high: number } | null;
  prevDayHL: { high: number; low: number } | null;
  prevWeekHL: { high: number; low: number } | null;
  killZones: string[];
  direction: "Bullish" | "Bearish" | "Neutral";
  mainSignal: string;
  levels: IctLevel[];
};