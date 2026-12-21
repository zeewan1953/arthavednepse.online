import type { PlanetKey } from "./planets";

export type UniverseStats = Partial<Record<PlanetKey, string>>;

export type Summary = {
  nepseIndex?: number;
  changePct?: number;
  upCount?: number;
  downCount?: number;
  recommendation?: string;
  rsi?: number | null;
  macd?: { histogram?: number } | null;
  pivot?: { s1?: number; p?: number; r1?: number } | null;
  fearGreed?: number | null;
  fearGreedLabel?: string;
  totalTransactions?: number;
  totalVolume?: number;
};

export type Mover = { symbol?: string; percentage?: number; percentChange?: number; turnover?: number };
export type Movers = { gainers?: Mover[]; losers?: Mover[]; turnover?: Mover[] };

const num = (n: unknown, dp = 2) =>
  typeof n === "number" && Number.isFinite(n)
    ? n.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp })
    : null;

const compact = (n: unknown) => {
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return null;
  if (n >= 1e7) return `${(n / 1e7).toFixed(2)} Cr`;
  if (n >= 1e5) return `${(n / 1e5).toFixed(1)} L`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)} K`;
  return String(Math.round(n));
};

export function buildStats(summary: Summary | null, movers: Movers | null, lots = 0): UniverseStats {
  const s: UniverseStats = {};
  if (summary) {
    const idx = num(summary.nepseIndex);
    const pct = typeof summary.changePct === "number" ? summary.changePct : null;
    if (idx) s.earth = `${idx}${pct !== null ? ` ${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%` : ""}`;

    const topGainer = movers?.gainers?.[0];
    if (topGainer?.symbol) {
      const g = topGainer.percentage ?? topGainer.percentChange ?? 0;
      s.mercury = `${topGainer.symbol} ${g >= 0 ? "+" : ""}${g.toFixed(2)}%`;
    } else if (summary.recommendation) {
      s.mercury = "Scan ready";
    }

    if (summary.pivot && (summary.pivot.s1 || summary.pivot.r1)) {
      const a = num(summary.pivot.s1, 0);
      const b = num(summary.pivot.r1, 0);
      s.venus = a && b ? `S1 ${a} · R1 ${b}` : idx ? `Level ${idx}` : "Levels ready";
    } else if (idx) {
      s.venus = `NEPSE ${idx}`;
    }

    if (summary.recommendation) s.mars = summary.recommendation;
    else if (typeof summary.changePct === "number") s.mars = summary.changePct >= 0 ? "Bullish bias" : "Bearish bias";

    const rsi = num(summary.rsi, 0);
    if (rsi) {
      const macdUp = summary.macd?.histogram != null ? summary.macd.histogram >= 0 : null;
      s.jupiter = `RSI ${rsi}${macdUp !== null ? ` · MACD ${macdUp ? "Bull" : "Bear"}` : ""}`;
    }

    const topTurnover = movers?.turnover?.[0];
    if (topTurnover?.symbol) s.saturn = `Top: ${topTurnover.symbol}`;
    else if (typeof summary.totalTransactions === "number" && summary.totalTransactions > 0)
      s.saturn = `${compact(summary.totalTransactions)} txn`;

    if (typeof summary.fearGreed === "number") {
      s.uranus = `F&G ${Math.round(summary.fearGreed)}${summary.fearGreedLabel ? ` ${summary.fearGreedLabel}` : ""}`;
    } else if (typeof summary.upCount === "number") {
      s.uranus = `${summary.upCount}↑ ${summary.downCount ?? 0}↓`;
    }

    const vol = compact(summary.totalVolume);
    if (vol) s.neptune = `Vol ${vol}`;
    else if (typeof summary.totalTransactions === "number")
      s.neptune = `${compact(summary.totalTransactions) ?? "—"} txn`;
  }
  s.pluto = lots > 0 ? `${lots} ${lots === 1 ? "holding" : "holdings"}` : "Add holdings";
  return s;
}
