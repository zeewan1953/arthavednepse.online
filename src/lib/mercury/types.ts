export type MercuryEventType =
  | "RESISTANCE_BREAKOUT"
  | "SUPPORT_BREAKDOWN"
  | "HIGH_VOLUME_SPIKE"
  | "UNUSUAL_VOLUME_EXPANSION"
  | "PRICE_MOMENTUM"
  | "BREAKOUT_RETEST"
  | "FAILED_BREAKOUT"
  | "LIQUIDITY_SWEEP"
  | "CONSOLIDATION_BREAKOUT";

export type MercuryEventStatus = "DETECTED" | "UNAVAILABLE" | "NO_DATA";

export type MercuryEvent = {
  symbol: string;
  type: MercuryEventType;
  price: number;
  volume: number;
  timeframe: string;
  status: MercuryEventStatus;
  detail?: string;
};

export type MercuryScanResult = {
  symbol: string;
  events: MercuryEvent[];
  scannedAt: number;
};
