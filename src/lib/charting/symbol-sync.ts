import "server-only";
import { getNepse, safeNepseCall } from "@/lib/nepse";
import type { SymbolKind, SymbolRow } from "@/lib/charting/store";

/**
 * Build the instrument list from the NEPSE source itself.
 *
 * Company list gives the real company name, sector and instrument type.
 * Security list fills in instruments that have no company record
 * (debentures, mutual fund units).
 * Index list adds NEPSE and the sector indices.
 *
 * Nothing here is hardcoded: every row comes from the provider response.
 */

type CompanyLike = {
  id?: number;
  symbol?: string;
  companyName?: string;
  securityName?: string;
  sectorName?: string;
  instrumentType?: string;
  status?: string;
};

type SecurityLike = {
  id?: number;
  symbol?: string;
  name?: string;
  securityName?: string;
  activeStatus?: string;
};

type IndexLike = {
  index?: string;
  currentValue?: number;
};

function kindFromInstrument(t?: string): SymbolKind | null {
  const s = (t ?? "").toLowerCase();
  if (!s) return null;
  if (s.includes("debenture") || s.includes("bond")) return "debenture";
  if (s.includes("mutual")) return "mutual_fund";
  if (s.includes("ordinary") || s.includes("equity") || s.includes("share")) return "stock";
  return null;
}

export async function buildSymbolRows(): Promise<{
  rows: SymbolRow[];
  sources: Array<{ name: string; rows: number; error?: string }>;
}> {
  const sources: Array<{ name: string; rows: number; error?: string }> = [];

  const companies = await safeNepseCall(() => getNepse().getCompanyList(), "Company list").catch((e: Error) => e);
  const companyRows: CompanyLike[] = Array.isArray(companies) ? companies : [];
  sources.push({
    name: "company list",
    rows: companyRows.length,
    error: Array.isArray(companies) ? undefined : (companies as Error)?.message,
  });

  const securities = await safeNepseCall(() => getNepse().getSecurityList(), "Security list").catch((e: Error) => e);
  const securityRows: SecurityLike[] = Array.isArray(securities) ? securities : [];
  sources.push({
    name: "security list",
    rows: securityRows.length,
    error: Array.isArray(securities) ? undefined : (securities as Error)?.message,
  });

  const nepseIndex = await safeNepseCall(() => getNepse().getNepseIndex(), "NEPSE index").catch((e: Error) => e);
  const subIndices = await safeNepseCall(() => getNepse().getNepseSubIndices(), "Sub indices").catch((e: Error) => e);
  const indexRows: IndexLike[] = [
    ...(Array.isArray(nepseIndex) ? (nepseIndex as IndexLike[]) : []),
    ...(Array.isArray(subIndices) ? (subIndices as IndexLike[]) : []),
  ];
  sources.push({
    name: "index list",
    rows: indexRows.length,
    error: Array.isArray(subIndices) ? undefined : (subIndices as Error)?.message,
  });

  const map = new Map<string, SymbolRow>();

  for (const c of companyRows) {
    const symbol = (c.symbol ?? "").trim().toUpperCase();
    if (!symbol) continue;
    map.set(symbol, {
      symbol,
      name: (c.companyName || c.securityName || symbol).trim(),
      sector: c.sectorName?.trim() || null,
      kind: kindFromInstrument(c.instrumentType) ?? "stock",
      listed: !/delist|inactive/i.test(c.status ?? ""),
      instrumentType: c.instrumentType?.trim() || null,
      providerId: typeof c.id === "number" ? c.id : null,
    });
  }

  for (const s of securityRows) {
    const symbol = (s.symbol ?? "").trim().toUpperCase();
    if (!symbol || map.has(symbol)) continue;
    const fromPattern = /^[A-Z]+D\d{1,2}$/.test(symbol) ? "debenture" : "stock";
    map.set(symbol, {
      symbol,
      name: (s.securityName || s.name || symbol).trim(),
      sector: null,
      kind: fromPattern,
      listed: !/inactive|delist/i.test(s.activeStatus ?? ""),
      instrumentType: null,
      providerId: typeof s.id === "number" ? s.id : null,
    });
  }

  for (const i of indexRows) {
    const name = (i.index ?? "").trim();
    if (!name) continue;
    const symbol = name.toUpperCase();
    map.set(symbol, {
      symbol,
      name,
      sector: null,
      kind: name.toLowerCase() === "nepse index" ? "index" : "sector_index",
      listed: true,
      instrumentType: "Index",
    });
  }

  return { rows: [...map.values()], sources };
}
