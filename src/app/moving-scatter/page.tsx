"use client";

import { useEffect, useMemo, useState } from "react";

type Mode = "sector" | "stocks" | "indices" | "nepse";

type Dot = { name: string; label?: string; perf: number; relative: number; sector?: string };

type Data = {
  mode: string;
  nepsePerf: number;
  asOf: string;
  dots: Dot[];
  sectors: string[];
};

const MODES: { id: Mode; label: string }[] = [
  { id: "sector", label: "Sector" },
  { id: "stocks", label: "Stocks" },
  { id: "indices", label: "Indices" },
  { id: "nepse", label: "NEPSE" },
];

function colorFor(rel: number, scale: number): string {
  const t = Math.max(-1, Math.min(1, rel / scale));
  const hue = 60 + 60 * t; // 0 red -> 120 green, centered 60
  // deep red at -1 (hue 0), deep green at +1 (hue 120)
  const h = 120 * (t + 1) / 2;
  const sat = 72;
  const light = 42 + 6 * Math.abs(t);
  return `hsl(${h}, ${sat}%, ${light}%)`;
}

export default function MovingScatterPage() {
  const [mode, setMode] = useState<Mode>("sector");
  const [sectorFilter, setSectorFilter] = useState<string>("");
  const [query, setQuery] = useState<string>("");
  const [debouncedQuery, setDebouncedQuery] = useState<string>("");
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);
  const [hover, setHover] = useState<Dot | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams({ mode });
    if (mode === "stocks") {
      if (sectorFilter) params.set("sector", sectorFilter);
      if (debouncedQuery) params.set("q", debouncedQuery);
    }
    fetch(`/api/moving-scatter/data?${params.toString()}`)
      .then((r) => r.json())
      .then((d: Data) => {
        if (!cancelled) setData(d);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, sectorFilter, debouncedQuery]);

  const width = 900;
  const height = 420;
  const padX = 40;
  const padY = 30;

  const { dots, scale } = useMemo(() => {
    const ds = data?.dots ?? [];
    const maxAbs = Math.max(5, ...ds.map((d) => Math.abs(d.relative)));
    return { dots: ds, scale: maxAbs };
  }, [data]);

  const positioned = useMemo(() => {
    return dots.map((d, i) => {
      const x = width / 2 + (d.relative / scale) * (width / 2 - padX);
      // deterministic vertical spread
      const y = padY + ((i * 53 + d.name.length * 7) % (height - 2 * padY));
      return { ...d, x, y };
    });
  }, [dots, scale]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-3 md:p-6">
      <div className="max-w-6xl mx-auto">
        <h1 className="text-lg md:text-2xl font-bold mb-3">NEPSE Moving Scatter</h1>

        {/* Controls */}
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <select
            value={mode}
            onChange={(e) => {
              setMode(e.target.value as Mode);
              setSectorFilter("");
              setQuery("");
            }}
            className="bg-slate-800 border border-slate-700 rounded px-3 py-2 text-sm"
          >
            {MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>

          {mode === "stocks" && (
            <>
              <select
                value={sectorFilter}
                onChange={(e) => setSectorFilter(e.target.value)}
                className="bg-slate-800 border border-slate-700 rounded px-3 py-2 text-sm max-w-[200px]"
              >
                <option value="">All Sectors</option>
                {(data?.sectors ?? []).map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search company..."
                className="bg-slate-800 border border-slate-700 rounded px-3 py-2 text-sm flex-1 min-w-[160px]"
              />
            </>
          )}

          {data && (
            <span className="text-xs text-slate-400 ml-auto">
              NEPSE {data.nepsePerf >= 0 ? "+" : ""}
              {data.nepsePerf.toFixed(2)}% · {data.asOf} · {dots.length} items
            </span>
          )}
        </div>

        {/* Chart */}
        <div className="relative bg-slate-900 rounded-lg border border-slate-800 overflow-hidden">
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center text-slate-400 text-sm z-10">
              Loading…
            </div>
          )}
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto"
            style={{ maxHeight: "60vh" }}
          >
            {/* grid */}
            <line
              x1={padX}
              y1={height / 2}
              x2={width - padX}
              y2={height / 2}
              stroke="#334155"
              strokeDasharray="4 4"
            />
            {/* NEPSE reference line (vertical at center = relative 0) */}
            <line
              x1={width / 2}
              y1={padY}
              x2={width / 2}
              y2={height - padY}
              stroke="#f59e0b"
              strokeWidth={2}
            />
            <text
              x={width / 2 + 6}
              y={padY + 12}
              fill="#f59e0b"
              fontSize={11}
              fontWeight={600}
            >
              NEPSE (0)
            </text>
            {/* axis labels */}
            <text x={padX} y={height - 6} fill="#64748b" fontSize={10}>
              Weaker
            </text>
            <text x={width - padX - 40} y={height - 6} fill="#64748b" fontSize={10}>
              Stronger
            </text>

            {positioned.map((d) => (
              <circle
                key={d.name + (d.sector ?? "")}
                cx={d.x}
                cy={d.y}
                r={mode === "stocks" ? 3.5 : 6}
                fill={colorFor(d.relative, scale)}
                stroke="rgba(255,255,255,0.25)"
                strokeWidth={0.5}
                style={{ transition: "cx 0.7s ease, cy 0.7s ease, fill 0.7s ease, r 0.3s" }}
                onMouseEnter={() => setHover(d)}
                onMouseLeave={() => setHover(null)}
                className="cursor-pointer"
              />
            ))}
          </svg>

          {hover && (
            <div className="absolute top-2 right-2 bg-slate-800/95 border border-slate-700 rounded px-3 py-2 text-xs pointer-events-none max-w-[220px]">
              <div className="font-semibold">{hover.label || hover.name}</div>
              {hover.label && hover.label !== hover.name && (
                <div className="text-slate-400">{hover.name}</div>
              )}
              {hover.sector && <div className="text-slate-400">{hover.sector}</div>}
              <div>
                Perf:{" "}
                <span className={hover.perf >= 0 ? "text-green-400" : "text-red-400"}>
                  {hover.perf >= 0 ? "+" : ""}
                  {hover.perf.toFixed(2)}%
                </span>
              </div>
              <div>
                vs NEPSE:{" "}
                <span className={hover.relative >= 0 ? "text-green-400" : "text-red-400"}>
                  {hover.relative >= 0 ? "+" : ""}
                  {hover.relative.toFixed(2)}pp
                </span>
              </div>
            </div>
          )}
        </div>

        <p className="text-xs text-slate-500 mt-2">
          Deep red = weakest, deep green = strongest. Vertical line = NEPSE benchmark (0 relative). Data from latest trading session ({data?.asOf ?? "—"}).
        </p>
      </div>
    </div>
  );
}
