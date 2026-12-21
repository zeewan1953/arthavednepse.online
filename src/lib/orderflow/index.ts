import type { OhlcvCandle } from "@/lib/db";

export type OrderFlowResult = {
  symbol: string;
  timeframe: string;
  volumeProfile: { price: number; volume: number }[] | null;
  vpvr: { price: number; volume: number }[] | null;
  poc: number | null;
  vah: number | null;
  val: number | null;
  hvn: number[];
  lvn: number[];
  cumulativeDelta: number | null;
  volumeImbalance: string;
  status: "PROXY" | "UNAVAILABLE";
  note: string;
};

function buildVolumeProfile(candles: OhlcvCandle[], bins = 20): { price: number; volume: number }[] {
  if (!candles.length) return [];
  const lo = Math.min(...candles.map((c) => c.low));
  const hi = Math.max(...candles.map((c) => c.high));
  const step = (hi - lo) / bins || 1;
  const profile = Array.from({ length: bins }, (_, i) => ({ price: lo + i * step + step / 2, volume: 0 }));
  for (const c of candles) {
    const mid = (c.high + c.low) / 2;
    const idx = Math.min(bins - 1, Math.max(0, Math.floor((mid - lo) / step)));
    profile[idx].volume += c.volume;
  }
  return profile;
}

export function computeOrderFlow(symbol: string, candles: OhlcvCandle[], timeframe = "1D"): OrderFlowResult {
  if (!candles || candles.length < 5) {
    return {
      symbol, timeframe,
      volumeProfile: null, vpvr: null, poc: null, vah: null, val: null,
      hvn: [], lvn: [], cumulativeDelta: null,
      volumeImbalance: "UNAVAILABLE",
      status: "UNAVAILABLE",
      note: "insufficient candle data",
    };
  }
  const profile = buildVolumeProfile(candles);
  const totalVol = profile.reduce((a, b) => a + b.volume, 0);
  const pocBin = profile.reduce((a, b) => (b.volume > a.volume ? b : a), profile[0]);
  const poc = pocBin.price;
  // Value area: bins around POC until 70% of volume
  const sorted = [...profile].sort((a, b) => b.volume - a.volume);
  let cum = 0;
  const vaBins = new Set<number>();
  for (const b of sorted) {
    if (cum / totalVol >= 0.7) break;
    cum += b.volume;
    vaBins.add(profile.indexOf(b));
  }
  const vaPrices = profile.filter((_, i) => vaBins.has(i)).map((b) => b.price);
  const vah = vaPrices.length ? Math.max(...vaPrices) : null;
  const val = vaPrices.length ? Math.min(...vaPrices) : null;
  const avgVol = totalVol / profile.length;
  const hvn = profile.filter((b) => b.volume > avgVol * 1.5).map((b) => b.price);
  const lvn = profile.filter((b) => b.volume < avgVol * 0.5).map((b) => b.price);
  // cumulative delta proxy: sum of (close-open)*volume sign
  const cd = candles.reduce((a, c) => a + (c.close >= c.open ? c.volume : -c.volume), 0);
  // volume imbalance: compare last candle volume to avg
  const lastVol = candles[candles.length - 1].volume;
  const avgCandleVol = candles.reduce((a, c) => a + c.volume, 0) / candles.length;
  const imbalance = lastVol > avgCandleVol * 1.5 ? "BUY_PRESSURE" : lastVol < avgCandleVol * 0.5 ? "SELL_PRESSURE" : "BALANCED";

  return {
    symbol, timeframe,
    volumeProfile: profile,
    vpvr: profile,
    poc, vah, val, hvn, lvn,
    cumulativeDelta: cd,
    volumeImbalance: imbalance,
    status: "PROXY",
    note: "approximated from daily OHLCV; tick-level order flow unavailable",
  };
}
