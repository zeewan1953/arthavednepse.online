export type VenusFeatureStatus = "DETECTED" | "UNAVAILABLE" | "NO_DATA";

export type VenusFeature = {
  name: string;
  status: VenusFeatureStatus;
  detail?: string;
  values?: Record<string, number | string>;
};

export type VenusAnalysis = {
  symbol: string;
  timeframe: string;
  features: VenusFeature[];
  analyzedAt: number;
};
