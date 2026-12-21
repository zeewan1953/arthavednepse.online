"use client";
import { useState } from "react";

export type TabItem = { key: string; label: string; content: React.ReactNode };

export default function Tabs({ tabs, initial }: { tabs: TabItem[]; initial?: string }) {
  const [active, setActive] = useState(initial ?? tabs[0]?.key);
  const current = tabs.find((t) => t.key === active) ?? tabs[0];
  return (
    <div className="w-full">
      <div className="flex flex-wrap gap-1 border-b border-border pb-1">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setActive(t.key)}
            className={`rounded-t-lg px-3 py-1.5 text-xs font-semibold transition ${
              active === t.key
                ? "bg-surface text-foreground border border-border border-b-transparent -mb-px"
                : "text-muted hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="rounded-b-lg rounded-tr-lg border border-border bg-surface p-3">
        {current?.content}
      </div>
    </div>
  );
}
