"use client";
import { useEffect, useState, useMemo } from "react";

type Row = Record<string, any>;

export default function PriceActionScanner({ system, tf }: { system: string; tf: string }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [sortKey, setSortKey] = useState("score");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetch(`/api/price-action/scan?system=${encodeURIComponent(system)}&tf=${encodeURIComponent(tf)}&limit=40${q ? "&q=" + encodeURIComponent(q) : ""}`, { credentials: "include" })
      .then((r) => r.json())
      .then((j) => { if (alive) { setRows(j.rows ?? []); setLoading(false); } })
      .catch(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [system, tf, q]);

  const cols = useMemo(() => {
    if (!rows.length) return ["symbol", "close", "signal", "score"];
    const keys = Object.keys(rows[0]).filter((k) => k !== "symbol");
    return ["symbol", ...keys];
  }, [rows]);

  const sorted = useMemo(() => {
    const arr = [...rows];
    arr.sort((a, b) => {
      const av = a[sortKey], bv = b[sortKey];
      const an = typeof av === "number" ? av : parseFloat(av) || 0;
      const bn = typeof bv === "number" ? bv : parseFloat(bv) || 0;
      return sortDir === "desc" ? bn - an : an - bn;
    });
    return arr;
  }, [rows, sortKey, sortDir]);

  return (
    <div>
      <div className="flex gap-2 mb-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search symbol…"
          className="px-2 py-1 text-[12px] rounded border border-border bg-surface text-fg"
        />
        <span className="text-[11px] text-muted self-center">{rows.length} rows</span>
      </div>
      {loading && <div className="py-6 text-center text-[12px] text-muted">Scanning…</div>}
      {!loading && (
        <div className="overflow-x-auto rounded border border-border">
          <table className="w-full text-[11px]">
            <thead className="bg-surface2">
              <tr>
                {cols.map((c) => (
                  <th
                    key={c}
                    onClick={() => { if (sortKey === c) setSortDir(sortDir === "desc" ? "asc" : "desc"); else { setSortKey(c); setSortDir("desc"); } }}
                    className="px-2 py-1.5 text-left cursor-pointer hover:bg-surface3 whitespace-nowrap"
                  >
                    {c} {sortKey === c ? (sortDir === "desc" ? "↓" : "↑") : ""}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((r, i) => (
                <tr key={i} className="border-t border-border hover:bg-surface2">
                  {cols.map((c) => (
                    <td key={c} className="px-2 py-1.5 whitespace-nowrap">{String(r[c] ?? "—")}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}