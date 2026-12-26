"use client";
import { useState } from "react";

const TABS = ["Dashboard", "Chart", "Scanner", "Signals"] as const;
export type Tab = (typeof TABS)[number];

export default function PriceActionTabs({ active, onChange }: { active: Tab; onChange: (t: Tab) => void }) {
  return (
    <div className="flex gap-1 border-b border-border mb-3">
      {TABS.map((t) => (
        <button
          key={t}
          onClick={() => onChange(t)}
          className={`px-3 py-1.5 text-[12px] font-semibold rounded-t ${active === t ? "bg-surface text-fg border-b-2 border-blue-500" : "text-muted hover:text-fg"}`}
        >
          {t}
        </button>
      ))}
    </div>
  );
}