"use client";

import { useMemo, useState } from "react";
import { Icon } from "./icons";
import { MenuRow, inputCls } from "./ui";
import { RESOLUTION_GROUPS, CHART_TYPES, COMPARE_COLORS, type ChartType, type CompareItem } from "./types";
import type { SymRow } from "./SymbolSearch";

/* ───────────────────────── Timeframe menu ───────────────────────── */

export function TimeframeMenu({
  value,
  onChange,
  favorites,
  recents,
  onToggleFavorite,
}: {
  value: string;
  onChange: (id: string) => void;
  favorites: string[];
  recents: string[];
  onToggleFavorite: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [custom, setCustom] = useState("");
  const [customErr, setCustomErr] = useState("");

  const supportedIds = useMemo(() => RESOLUTION_GROUPS.flatMap((g) => g.items.filter((i) => i.supported).map((i) => i.id)), []);
  const q = query.trim().toLowerCase();

  const applyCustom = () => {
    const raw = custom.trim();
    const m = /^(\d+)\s*([smhdw])$/i.exec(raw);
    if (!m) { setCustomErr("Use a number and unit, e.g. 5m, 15m, 1h."); return; }
    const n = Number(m[1]);
    const unit = m[2].toLowerCase();
    if (n < 1) { setCustomErr("Interval must be 1 or more."); return; }
    const map: Record<string, Record<number, string>> = {
      m: { 1: "1", 3: "3", 5: "5", 10: "10", 15: "15", 30: "30", 45: "45", 60: "60" },
      h: { 1: "60" },
      d: { 1: "1D" },
      w: { 1: "1W" },
      mo: { 1: "1M" },
    };
    const id = unit === "d" ? (n === 1 ? "1D" : "") : unit === "w" ? (n === 1 ? "1W" : "") : unit === "h" ? (n === 1 ? "60" : "") : unit === "m" ? (map.m[n] ?? "") : "";
    if (!id || !supportedIds.includes(id)) {
      setCustomErr(`${raw} is not supported by stored NEPSE data. Backend supports 1m, 3m, 5m, 10m, 15m, 30m, 45m, 1H, 1D, 1W, 1M.`);
      return;
    }
    setCustomErr("");
    setCustom("");
    onChange(id);
  };

  return (
    <div>
      <div className="border-b border-border p-2.5">
        <div className="flex items-center gap-1.5 rounded-lg border border-border bg-white px-2 focus-within:border-[#2962ff]">
          <Icon name="search" size={13} className="text-muted" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search interval (e.g. 15m, 1D)"
            aria-label="Search timeframe"
            className="min-w-0 flex-1 bg-transparent py-1.5 text-xs outline-none"
          />
        </div>
      </div>

      {!q && (recents.length > 0 || favorites.length > 0) && (
        <div className="space-y-1.5 border-b border-border px-2.5 py-2">
          {recents.length > 0 && (
            <div>
              <p className="mb-1 text-[9px] font-bold uppercase tracking-wide text-muted">Recent</p>
              <div className="flex flex-wrap gap-1">
                {recents.map((id) => (
                  <button key={id} type="button" onClick={() => onChange(id)} className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${id === value ? "border-[#2962ff] bg-[#e8f0ff] text-[#2962ff]" : "border-border hover:border-[#2962ff]"}`}>
                    {RESOLUTION_GROUPS.flatMap((g) => g.items).find((i) => i.id === id)?.label ?? id}
                  </button>
                ))}
              </div>
            </div>
          )}
          {favorites.length > 0 && (
            <div>
              <p className="mb-1 text-[9px] font-bold uppercase tracking-wide text-muted">Favorites</p>
              <div className="flex flex-wrap gap-1">
                {favorites.map((id) => (
                  <button key={id} type="button" onClick={() => onChange(id)} className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${id === value ? "border-[#2962ff] bg-[#e8f0ff] text-[#2962ff]" : "border-border hover:border-[#2962ff]"}`}>
                    {RESOLUTION_GROUPS.flatMap((g) => g.items).find((i) => i.id === id)?.label ?? id}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="p-1.5">
        {RESOLUTION_GROUPS.map((g) => {
          const items = g.items.filter((i) => !q || i.label.toLowerCase().includes(q) || i.id.toLowerCase().includes(q) || g.group.toLowerCase().includes(q));
          if (!items.length) return null;
          return (
            <div key={g.group} className="mb-1.5">
              <p className="px-2 py-1 text-[9px] font-bold uppercase tracking-wide text-muted">{g.group}</p>
              <div className="grid grid-cols-3 gap-1 px-1">
                {items.map((i) => {
                  const fav = favorites.includes(i.id);
                  return (
                    <div key={i.id} className="group relative">
                      <button
                        type="button"
                        disabled={!i.supported}
                        title={i.supported ? `Switch to ${i.label}` : i.note}
                        onClick={() => onChange(i.id)}
                        className={`flex w-full items-center justify-center gap-1 rounded-md px-2 py-1.5 text-[11px] font-bold transition-colors ${i.id === value ? "bg-[#2962ff] text-white" : i.supported ? "text-foreground hover:bg-black/[0.05]" : "cursor-not-allowed text-muted/50 line-through decoration-muted/40"}`}
                      >
                        {i.label}
                        {!i.supported && <span className="text-[8px] no-underline">N/A</span>}
                      </button>
                      {i.supported && (
                        <button
                          type="button"
                          aria-label={fav ? `Remove ${i.label} from favorites` : `Add ${i.label} to favorites`}
                          onClick={() => onToggleFavorite(i.id)}
                          className={`absolute -right-0.5 -top-0.5 hidden rounded p-0.5 group-hover:block ${fav ? "block text-amber-500" : "text-muted hover:text-amber-500"}`}
                        >
                          <Icon name="star" size={9} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="border-t border-border p-2.5">
        <p className="mb-1.5 text-[10px] font-bold text-foreground">Custom interval</p>
        <div className="flex gap-1.5">
          <input
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") applyCustom(); }}
            placeholder="e.g. 10m or 1h"
            aria-label="Custom interval"
            className={inputCls}
          />
          <button type="button" onClick={applyCustom} className="shrink-0 rounded-md bg-[#2962ff] px-3 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-[#1f52d6]">Apply</button>
        </div>
        {customErr && <p className="mt-1 text-[10px] text-[#e60000]">{customErr}</p>}
        <p className="mt-1.5 text-[9px] text-muted">NEPSE session 11:00–15:00 NPT (225 minutes). Intervals must exist in stored data.</p>
      </div>
    </div>
  );
}

/* ───────────────────────── Chart type menu ───────────────────────── */

export function ChartTypeMenu({
  value,
  onChange,
  lineWidth,
  onLineWidth,
}: {
  value: ChartType;
  onChange: (t: ChartType) => void;
  lineWidth: 1 | 2 | 3;
  onLineWidth: (w: 1 | 2 | 3) => void;
}) {
  return (
    <div className="p-1.5">
      {CHART_TYPES.map((t) => (
        <button
          key={t.id}
          type="button"
          disabled={!t.supported}
          onClick={() => onChange(t.id)}
          className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors ${t.id === value ? "bg-[#e8f0ff]" : t.supported ? "hover:bg-black/[0.04]" : "cursor-not-allowed opacity-45"}`}
        >
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border ${t.id === value ? "border-[#2962ff] bg-white text-[#2962ff]" : "border-border bg-white text-muted"}`}>
            <Icon name={t.id === "candles" ? "chartCandle" : t.id === "bars" ? "bars" : t.id === "line" ? "line" : t.id === "area" ? "area" : t.id === "baseline" ? "baseline" : t.id === "heikin" ? "heikin" : "chartCandle"} size={16} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-xs font-bold text-foreground">
              {t.name}
              {!t.supported && <span className="rounded bg-black/[0.06] px-1 text-[8px] font-bold uppercase text-muted">Unavailable</span>}
            </span>
            <span className="block truncate text-[10px] text-muted">{t.supported ? t.desc : t.note}</span>
          </span>
          {t.id === value && <Icon name="check" size={14} className="text-[#2962ff]" />}
        </button>
      ))}
      {(value === "line" || value === "area" || value === "baseline") && (
        <div className="mt-1.5 flex items-center justify-between border-t border-border px-2 pt-2 text-[11px]">
          <span className="font-bold text-foreground">Line width</span>
          <div className="flex gap-1">
            {([1, 2, 3] as const).map((w) => (
              <button key={w} type="button" onClick={() => onLineWidth(w)} className={`rounded px-2 py-0.5 text-[10px] font-bold ${lineWidth === w ? "bg-[#2962ff] text-white" : "bg-black/[0.05] text-muted hover:text-foreground"}`}>{w}px</button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── Compare menu ───────────────────────── */

export function CompareMenu({
  items,
  onAdd,
  onRemove,
  onColor,
  normalized,
  onNormalized,
}: {
  items: CompareItem[];
  onAdd: (symbol: string) => void;
  onRemove: (symbol: string) => void;
  onColor: (symbol: string, color: string) => void;
  normalized: boolean;
  onNormalized: (v: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SymRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const search = (q: string) => {
    setQuery(q);
    const needle = q.trim();
    if (!needle) { setResults([]); return; }
    setLoading(true);
    setErr("");
    fetch(`/api/chart/udf/search?query=${encodeURIComponent(needle)}&limit=25`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Search failed"))))
      .then((rows: SymRow[]) => setResults(Array.isArray(rows) ? rows : []))
      .catch((e) => setErr((e as Error).message))
      .finally(() => setLoading(false));
  };

  return (
    <div className="p-2.5">
      <div className="flex items-center gap-1.5 rounded-lg border border-border bg-white px-2 focus-within:border-[#2962ff]">
        <Icon name="search" size={13} className="text-muted" />
        <input autoFocus value={query} onChange={(e) => search(e.target.value)} placeholder="Add NEPSE symbol or index to compare…" aria-label="Search symbol to compare" className="min-w-0 flex-1 bg-transparent py-1.5 text-xs outline-none" />
      </div>
      {loading && <p className="mt-1 px-1 text-[10px] text-muted">Searching…</p>}
      {err && <p className="mt-1 px-1 text-[10px] text-[#e60000]">{err}</p>}
      {results.length > 0 && (
        <div className="mt-1 max-h-40 overflow-y-auto rounded-lg border border-border">
          {results.map((r) => {
            const added = items.some((i) => i.symbol === r.symbol);
            return (
              <button key={r.symbol} type="button" disabled={added} onClick={() => { onAdd(r.symbol); setQuery(""); setResults([]); }} className="flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left text-[11px] hover:bg-[#e8f0ff] disabled:opacity-40">
                <span className="min-w-0"><b>{r.symbol}</b> <span className="text-[10px] text-muted">{r.description}</span></span>
                <span className="shrink-0 text-[10px] text-muted">{added ? "Added" : "+ Add"}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="mt-2.5">
        <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-muted">Compare list</p>
        {items.length === 0 && <p className="py-2 text-[11px] text-muted">No comparison symbols. Add up to 4.</p>}
        {items.map((it) => (
          <div key={it.symbol} className="flex items-center gap-2 border-b border-border/60 py-1.5 last:border-0">
            <input type="color" aria-label={`Line color for ${it.symbol}`} value={it.color} onChange={(e) => onColor(it.symbol, e.target.value)} className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0" />
            <span className="min-w-0 flex-1 text-[11px]"><b>{it.symbol}</b>{it.description && <span className="block truncate text-[10px] text-muted">{it.description}</span>}</span>
            <button type="button" aria-label={`Remove ${it.symbol}`} onClick={() => onRemove(it.symbol)} className="rounded p-1 text-muted hover:text-[#e60000]"><Icon name="close" size={12} /></button>
          </div>
        ))}
      </div>

      <div className="mt-2 border-t border-border pt-1">
        <label className="flex items-center justify-between gap-2 py-1 text-[11px]">
          <span><b>Compare in %</b><span className="block text-[10px] text-muted">Normalized % change from first bar</span></span>
          <input type="checkbox" checked={normalized} onChange={(e) => onNormalized(e.target.checked)} className="accent-[#2962ff]" />
        </label>
        {!normalized && <p className="text-[10px] text-muted">Off: raw price lines overlay the chart scale (index and stock prices can differ a lot).</p>}
      </div>
      <p className="mt-2 text-[9px] text-muted">Compare lines on indices use their index level; prices come from our stored history.</p>
    </div>
  );
}
