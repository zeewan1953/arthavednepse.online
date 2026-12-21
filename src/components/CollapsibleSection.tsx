"use client";
import { useState } from "react";

export default function CollapsibleSection({
  title,
  summary,
  children,
  defaultOpen = false,
}: {
  title: string;
  summary?: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition hover:bg-surface-2"
      >
        <span className="text-[11px] font-bold text-foreground">{title}</span>
        <span className="flex items-center gap-2">
          {summary && <span className="text-[9px] text-muted">{summary}</span>}
          <span className="text-[10px] font-bold text-primary">{open ? "See Less ▲" : "See More ▼"}</span>
        </span>
      </button>
      <div
        className="transition-all duration-300 ease-in-out"
        style={{ maxHeight: open ? "2000px" : "0px", opacity: open ? 1 : 0, overflow: "hidden" }}
      >
        <div className="border-t border-border/40 p-2">{children}</div>
      </div>
    </div>
  );
}
