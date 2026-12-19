"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import styles from "./cosmic.module.css";

type SubIndex = {
  index?: string;
  name?: string;
  currentValue?: number;
  close?: number;
  change?: number;
  perChange?: number;
  percentageChange?: number;
};

function num(n: unknown, dp = 2) {
  return typeof n === "number" && Number.isFinite(n)
    ? n.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp })
    : "—";
}

export default function SubIndicesPanel() {
  const [items, setItems] = useState<SubIndex[]>([]);

  useEffect(() => {
    let alive = true;
    const ctrl = new AbortController();
    const load = async () => {
      try {
        const r = await fetch("/api/indices", { signal: ctrl.signal, cache: "no-store" });
        if (r.ok && alive) {
          const j = await r.json();
          setItems(Array.isArray(j?.subIndices) ? j.subIndices : []);
        }
      } catch { /* keep */ }
    };
    void load();
    const id = window.setInterval(load, 30000);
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
    <div className={styles.movers}>
      <div className={styles.moversHead}>
        <h3 className={styles.moversTitle}>Sub-Indices</h3>
      </div>
      <div className={styles.moversList}>
        {items.length === 0 && <div className={styles.moversEmpty}>No data available</div>}
        {items.map((s, i) => {
          const name = s.index || s.name || "—";
          const cur = s.currentValue ?? s.close;
          const chg = s.change ?? 0;
          const pct = s.perChange ?? s.percentageChange ?? 0;
          return (
            <div key={i} className={styles.moverRow}>
              <span className={styles.moverSym}>{name}</span>
              <span className={styles.moverLtp}>{num(cur, 2)}</span>
              <span className={`${styles.moverPt} ${chg > 0 ? styles.moverUp : chg < 0 ? styles.moverDown : ""}`}>
                {chg > 0 ? "+" : ""}{num(chg, 2)}
              </span>
              <span className={`${styles.moverPct} ${pct > 0 ? styles.moverUpPill : pct < 0 ? styles.moverDownPill : ""}`}>
                {pct > 0 ? "+" : ""}{num(pct, 2)}%
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
