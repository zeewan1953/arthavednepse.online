"use client";
import { useEffect, useState } from "react";
import SortableMarketTable, { type MarketColumn } from "./SortableMarketTable";
import { isNepseMarketOpen } from "@/lib/market-hours";
import styles from "./cosmic.module.css";

type SubIndex = { index?: string; name?: string; currentValue?: number; close?: number; change?: number; perChange?: number; percentageChange?: number };
type IndicesResp = { subIndices?: SubIndex[]; source?: string; tradeDate?: string | null };

const CACHE_KEY = "poll:v1:/api/indices";
const CACHE_TTL_MS = 30 * 60_000;

const fmt = (n: number | undefined) => typeof n === "number" && Number.isFinite(n) ? n.toFixed(2) : "—";
const pct = (r: SubIndex) => r.perChange ?? r.percentageChange;

const columns: MarketColumn<SubIndex>[] = [
  { key: "index", label: "Index", value: r => r.index ?? r.name,
    compactRender: r => <>{r.index ?? r.name ?? "—"}<small>{fmt(r.currentValue ?? r.close)}</small></> },
  { key: "value", label: "Value", compactHidden: true, align: "right", value: r => r.currentValue ?? r.close, render: r => fmt(r.currentValue ?? r.close) },
  { key: "pct", label: "Change %", compactLabel: "Chg %", align: "right", value: pct, render: r => { const n = pct(r); return <span className={n == null ? undefined : n > 0 ? styles.positive : n < 0 ? styles.negative : undefined}>{n == null ? "—" : (n > 0 ? "+" : "") + fmt(n) + "%"}</span>; } },
];

function readCache(): SubIndex[] | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const snap = JSON.parse(raw) as { savedAt?: number; data?: IndicesResp };
    if (!snap?.savedAt || Date.now() - snap.savedAt > CACHE_TTL_MS) return null;
    const subs = snap.data?.subIndices;
    return Array.isArray(subs) && subs.length ? subs : null;
  } catch {
    return null;
  }
}

function writeCache(data: IndicesResp) {
  try {
    if (!data.subIndices?.length) return;
    localStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt: Date.now(), data }));
  } catch {
    /* quota or private mode: the fetch still works */
  }
}

/**
 * Sub-indices: live NEPSE request first, stored session as the fallback.
 * The last good list is cached, so a reload or a slow NEPSE server shows the
 * old values instead of "No data available". Refresh is 60 s while the market
 * is open and 5 min when it is closed.
 */
export default function SubIndicesPanel() {
  const [items, setItems] = useState<SubIndex[]>([]);

  useEffect(() => {
    let alive = true;
    let busy = false;
    const ctrl = new AbortController();

    const cached = readCache();
    if (cached) setItems(cached);

    const load = async () => {
      if (busy || document.visibilityState === "hidden") return;
      busy = true;
      try {
        const r = await fetch("/api/indices", { signal: ctrl.signal, cache: "no-store" });
        if (!r.ok || !alive) return;
        const j = (await r.json()) as IndicesResp;
        if (!alive) return;
        if (Array.isArray(j.subIndices) && j.subIndices.length) {
          setItems(j.subIndices);
          writeCache(j);
        }
      } catch {
        /* keep the values already on screen */
      } finally {
        busy = false;
      }
    };

    void load();
    const interval = isNepseMarketOpen() ? 15_000 : 5 * 60_000;
    const id = window.setInterval(load, interval);
    const onVis = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVis);

    return () => {
      alive = false;
      ctrl.abort();
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  return (
    <section className={styles.tableCard}>
      <div className={styles.cardHeading}>
        <div><span className={styles.cardEyebrow}>SECTORS</span><h3>Sub-indices</h3></div>
      </div>
      <SortableMarketTable rows={items} columns={columns} rowKey={r => r.index ?? r.name ?? "unknown"} label="Sub-indices" initialSort="pct" />
    </section>
  );
}
