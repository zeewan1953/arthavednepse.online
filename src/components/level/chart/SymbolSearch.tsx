"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./icons";
import { inputCls } from "./ui";

export type SymRow = {
  symbol: string;
  description?: string;
  name?: string;
  full_name?: string;
  exchange?: string;
  type?: string;
  kind?: string;
  sector?: string | null;
};

const CATEGORIES: Array<{ id: string; label: string }> = [
  { id: "all", label: "All" },
  { id: "index", label: "Indices" },
  { id: "stock", label: "Stocks" },
  { id: "mutual_fund", label: "Mutual Funds" },
  { id: "debenture", label: "Debentures" },
];

function kindOf(r: SymRow): string {
  return r.kind || r.type || "stock";
}

export default function SymbolSearch({
  onPick,
  recents,
  favorites,
  onToggleFavorite,
  onClearHistory,
  initialQuery = "",
}: {
  onPick: (symbol: string, row?: SymRow) => void;
  recents: string[];
  favorites: string[];
  onToggleFavorite: (symbol: string) => void;
  onClearHistory: () => void;
  initialQuery?: string;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [exchange, setExchange] = useState("NEPSE");
  const [category, setCategory] = useState("all");
  const [rows, setRows] = useState<SymRow[]>([]);
  const [meta, setMeta] = useState<Record<string, SymRow>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setTimeout(() => inputRef.current?.focus(), 40);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    let alive = true;
    const q = query.trim();
    setLoading(true);
    setError(null);
    const timer = setTimeout(() => {
      fetch(`/api/chart/udf/search?query=${encodeURIComponent(q)}&limit=60`)
        .then(async (r) => {
          if (!r.ok) throw new Error(r.status === 429 ? "Too many searches. Wait a moment." : "Search failed.");
          return r.json();
        })
        .then((data: SymRow[]) => {
          if (!alive) return;
          const list = Array.isArray(data) ? data : [];
          setRows(list);
          setMeta((m) => {
            const next = { ...m };
            for (const r of list) if (r.description) next[r.symbol] = r;
            return next;
          });
          setActiveIdx(0);
        })
        .catch((e) => { if (alive) { setError((e as Error).message); setRows([]); } })
        .finally(() => { if (alive) setLoading(false); });
    }, q ? 180 : 0);
    return () => { alive = false; clearTimeout(timer); };
  }, [query]);

  // Resolve descriptions for history chips (recents + favorites).
  useEffect(() => {
    const missing = [...recents, ...favorites].filter((s) => s && !meta[s]);
    const uniq = [...new Set(missing)].slice(0, 12);
    if (!uniq.length) return;
    let alive = true;
    Promise.all(uniq.map(async (s) => {
      try {
        const r = await fetch(`/api/chart/udf/symbols?symbol=${encodeURIComponent(s === "NEPSE" ? "NEPSE INDEX" : s)}`);
        if (!r.ok) return null;
        const j = await r.json();
        return { symbol: s, description: j.description, type: j.type, exchange: j.exchange } as SymRow;
      } catch { return null; }
    })).then((list) => {
      if (!alive) return;
      setMeta((m) => {
        const next = { ...m };
        for (const r of list) if (r) next[r.symbol] = r;
        return next;
      });
    });
    return () => { alive = false; };
  }, [recents, favorites, meta]);

  const filtered = useMemo(() => {
    const q = query.trim().toUpperCase();
    let list = rows.filter((r) => {
      if ((r.exchange ?? "NEPSE").toUpperCase() !== exchange) return false;
      const k = kindOf(r);
      if (category === "all") return true;
      if (category === "index") return k === "index" || k === "sector_index";
      return k === category;
    });
    if (q && exchange !== "NEPSE") list = [];
    return list;
  }, [rows, exchange, category, query]);

  const showQuick = !query.trim();

  const choose = (sym: string, row?: SymRow) => onPick(sym, row);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const row = filtered[activeIdx];
      if (row) choose(row.symbol, row);
    } else if (e.key === "Escape") {
      e.stopPropagation();
    }
  };

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${activeIdx}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIdx]);

  const Chip = ({ sym }: { sym: string }) => {
    const m = meta[sym];
    const isFav = favorites.includes(sym);
    return (
      <div className="group flex items-center gap-1 rounded-md border border-border bg-white px-1.5 py-1 text-[11px] transition-colors hover:border-[#2962ff]">
        <button type="button" onClick={() => choose(sym, m)} className="flex min-w-0 items-center gap-1 text-left">
          <span className="font-bold text-foreground">{sym}</span>
          {m?.description && <span className="max-w-[92px] truncate text-[10px] text-muted">{m.description}</span>}
        </button>
        <button
          type="button"
          aria-label={isFav ? `Remove ${sym} from favorites` : `Add ${sym} to favorites`}
          onClick={(e) => { e.stopPropagation(); onToggleFavorite(sym); }}
          className={`rounded p-0.5 ${isFav ? "text-amber-500" : "text-muted hover:text-amber-500"}`}
        >
          <Icon name="star" size={11} />
        </button>
      </div>
    );
  };

  return (
    <div className="flex max-h-[inherit] flex-col">
      {/* Search bar */}
      <div className="border-b border-border p-2.5">
        <div className="flex items-center gap-1.5 rounded-lg border border-border bg-white px-2 focus-within:border-[#2962ff]">
          <Icon name="search" size={14} className="shrink-0 text-muted" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search NEPSE symbol, index or company…"
            className="min-w-0 flex-1 bg-transparent py-2 text-xs outline-none"
            role="combobox"
            aria-expanded="true"
            aria-controls="ax-symbol-results"
            aria-activedescendant={filtered[activeIdx] ? `ax-sym-${filtered[activeIdx].symbol}` : undefined}
          />
          {query && (
            <button type="button" aria-label="Clear search" onClick={() => setQuery("")} className="rounded p-0.5 text-muted hover:text-foreground">
              <Icon name="close" size={13} />
            </button>
          )}
          {loading && <span className="text-[9px] text-muted">…</span>}
        </div>
        {/* Exchange + categories */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <select
            aria-label="Exchange"
            value={exchange}
            onChange={(e) => setExchange(e.target.value)}
            className="rounded border border-border bg-white px-1.5 py-1 text-[10px] font-bold text-foreground outline-none focus:border-[#2962ff]"
          >
            <option value="NEPSE">NEPSE</option>
            <option value="NEPSE-OTC" disabled>NEPSE OTC (unavailable)</option>
          </select>
          <div className="flex flex-wrap gap-1">
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategory(c.id)}
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold transition-colors ${category === c.id ? "bg-[#2962ff] text-white" : "bg-black/[0.04] text-muted hover:text-foreground"}`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div ref={listRef} id="ax-symbol-results" role="listbox" className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {error && <p className="px-2 py-2 text-[11px] text-[#e60000]">{error}</p>}

        {showQuick && (
          <div className="space-y-2.5 pb-2">
            {recents.length > 0 && (
              <div>
                <div className="flex items-center justify-between px-1.5 py-1">
                  <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-muted"><Icon name="history" size={11} /> Recent</span>
                  <button type="button" onClick={onClearHistory} className="text-[10px] text-muted hover:text-[#e60000]">Clear history</button>
                </div>
                <div className="flex flex-wrap gap-1">
                  {recents.slice(0, 8).map((s) => <Chip key={s} sym={s} />)}
                </div>
              </div>
            )}
            {favorites.length > 0 && (
              <div>
                <div className="px-1.5 py-1 text-[10px] font-bold uppercase tracking-wide text-muted">Favorites</div>
                <div className="flex flex-wrap gap-1">
                  {favorites.slice(0, 12).map((s) => <Chip key={s} sym={s} />)}
                </div>
              </div>
            )}
            {recents.length === 0 && favorites.length === 0 && (
              <p className="px-1.5 text-[11px] text-muted">Type to search NEPSE stocks, indices, mutual funds and debentures. Empty search lists all.</p>
            )}
          </div>
        )}

        {!loading && filtered.length === 0 && (
          <div className="px-2 py-4 text-center text-[11px] text-muted">
            No NEPSE symbol matches “{query.trim()}”{category !== "all" ? " in this category" : ""}.
          </div>
        )}

        {filtered.map((r, i) => {
          const isFav = favorites.includes(r.symbol);
          return (
            <div
              key={`${r.symbol}-${i}`}
              id={`ax-sym-${r.symbol}`}
              data-idx={i}
              role="option"
              aria-selected={i === activeIdx}
              onPointerEnter={() => setActiveIdx(i)}
              className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 transition-colors ${i === activeIdx ? "bg-[#e8f0ff]" : "hover:bg-black/[0.03]"}`}
              onClick={() => choose(r.symbol, r)}
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-black/[0.05] text-[10px] font-black text-foreground">
                {(r.symbol || "?").slice(0, 2)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-foreground">{r.symbol}</span>
                  <span className="rounded bg-black/[0.05] px-1 text-[9px] uppercase text-muted">{kindOf(r).replace("_", " ")}</span>
                  {r.sector && <span className="hidden truncate text-[9px] text-muted sm:inline">{r.sector}</span>}
                </span>
                <span className="block truncate text-[10px] text-muted">{r.description ?? r.name ?? r.full_name ?? "—"} · {r.exchange ?? "NEPSE"}</span>
              </span>
              <button
                type="button"
                aria-label={isFav ? `Remove ${r.symbol} from favorites` : `Add ${r.symbol} to favorites`}
                onClick={(e) => { e.stopPropagation(); onToggleFavorite(r.symbol); }}
                className={`shrink-0 rounded p-1 ${isFav ? "text-amber-500" : "text-muted hover:text-amber-500"}`}
              >
                <Icon name="star" size={13} />
              </button>
            </div>
          );
        })}
      </div>
      <div className="border-t border-border px-2.5 py-1.5 text-[9px] text-muted">
        ↑↓ navigate · Enter select · Esc close · NEPSE symbols only
      </div>
    </div>
  );
}
