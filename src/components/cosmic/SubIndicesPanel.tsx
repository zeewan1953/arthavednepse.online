"use client";
import { useEffect, useState } from "react";
import SortableMarketTable, { type MarketColumn } from "./SortableMarketTable";
import styles from "./cosmic.module.css";

type SubIndex = { index?: string; name?: string; currentValue?: number; close?: number; change?: number; perChange?: number; percentageChange?: number };
const fmt = (n: number | undefined) => typeof n === "number" && Number.isFinite(n) ? n.toFixed(2) : "—";
const pct = (r: SubIndex) => r.perChange ?? r.percentageChange;
const columns: MarketColumn<SubIndex>[] = [
  { key: "index", label: "Index", value: r => r.index ?? r.name,
    compactRender: r => <>{r.index ?? r.name ?? "—"}<small>{fmt(r.currentValue ?? r.close)}</small></> },
  { key: "value", label: "Value", compactHidden: true, align: "right", value: r => r.currentValue ?? r.close, render: r => fmt(r.currentValue ?? r.close) },
  { key: "pct", label: "Change %", compactLabel: "Chg %", align: "right", value: pct, render: r => { const n = pct(r); return <span className={n == null ? undefined : n > 0 ? styles.positive : n < 0 ? styles.negative : undefined}>{n == null ? "—" : (n > 0 ? "+" : "") + fmt(n) + "%"}</span>; } },
];
export default function SubIndicesPanel() {
  const [items, setItems] = useState<SubIndex[]>([]);
  useEffect(() => {
    let alive = true, busy = false;
    const ctrl = new AbortController();
    const load = async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const r = await fetch("/api/indices", { signal: ctrl.signal, cache: "no-store" });
        if (r.ok && alive) { const j = await r.json(); if (alive && Array.isArray(j?.subIndices) && j.subIndices.length) setItems(j.subIndices); }
      } catch {} finally { busy = false; }
    };
    void load();
    const id = window.setInterval(load, 60000);
    const onVis = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { alive = false; ctrl.abort(); window.clearInterval(id); document.removeEventListener("visibilitychange", onVis); };
  }, []);
  return <section className={styles.tableCard}><div className={styles.cardHeading}><div><span className={styles.cardEyebrow}>SECTORS</span><h3>Sub-indices</h3></div></div>
    <SortableMarketTable rows={items} columns={columns} rowKey={r => r.index ?? r.name ?? "unknown"} label="Sub-indices" initialSort="pct" />
  </section>;
}
