"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Logo } from "@/components/Logo";
import {
  PREMIUM_NAV_GROUPS,
  filterPremiumNav,
  isPremiumItemActive,
  type PremiumNavItem,
  type PremiumNavGroup,
} from "@/lib/premium-nav";

const ICON_PATHS: Record<string, string> = {
  dashboard: "M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1v-9.5z",
  market: "M21 12A9 9 0 1112 3v9h9zM12 3a9 9 0 019 9",
  fundamental: "M4 20V10M10 20V4M16 20v-6M22 20H2",
  chart: "M4 19V9m5 10V5m5 14v-7m5 7V7",
  activity: "M22 12h-4l-3 9L9 3l-3 9H2",
  layers: "M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5",
  broker: "M17 20h5v-2a3 3 0 00-5.356-1.331M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.331M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z",
  sparkles: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z",
  table: "M3 5h18v14H3V5zm0 5h18M9 10v9",
  portfolio: "M3 7h18v12a2 2 0 01-2 2H5a2 2 0 01-2-2V7zM8 7V5a2 2 0 012-2h4a2 2 0 012 2v2M3 12h18",
  watchlist: "M12 3l2.9 6.26L22 10.27l-5 4.87L18.18 22 12 18.77 5.82 22 7 15.14l-5-4.87 7.1-1.01L12 3z",
  paper: "M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8zM14 2v6h6M8 13h8M8 17h5",
  ipo: "M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0H5m4-12h6m-6 4h6m-6 4h3",
  news: "M4 5h14a2 2 0 012 2v12H4V5zm4 4h8m-8 4h8m-8 4h5",
  profile: "M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09a1.65 1.65 0 001.51-1 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33h.09a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82v.09a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z",
  search: "M11 11m-7 0a7 7 0 1014 0 7 7 0 10-14 0M21 21l-4.3-4.3",
  trendUp: "M3 17l6-6 4 4 8-8M17 7h4v4",
  compare: "M7 8l-4 4 4 4M17 8l4 4-4 4M14 4l-4 16",
  chevronRight: "M9 18l6-6-6-6",
  chevronDown: "M6 9l6 6 6-6",
  menu: "M4 6h16M4 12h16M4 18h16",
  x: "M18 6L6 18M6 6l12 12",
};

