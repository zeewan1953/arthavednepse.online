"use client";

import { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { usePersistentPoll } from "@/lib/useLive";
import { useMarketStream } from "@/lib/useMarketStream";
import type { NepseIndex, LiveMarketData } from "@/lib/types";
import { num } from "@/lib/format";
import { useNotification } from "@/lib/NotificationContext";
import { useAuth } from "@/lib/useAuth";
import { getMarketSession, getNPTNow } from "@/lib/market-hours";
import { MAIN_NAV, resolveActiveMainNav, isSubTabActive, type NavIconKey } from "@/lib/nav-config";
import { Logo } from "@/components/Logo";
import StockSearchPopup from "@/components/StockSearchPopup";
import NotificationBell from "@/components/NotificationBell";

/* ─── Consistent crisp SVG icons ─── */
const ICON_PATHS: Record<NavIconKey | "menu" | "x" | "logout" | "fullscreen" | "chevronRight" | "clock" | "user", string> = {
  dashboard: "M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1v-9.5z",
  fundamental: "M4 20V10M10 20V4M16 20v-6M22 20H2",
  broker: "M17 20h5v-2a3 3 0 00-5.356-1.331M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.331M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z",
  technical: "M3 17l6-6 4 4 8-8M17 7h4v4",
  market: "M21 12A9 9 0 1112 3v9h9zM12 3a9 9 0 019 9",
  watchlist: "M12 3l2.9 6.26L22 10.27l-5 4.87L18.18 22 12 18.77 5.82 22 7 15.14l-5-4.87 7.1-1.01L12 3z",
  paper: "M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8zM14 2v6h6M8 13h8M8 17h5",
  portfolio: "M3 7h18v12a2 2 0 01-2 2H5a2 2 0 01-2-2V7zM8 7V5a2 2 0 012-2h4a2 2 0 012 2v2M3 12h18",
  ipo: "M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0H5m4-12h6m-6 4h6m-6 4h3",
  news: "M4 5h14a2 2 0 012 2v12H4V5zm4 4h8m-8 4h8m-8 4h5",
  profile: "M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09a1.65 1.65 0 001.51-1 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33h.09a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82v.09a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z",
  chart: "M4 19V9m5 10V5m5 14v-7m5 7V7",
  table: "M3 5h18v14H3V5zm0 5h18M9 10v9",
  trendUp: "M3 17l6-6 4 4 8-8M17 7h4v4",
  trendDown: "M3 7l6 6 4-4 8 8M17 17h4v-4",
  layers: "M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5",
  search: "M11 11m-7 0a7 7 0 1014 0 7 7 0 10-14 0M21 21l-4.3-4.3",
  compare: "M7 8l-4 4 4 4M17 8l4 4-4 4M14 4l-4 16",
  calendar: "M4 6h16v14H4V6zm0 4h16M8 3v4m8-4v4",
  check: "M9 12l2 2 4-4M12 22a10 10 0 100-20 10 10 0 000 20z",
  activity: "M22 12h-4l-3 9L9 3l-3 9H2",
  sparkles: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
  bell: "M12 20h.01M8.6 4.6a1 1 0 012.8 0A7 7 0 0119 11v2l2 3H3l2-3v-2a7 7 0 017.6-6.4z",
  menu: "M4 6h16M4 12h16M4 18h16",
  x: "M18 6L6 18M6 6l12 12",
  logout: "M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9",
  fullscreen: "M8 3H5a2 2 0 00-2 2v3m18 0V5a2 2 0 00-2-2h-3m0 18h3a2 2 0 002-2v-3M3 16v3a2 2 0 002 2h3",
  chevronRight: "M9 18l6-6-6-6",
  clock: "M12 12m-9 0a9 9 0 1018 0 9 9 0 10-18 0M12 7v5l3 3",
  user: "M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2M12 11a4 4 0 100-8 4 4 0 000 8z",
};

function SvgIcon({ name, size = 18, className = "" }: { name: keyof typeof ICON_PATHS; size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}

type IndicesResp = { index: NepseIndex[]; subIndices?: NepseIndex[] };
type LiveResp = { data: LiveMarketData[]; count: number };

function useMarketClock() {
  const [state, setState] = useState({ time: "", date: "", session: "closed" as "pre-open" | "open" | "closed" });

  useEffect(() => {
    const tick = () => {
      const npt = getNPTNow();
      const time = npt.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
      const date = npt.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", weekday: "short" });
      setState({ time, date, session: getMarketSession(npt) });
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  return state;
}

/* ─── Context-sensitive horizontal sub-section bar ─── */
function DynamicSubTabsInner() {
  const pathname = usePathname() ?? "/dashboard";
  const searchParams = useSearchParams();
  const activeMain = resolveActiveMainNav(pathname);

  if (!activeMain.subTabs || activeMain.subTabs.length === 0) return null;

  return (
    <div
      className="border-b px-3 py-2 sm:px-5"
      style={{ background: "var(--surface)", borderColor: "var(--border)" }}
    >
      <nav
        aria-label={`${activeMain.label} sections`}
        className="ref-tabs-scroll flex items-center gap-1.5 whitespace-nowrap"
      >
        {activeMain.subTabs.map((tab) => {
          const active = isSubTabActive(tab, pathname, searchParams);
          return (
            <Link
              key={tab.id}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-[8px] px-3.5 py-2 text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0866E8]"
              style={
                active
                  ? { background: "var(--blue-600)", color: "#FFFFFF" }
                  : { background: "var(--blue-050)", color: "var(--text-primary)", border: "1px solid transparent" }
              }
            >
              <SvgIcon name={tab.icon} size={15} className={active ? "text-white" : "text-[#0866E8]"} />
              <span>{tab.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

function DynamicSubTabs() {
  return (
    <Suspense
      fallback={
        <div
          className="h-[54px] border-b"
          style={{ background: "var(--surface)", borderColor: "var(--border)" }}
        />
      }
    >
      <DynamicSubTabsInner />
    </Suspense>
  );
}

/* ─── Deep Navy Sidebar (Desktop collapsible + Mobile drawer) ─── */
export function AppSidebar({
  collapsed,
  mobileOpen,
  onCloseMobile,
  marketSession,
  clockTime,
}: {
  collapsed: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  marketSession: "pre-open" | "open" | "closed";
  clockTime: string;
}) {
  const pathname = usePathname() ?? "/dashboard";
  const activeMain = resolveActiveMainNav(pathname);

  useEffect(() => {
    onCloseMobile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const isOpen = marketSession === "open";

  const renderLinks = (isMobileDrawer: boolean) => (
    <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-2 py-3 space-y-1">
      {MAIN_NAV.map((item) => {
        const active = activeMain.id === item.id;
        const showLabel = isMobileDrawer || !collapsed;
        return (
          <Link
            key={item.id}
            href={item.href}
            title={!showLabel ? item.label : undefined}
            aria-current={active ? "page" : undefined}
            onClick={() => isMobileDrawer && onCloseMobile()}
            className="group flex h-[44px] items-center gap-2.5 rounded-[8px] px-3 text-[13.5px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white"
            style={
              active
                ? { background: "var(--blue-600)", color: "#FFFFFF" }
                : { color: "rgba(255,255,255,0.88)" }
            }
            onMouseEnter={(e) => {
              if (!active) e.currentTarget.style.background = "var(--navy-800)";
            }}
            onMouseLeave={(e) => {
              if (!active) e.currentTarget.style.background = "transparent";
            }}
          >
            <SvgIcon name={item.icon} size={18} className="text-white" />
            {showLabel && (
              <>
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.badge && (
                  <span
                    className="rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider"
                    style={{ background: "rgba(233,162,59,0.22)", color: "#FFD280" }}
                  >
                    {item.badge}
                  </span>
                )}
                {item.subTabs.length > 0 && !active && (
                  <SvgIcon name="chevronRight" size={14} className="text-white/50 group-hover:text-white/80" />
                )}
              </>
            )}
          </Link>
        );
      })}
    </nav>
  );

  const statusCard = (showFull: boolean) => (
    <div
      className="mx-2 mb-3 rounded-[10px] border p-3"
      style={{ background: "var(--navy-900)", borderColor: "rgba(255,255,255,0.12)" }}
    >
      {showFull ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-white/90">
              <span
                className="h-2 w-2 rounded-full"
                style={{ background: isOpen ? "#0AA64F" : marketSession === "pre-open" ? "#E9A23B" : "#E53945" }}
              />
              Market Status
            </span>
            <span
              className="rounded-full px-2 py-0.5 text-[10px] font-bold"
              style={
                isOpen
                  ? { background: "rgba(10,166,79,0.25)", color: "#7DF2AA" }
                  : { background: "rgba(229,57,69,0.22)", color: "#FFB3B8" }
              }
            >
              {isOpen ? "Open" : marketSession === "pre-open" ? "Pre-Open" : "Closed"}
            </span>
          </div>
          {clockTime && (
            <div className="mt-1.5 text-[11px] tabular-nums text-white/65">
              NPT: {clockTime}
            </div>
          )}
        </>
      ) : (
        <div className="flex justify-center" title={isOpen ? "Market Open" : "Market Closed"}>
          <span
            className="h-2.5 w-2.5 rounded-full"
            style={{ background: isOpen ? "#0AA64F" : "#E53945" }}
          />
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop persistent navy sidebar */}
      <aside
        className="sticky top-0 z-40 hidden h-screen shrink-0 flex-col transition-[width] duration-200 md:flex"
        style={{
          width: collapsed ? 68 : 208,
          background: "var(--navy-950)",
        }}
      >
        <div
          className="flex h-[76px] shrink-0 items-center justify-center border-b px-3"
          style={{ borderColor: "rgba(255,255,255,0.1)" }}
        >
          <Link href="/dashboard" className="flex items-center gap-2.5 overflow-hidden">
            <Logo variant="icon" size={collapsed ? 34 : 38} />
            {!collapsed && (
              <div className="min-w-0 leading-tight">
                <div className="truncate text-[13px] font-extrabold tracking-wide text-white">ARTHAVED</div>
                <div className="truncate text-[10px] font-semibold tracking-widest text-white/70">NEPSE</div>
              </div>
            )}
          </Link>
        </div>
        {renderLinks(false)}
        {statusCard(!collapsed)}
      </aside>

      {/* Mobile overlay drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-[70] flex md:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div className="fixed inset-0 bg-[#002863]/50 backdrop-blur-[1px]" onClick={onCloseMobile} />
          <aside
            className="relative z-10 flex h-full w-[256px] flex-col shadow-2xl"
            style={{ background: "var(--navy-950)" }}
          >
            <div
              className="flex h-[64px] shrink-0 items-center justify-between border-b px-3"
              style={{ borderColor: "rgba(255,255,255,0.12)" }}
            >
              <Link href="/dashboard" onClick={onCloseMobile} className="flex items-center gap-2.5">
                <Logo variant="icon" size={32} />
                <div className="leading-tight">
                  <div className="text-[13px] font-extrabold text-white">अर्थवेद नेप्से</div>
                  <div className="text-[10px] font-semibold tracking-wider text-white/70">ARTHAVED NEPSE</div>
                </div>
              </Link>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation menu"
                className="grid h-8 w-8 place-items-center rounded-lg text-white/80 hover:bg-white/10 hover:text-white"
              >
                <SvgIcon name="x" size={18} />
              </button>
            </div>
            {renderLinks(true)}
            {statusCard(true)}
          </aside>
        </div>
      )}
    </>
  );
}

/* ─── Global Top Header + Dynamic Sub-Section Tabs + Toasts ─── */
export default function AppHeader({
  onToggleSidebar,
  onOpenMobileSidebar,
  clock: clockProp,
}: {
  onToggleSidebar?: () => void;
  onOpenMobileSidebar?: () => void;
  clock?: { time: string; date: string; session: "pre-open" | "open" | "closed" };
}) {
  const internalClock = useMarketClock();
  const clock = clockProp ?? internalClock;
  const notif = useNotification();
  const auth = useAuth();
  // Keep ONE shared WebSocket/SSE stream alive across all app pages so live
  // ticks feed the header, dashboard, and every page using usePoll("/api/live")
  // with zero redundant HTTP polling.
  const stream = useMarketStream();
  const indices = usePersistentPoll<IndicesResp>("/api/indices", 60_000);

  const socketNepse = stream.rows.get("NEPSE") ?? stream.rows.get("NEPSE INDEX") ?? null;
  const nepse = indices.data?.index?.find((i) => i.index === "NEPSE Index") ?? indices.data?.index?.[0];
  const nepseVal = socketNepse?.ltp && socketNepse.ltp > 0 ? socketNepse.ltp : nepse?.currentValue ?? 0;
  const nepsePct = socketNepse?.pct ?? nepse?.perChange ?? 0;
  const isOpen = clock.session === "open";
  const hasLiveFeed = stream.rows.size > 0;

  return (
    <header className="sticky top-0 z-30 shrink-0">
      {/* Main white top header */}
      <div
        className="border-b px-3 py-2.5 sm:px-5"
        style={{ background: "var(--surface)", borderColor: "var(--border)", minHeight: "76px" }}
      >
        <div className="flex items-center gap-3">
          {/* Desktop collapse toggle */}
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-label="Toggle sidebar"
            className="hidden h-10 w-10 shrink-0 place-items-center rounded-[8px] border transition-colors hover:bg-[#EAF2FF] focus-visible:outline-2 focus-visible:outline-[#0866E8] md:grid"
            style={{ borderColor: "var(--border)", color: "var(--text-primary)", background: "var(--blue-050)" }}
          >
            <SvgIcon name="menu" size={20} />
          </button>

          {/* Mobile drawer toggle */}
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            aria-label="Open menu"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-[8px] border transition-colors hover:bg-[#EAF2FF] md:hidden"
            style={{ borderColor: "var(--border)", color: "var(--text-primary)", background: "var(--blue-050)" }}
          >
            <SvgIcon name="menu" size={19} />
          </button>

          {/* Approved project logo + bilingual brand title */}
          <Link href="/dashboard" className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <Logo variant="icon" size={44} className="hidden sm:inline-flex" />
            <Logo variant="icon" size={34} className="inline-flex sm:hidden" />
            <div className="min-w-0 leading-tight">
              <div
                className="truncate text-[17px] font-extrabold sm:text-[24px]"
                style={{ color: "var(--navy-950)" }}
              >
                अर्थवेद नेप्से
              </div>
              <div
                className="truncate text-[10px] font-bold tracking-[0.06em] sm:text-[12.5px]"
                style={{ color: "var(--blue-600)" }}
              >
                ARTHAVED NEPSE
              </div>
            </div>
          </Link>

          {/* Subtle live NEPSE ticker readout on wide screens */}
          {nepseVal > 0 ? (
            <div
              className="ml-3 hidden items-center gap-2 rounded-[8px] border px-3 py-1.5 xl:flex"
              style={{ borderColor: "var(--border)", background: "var(--blue-050)" }}
            >
              <span className="text-[11px] font-semibold" style={{ color: "var(--text-secondary)" }}>NEPSE</span>
              <span className="text-[14px] font-bold tabular-nums" style={{ color: "var(--text-primary)" }}>
                {num(nepseVal)}
              </span>
              <span
                className="rounded px-1.5 py-0.5 text-[11px] font-bold tabular-nums"
                style={
                  nepsePct >= 0
                    ? { background: "var(--positive-soft)", color: "var(--positive)" }
                    : { background: "var(--negative-soft)", color: "var(--negative)" }
                }
              >
                {nepsePct >= 0 ? "▲ " : "▼ "}
                {Math.abs(nepsePct).toFixed(2)}%
              </span>
            </div>
          ) : null}

          <div className="flex-1" />

          {/* Right status & actions */}
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <div
              className="hidden items-center gap-2 text-[12.5px] font-semibold lg:flex"
              style={{ color: "var(--text-secondary)" }}
            >
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-bold"
                style={
                  isOpen
                    ? { background: "var(--positive-soft)", color: "var(--positive)" }
                    : hasLiveFeed
                      ? { background: "var(--blue-100)", color: "var(--blue-700)" }
                      : { background: "var(--negative-soft)", color: "var(--negative)" }
                }
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ background: isOpen ? "var(--positive)" : hasLiveFeed ? "var(--blue-600)" : "var(--negative)" }}
                />
                {isOpen ? "Live" : "Closed"}
              </span>
              {clock.time && <span className="tabular-nums text-[var(--text-primary)]">{clock.time}</span>}
              {clock.date && (
                <>
                  <span style={{ color: "var(--border-strong)" }}>|</span>
                  <span>{clock.date}</span>
                </>
              )}
            </div>

            <StockSearchPopup />

            <button
              type="button"
              title="Fullscreen"
              aria-label="Toggle fullscreen"
              onClick={() => {
                try {
                  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
                  else document.exitFullscreen?.();
                } catch { /* ignore */ }
              }}
              className="hidden h-9 w-9 place-items-center rounded-[8px] border transition-colors hover:bg-[#EAF2FF] sm:grid"
              style={{ borderColor: "var(--border)", color: "var(--text-secondary)" }}
            >
              <SvgIcon name="fullscreen" size={16} />
            </button>

            <NotificationBell />

            {auth.user ? (
              <div className="flex items-center gap-1.5">
                <Link
                  href="/profile"
                  aria-label="Profile"
                  className="grid h-9 w-9 place-items-center rounded-full text-white transition hover:opacity-90"
                  style={{ background: "var(--blue-600)" }}
                >
                  <SvgIcon name="user" size={17} />
                </Link>
                <button
                  type="button"
                  onClick={() => void auth.logout()}
                  title="Sign out"
                  aria-label="Sign out"
                  className="hidden h-9 w-9 place-items-center rounded-[8px] border transition-colors hover:bg-[#FFF0F1] hover:text-[#E53945] sm:grid"
                  style={{ borderColor: "var(--border)", color: "var(--text-secondary)" }}
                >
                  <SvgIcon name="logout" size={16} />
                </button>
              </div>
            ) : (
              <Link
                href="/login"
                className="inline-flex h-9 items-center gap-1.5 rounded-[8px] px-3 text-[12.5px] font-semibold text-white transition hover:opacity-95"
                style={{ background: "var(--blue-600)" }}
              >
                <SvgIcon name="user" size={15} />
                <span className="hidden sm:inline">Sign In</span>
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Dynamic context-sensitive horizontal sub-section tabs */}
      <DynamicSubTabs />

      {/* Toast overlay */}
      {notif.toasts.length > 0 && (
        <div className="pointer-events-none fixed right-3 top-24 z-[999] flex max-w-xs flex-col gap-2">
          {notif.toasts.slice(0, 3).map((t) => (
            <div
              key={t.id}
              className="ref-card pointer-events-auto flex items-start gap-2.5 p-3"
            >
              <span
                className="mt-1 h-2 w-2 shrink-0 rounded-full"
                style={{ background: t.type === "news" ? "var(--blue-600)" : t.type === "broker" ? "var(--warning)" : "var(--positive)" }}
              />
              <div className="min-w-0 flex-1">
                <div className="text-[12px] font-bold" style={{ color: "var(--text-primary)" }}>{t.title}</div>
                <div className="line-clamp-2 text-[11px]" style={{ color: "var(--text-secondary)" }}>{t.message}</div>
              </div>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => notif.dismiss(t.id)}
                className="shrink-0 text-[#7C8BA3] hover:text-[#10264B]"
              >
                <SvgIcon name="x" size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </header>
  );
}

export { useMarketClock };
