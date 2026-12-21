// ─── Sector fundamentals from our own database ──────────────────────────────
// The R5 fundamental group compares a stock with its own sector, computed from
// company_fundamentals rows already in the app DB. No external sector feed.
// A stock without its own EPS/PE is "unavailable", never "negative".

import { getFundamental, listFundamentals } from "@/lib/fundamental-source";
import { median } from "./indicators";

export type FundamentalRow = { symbol: string; sector: string | null; eps: number | null; pe: number | null; pbv: number | null; roe: number | null };

export type SectorStats = { sector: string; count: number; pe: number | null; pbv: number | null; roe: number | null };

export type FundamentalView = {
  available: boolean;
  positive: boolean;
  detail: string;
  detail_ne: string;
  own: { eps: number | null; pe: number | null; pbv: number | null; roe: number | null };
  sector: SectorStats | null;
  metrics: string[];
};

/** Banks-like sectors are judged on PE, PBV and ROE; others on PE and ROE. */
export function metricsForSector(sector: string | null): Array<"pe" | "pbv" | "roe"> {
  const s = (sector ?? "").toLowerCase();
  if (/bank|finance|insurance|micro/.test(s)) return ["pe", "pbv", "roe"];
  return ["pe", "roe"];
}

let cache: { at: number; rows: FundamentalRow[]; bySector: Map<string, SectorStats> } | null = null;

/** All fundamentals with a usable PE, plus per-sector medians. Cached 10 min. */
export async function sectorFundamentals(): Promise<{ bySymbol: Map<string, FundamentalRow>; bySector: Map<string, SectorStats> }> {
  if (cache && Date.now() - cache.at < 10 * 60 * 1000) {
    return { bySymbol: new Map(cache.rows.map((r) => [r.symbol, r])), bySector: cache.bySector };
  }
  const bySymbol = new Map<string, FundamentalRow>();
  try {
    const { rows } = await listFundamentals("symbol", "asc", 1);
    // listFundamentals pages 100 at a time; walk the pages we need (max 8).
    const all = [...rows];
    for (let p = 2; p <= 8 && all.length < 800; p++) {
      const next = await listFundamentals("symbol", "asc", p);
      if (!next.rows.length) break;
      all.push(...next.rows);
    }
    for (const r of all) {
      const pe = r.pe_ratio !== null && Number.isFinite(Number(r.pe_ratio)) && Number(r.pe_ratio) > 0 ? Number(r.pe_ratio) : null;
      bySymbol.set(r.symbol, {
        symbol: r.symbol,
        sector: r.sector ?? null,
        eps: r.eps !== null && Number.isFinite(Number(r.eps)) ? Number(r.eps) : null,
        pe,
        pbv: r.pbv !== null && Number.isFinite(Number(r.pbv)) ? Number(r.pbv) : null,
        roe: r.roe !== null && Number.isFinite(Number(r.roe)) ? Number(r.roe) : null,
      });
    }
  } catch {
    /* DB optional: every stock is then "unavailable" */
  }

  const groups = new Map<string, FundamentalRow[]>();
  for (const r of bySymbol.values()) {
    if (!r.sector) continue;
    if (!groups.has(r.sector)) groups.set(r.sector, []);
    groups.get(r.sector)!.push(r);
  }
  const bySector = new Map<string, SectorStats>();
  for (const [sector, list] of groups) {
    bySector.set(sector, {
      sector,
      count: list.length,
      pe: median(list.map((r) => r.pe).filter((v): v is number => v !== null && v > 0)),
      pbv: median(list.map((r) => r.pbv).filter((v): v is number => v !== null && v > 0)),
      roe: median(list.map((r) => r.roe).filter((v): v is number => v !== null)),
    });
  }
  const rows = [...bySymbol.values()];
  cache = { at: Date.now(), rows, bySector };
  return { bySymbol, bySector };
}

/** One stock's fundamental view against its sector median. */
export async function fundamentalView(symbol: string, sector: string | null): Promise<FundamentalView> {
  const { bySymbol, bySector } = await sectorFundamentals();
  let own = bySymbol.get(symbol) ?? null;
  if (!own) {
    try {
      const f = await getFundamental(symbol);
      if (f) {
        own = {
          symbol,
          sector: f.sector ?? sector,
          eps: f.eps ?? null,
          pe: f.pe_ratio ?? (f.market_price !== null && f.eps ? f.market_price / f.eps : null),
          pbv: f.pbv ?? null,
          roe: f.roe ?? null,
        };
      }
    } catch {
      own = null;
    }
  }
  const sec = (own?.sector ?? sector) ? bySector.get((own?.sector ?? sector)!) ?? null : null;
  const metrics = metricsForSector(own?.sector ?? sector);
  const available = !!(own && own.eps !== null && own.pe !== null && own.pe > 0);
  if (!available || !own) {
    return {
      available: false,
      positive: false,
      detail: "own EPS/PE missing — group unavailable",
      detail_ne: "कम्पनीको आम्दानी वा मूल्य अनुपात उपलब्ध छैन — यो समूह अनुपलब्ध मानियो।",
      own: { eps: own?.eps ?? null, pe: own?.pe ?? null, pbv: own?.pbv ?? null, roe: own?.roe ?? null },
      sector: sec,
      metrics,
    };
  }
  const checks: string[] = [];
  let positive = own.eps! > 0;
  checks.push(`EPS ${own.eps!.toFixed(2)}${own.eps! > 0 ? "" : " (ऋणात्मक)"}`);
  if (sec?.pe && own.pe !== null) {
    const ok = own.pe <= sec.pe * 1.2;
    positive = positive && ok;
    checks.push(`PE ${own.pe.toFixed(1)} vs sector ${sec.pe.toFixed(1)}`);
  } else {
    positive = false;
    checks.push("sector PE missing");
  }
  if (metrics.includes("pbv")) {
    if (sec?.pbv && own.pbv !== null) {
      const ok = own.pbv <= sec.pbv * 1.2;
      positive = positive && ok;
      checks.push(`PBV ${own.pbv.toFixed(2)} vs sector ${sec.pbv.toFixed(2)}`);
    } else {
      positive = false;
      checks.push("PBV missing");
    }
  }
  if (sec?.roe !== null && sec?.roe !== undefined && own.roe !== null) {
    const ok = own.roe >= sec.roe;
    positive = positive && ok;
    checks.push(`ROE ${own.roe.toFixed(1)} vs sector ${sec.roe.toFixed(1)}`);
  } else {
    positive = false;
    checks.push("ROE missing");
  }
  return {
    available: true,
    positive,
    detail: checks.join("; "),
    detail_ne: positive
      ? "आम्दानी र मूल्य अनुपात क्षेत्रको तुलनामा ठीक छ।"
      : "मौलिक गुण क्षेत्रको तुलनामा कमजोर छ वा केही अङ्क उपलब्ध छैन।",
    own: { eps: own.eps, pe: own.pe, pbv: own.pbv, roe: own.roe },
    sector: sec,
    metrics,
  };
}
