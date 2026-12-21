"use client";
import { useMemo, useState, type ReactNode } from "react";
import styles from "./cosmic.module.css";

export type MarketColumn<T> = {
  key: string;
  label: string;
  value: (row: T) => string | number | null | undefined;
  render?: (row: T) => ReactNode;
  align?: "left" | "right";
  compactHidden?: boolean;
  compactRender?: (row: T) => ReactNode;
  compactLabel?: string;
};
export default function SortableMarketTable<T>({ rows, columns, rowKey, initialSort, initialAscending, label }: {
  rows: T[];
  columns: MarketColumn<T>[];
  rowKey: (row: T) => string;
  initialSort?: string;
  initialAscending?: boolean;
  label: string;
}) {
  const first = columns.find(c => c.key === initialSort) ?? columns[0];
  const [sort, setSort] = useState({ key: first?.key ?? "", asc: initialAscending ?? first?.align !== "right" });
  const sorted = useMemo(() => {
    const column = columns.find(c => c.key === sort.key);
    if (!column) return rows;
    return [...rows].sort((a, b) => {
      const x = column.value(a), y = column.value(b);
      const missing = (v: typeof x) => v == null || (typeof v === "number" && !Number.isFinite(v));
      if (missing(x) || missing(y)) return missing(x) === missing(y) ? 0 : missing(x) ? 1 : -1;
      const diff = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
      return sort.asc ? diff : -diff;
    });
  }, [rows, columns, sort]);
  return (
    <div className={styles.tableScroll}>
      <table className={styles.marketTable} aria-label={label}>
        <thead><tr>{columns.map(c => (
          <th key={c.key} className={[c.align === "right" ? styles.alignRight : "", c.compactHidden ? styles.compactHidden : ""].join(" ")} aria-sort={sort.key === c.key ? sort.asc ? "ascending" : "descending" : "none"}>
            <button type="button" onClick={() => setSort(old => ({ key: c.key, asc: old.key === c.key ? !old.asc : c.align !== "right" }))}>
              <span className={c.compactLabel ? styles.fullLabel : undefined}>{c.label}</span>{c.compactLabel && <span className={styles.compactLabel}>{c.compactLabel}</span>} <span aria-hidden="true">{sort.key === c.key ? sort.asc ? "↑" : "↓" : "↕"}</span>
            </button>
          </th>
        ))}</tr></thead>
        <tbody>{sorted.length ? sorted.map(row => (
          <tr key={rowKey(row)}>{columns.map(c => <td key={c.key} className={[c.align === "right" ? styles.alignRight : "", c.compactHidden ? styles.compactHidden : ""].join(" ")}>
            <span className={c.compactRender ? styles.fullLabel : undefined}>{c.render ? c.render(row) : c.value(row) ?? "—"}</span>
            {c.compactRender && <span className={styles.compactLabel}>{c.compactRender(row)}</span>}
          </td>)}</tr>
        )) : <tr><td colSpan={columns.length} className={styles.emptyTable}>No data available</td></tr>}</tbody>
      </table>
    </div>
  );
}
