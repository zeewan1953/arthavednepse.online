export function computeMaxDrawdown(equityCurve: number[]): { maxDrawdownCurrency: number; maxDrawdownPct: number; flagged: boolean } {
  if (!equityCurve || equityCurve.length === 0) return { maxDrawdownCurrency: 0, maxDrawdownPct: 0, flagged: false };
  let peak = equityCurve[0];
  let maxDDCurrency = 0;
  let maxDDPct = 0;
  let flagged = false;
  for (const eq of equityCurve) {
    if (eq > peak) peak = eq;
    const dd = peak - eq;
    if (dd > maxDDCurrency) maxDDCurrency = dd;
    const pct = peak > 0 ? (dd / peak) * 100 : 0;
    if (pct > maxDDPct) maxDDPct = pct;
    if (eq < 0) flagged = true;
  }
  if (maxDDPct > 100) { maxDDPct = 100; flagged = true; }
  return { maxDrawdownCurrency: Number(maxDDCurrency.toFixed(2)), maxDrawdownPct: Number(maxDDPct.toFixed(2)), flagged };
}