function SvgIcon({ name, size = 17, className = "" }: { name: string; size?: number; className?: string }) {
  const d = ICON_PATHS[name] ?? ICON_PATHS.dashboard;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const GLASS_BG = "rgba(255,255,255,0.72)";
const GLASS_BORDER = "rgba(200,216,239,0.6)";
const LAVENDER = "#EEF2FF";
const INDIGO = "#4F46E5";
const INDIGO_SOFT = "#E0E7FF";

function PremiumSidebarInner({
  mobileOpen,
  onCloseMobile,
  marketSession,
  clockTime,
}: {
  mobileOpen: boolean;
  onCloseMobile: () => void;
  marketSession: "pre-open" | "open" | "closed";
  clockTime: string;
}) {
  const pathname = usePathname() ?? "/dashboard";
  const searchParams = useSearchParams();
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);

  const groups = useMemo(() => filterPremiumNav(query), [query]);

  // Auto-expand group containing active route (or first match when searching)
  useEffect(() => {
    if (query.trim()) {
      if (groups.length > 0) setExpanded(groups[0].id);
      return;
    }
    const activeGroup = PREMIUM_NAV_GROUPS.find((g) =>
      g.items.some((it) => isPremiumItemActive(it, pathname, searchParams)),
    );
    setExpanded(activeGroup?.id ?? PREMIUM_NAV_GROUPS[0].id);
  }, [pathname, searchParams, query, groups]);

  useEffect(() => {
    onCloseMobile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const isOpen = marketSession === "open";

  const toggleGroup = (id: string) => {
    setExpanded((prev) => (prev === id ? null : id));
  };

  const renderNav = (isMobile: boolean) => (
    <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-2 py-3 space-y-1">
      {groups.map((group) => {
        const open = expanded === group.id;
        return (
          <div key={group.id} className="mb-1">
            <button
              type="button"
              onClick={() => toggleGroup(group.id)}
              className="w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-[13px] font-extrabold uppercase tracking-wide transition-colors"
              style={{ color: open ? "#3B82F6" : "#2563EB", background: open ? INDIGO_SOFT : "transparent" }}
            >
              <span className="flex items-center gap-2">
                <SvgIcon name={group.icon} size={15} className="text-indigo-500" />
                {group.label}
              </span>
              <SvgIcon name={open ? "chevronDown" : "chevronRight"} size={14} className="text-slate-400" />
            </button>
            {open && (
              <div className="mt-1 space-y-0.5 pl-1">
                {group.items.map((item) => {
                  const active = isPremiumItemActive(item, pathname, searchParams);
                  return (
                    <Link
                      key={item.id}
                      href={item.href}
                      onClick={() => isMobile && onCloseMobile()}
                      className="group flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-all"
                      style={
                        active
                          ? { background: INDIGO_SOFT, color: INDIGO, fontWeight: 700, boxShadow: "inset 3px 0 0 #4F46E5" }
                          : { color: "#334155" }
                      }
                      onMouseEnter={(e) => {
                        if (!active) {
                          e.currentTarget.style.background = LAVENDER;
                          e.currentTarget.style.color = INDIGO;
                        }
                      }}
                      onMouseLeave={(e) => {
                        if (!active) {
                          e.currentTarget.style.background = "transparent";
                          e.currentTarget.style.color = "#334155";
                        }
                      }}
                    >
                      <SvgIcon name={item.icon} size={16} className={active ? "text-indigo-600" : "text-slate-400 group-hover:text-indigo-500"} />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {item.badge && (
                        <span className="rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider" style={{ background: "#FEF3C7", color: "#B45309" }}>
                          {item.badge}
                        </span>
                      )}
                      {!active && (
                        <SvgIcon name="chevronRight" size={13} className="text-slate-300 opacity-0 group-hover:opacity-100 transition-opacity" />
                      )}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      {groups.length === 0 && (
        <div className="px-3 py-6 text-center text-[12px] text-slate-400">No Results Found</div>
      )}
      <div className="px-2 py-2 border-t border-slate-200">
        <a href="/admin" className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium text-slate-500 hover:bg-slate-100 hover:text-indigo-600 transition-all">
          <span>⚙️</span>
          <span>Admin Panel</span>
        </a>
      </div>
    </nav>
  );

  const sidebarInner = (
    <div className="flex h-full flex-col" style={{ background: GLASS_BG, backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)" }}>
      {/* Header / logo */}
      <div className="flex h-[60px] shrink-0 items-center justify-between gap-2 border-b px-3" style={{ borderColor: GLASS_BORDER }}>
        <Link href="/dashboard" onClick={() => mobileOpen && onCloseMobile()} className="flex items-center">
          <Logo variant="full" size={30} />
        </Link>
        {mobileOpen && (
          <button type="button" onClick={onCloseMobile} aria-label="Close navigation menu" className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700">
            <SvgIcon name="x" size={18} />
          </button>
        )}
      </div>

      {/* Search */}
      <div className="px-3 py-2 border-b" style={{ borderColor: GLASS_BORDER }}>
        <div className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5" style={{ borderColor: GLASS_BORDER, background: "rgba(255,255,255,0.6)" }}>
          <SvgIcon name="search" size={14} className="text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search navigation…"
            className="flex-1 bg-transparent text-[12px] outline-none placeholder:text-slate-400"
            style={{ color: "#1e293b" }}
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="text-slate-400 hover:text-slate-600">
              <SvgIcon name="x" size={13} />
            </button>
          )}
        </div>
      </div>

      {renderNav(mobileOpen)}

      {/* Market status */}
      <div className="mx-2 mb-3 rounded-xl border p-3" style={{ borderColor: GLASS_BORDER, background: "rgba(255,255,255,0.6)" }}>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: "#334155" }}>
            <span className="h-2 w-2 rounded-full" style={{ background: isOpen ? "#16A477" : marketSession === "pre-open" ? "#E5A52B" : "#E45B65" }} />
            Market Status
          </span>
          <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={isOpen ? { background: "#E9F8EF", color: "#16A477" } : { background: "#FFF0F1", color: "#E45B65" }}>
            {isOpen ? "LIVE" : marketSession === "pre-open" ? "Pre-Open" : "MARKET CLOSED"}
          </span>
        </div>
        {clockTime && (
          <div className="mt-1.5 text-[11px] tabular-nums" style={{ color: "#64748B" }}>
            NPT: {clockTime}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside
        className="hidden md:flex md:w-[264px] md:shrink-0 md:flex-col md:sticky md:top-0 md:h-screen border-r"
        style={{ borderColor: GLASS_BORDER }}
      >
        {sidebarInner}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-[70] flex md:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]" onClick={onCloseMobile} />
          <aside className="relative z-10 flex h-full w-[272px] flex-col shadow-2xl border-r" style={{ borderColor: GLASS_BORDER }}>
            {sidebarInner}
          </aside>
        </div>
      )}
    </>
  );
}
export default function PremiumSidebar(props: any) {
  return (
    <Suspense fallback={<div className="hidden md:flex md:w-[264px] md:shrink-0" />}>
      <PremiumSidebarInner {...props} />
    </Suspense>
  );
}
