"use client";

import { useState, useEffect, useMemo, useRef } from "react";

import Link from "next/link";

import { usePathname } from "next/navigation";

import { usePoll, usePersistentPoll } from "@/lib/useLive";

import type { MarketStatus, NepseIndex, NepseSubIndex, LiveMarketData } from "@/lib/types";

import { classifySymbol, TYPE_BADGE } from "@/lib/types";

import { npr, num, pct } from "@/lib/format";

import { useTheme } from "@/lib/ThemeProvider";

import { useNotification } from "@/lib/NotificationContext";

import { useAuth } from "@/lib/useAuth";

import { getMarketSession, getMarketStatusLabel, getNPTNow } from "@/lib/market-hours";

import { Logo } from "@/components/Logo";

import StockSearchPopup from "@/components/StockSearchPopup";

import NotificationBell from "@/components/NotificationBell";

/* ─── SVG Icon helper ─── */

const Icon = ({ d, size = 16, cls = "" }: { d: string; size?: number; cls?: string }) => (

  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={cls}>

    <path d={d} />

  </svg>

);

const icons = {

  trending: "M3 17l6-6 4 4 8-8M17 7h4v4",

  dashboard: "M4 4h6v8H4zM14 4h6v5h-6zM14 13h6v7h-6zM4 16h6v4H4z",

  chart: "M4 20V10M10 20V4M16 20v-6M22 20H2",

  spreadsheet: "M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18",

  exchange: "M7 8l-4 4 4 4M17 8l4 4-4 4M3 12h18",

  news: "M4 4h14a2 2 0 012 2v12a2 2 0 01-2 2H4V4zM8 8h8M8 12h8M8 16h4",

  clock: "M12 12m-9 0a9 9 0 1018 0 9 9 0 10-18 0M12 7v5l3 3",

  search: "M11 11m-7 0a7 7 0 1014 0 7 7 0 10-14 0M21 21l-4.3-4.3",

  bell: "M12 20h.01M8.6 4.6a1 1 0 012.8 0A7 7 0 0119 11v2l2 3H3l2-3v-2a7 7 0 017.6-6.4z",

  settings: "M12 15a3 3 0 100-6 3 3 0 000 6z",

  moon: "M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z",

  sun: "M12 12m-4 0a4 4 0 108 0 4 4 0 10-8 0M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41",

  logout: "M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9",

  x: "M18 6L6 18M6 6l12 12",

};

const NAV: Array<{ href: string; label: string; icon: string; badge?: boolean }> = [

  { href: "/", label: "Dashboard", icon: icons.dashboard },

  { href: "/breakout", label: "Breakout0", icon: icons.chart },

  { href: "/level-trading", label: "Level Trading", icon: icons.trending },

  { href: "/probability", label: "Probability Watchlist", icon: icons.trending },

  { href: "/market", label: "Live Market", icon: icons.trending },

  { href: "/watchlist", label: "My Watchlist", icon: icons.spreadsheet },

  { href: "/broker-analysis", label: "Broker Analysis", icon: icons.exchange },

  { href: "/relative-strength", label: "Relative Strength", icon: icons.trending },

  { href: "/orderflow", label: "Order Flow", icon: icons.chart },

  { href: "/paper-trading", label: "Paper Trading", icon: icons.trending, badge: true },

  { href: "/signals/performance", label: "Signals", icon: icons.chart },
  { href: "/signals/performance#indicators", label: "Indicators", icon: icons.chart },



  { href: "/algo", label: "Trade your strategy", icon: icons.chart },

  { href: "/ipo", label: "IPO/FPO", icon: icons.news },


  { href: "/profile", label: "Profile", icon: icons.settings },

  { href: "/fundamental", label: "Fundamental", icon: icons.spreadsheet },

  { href: "/news", label: "News", icon: icons.news },

];

/* Mobile: all nav links grouped into 3 buttons */

const MOBILE_GROUPS: Array<{ key: string; label: string; items: typeof NAV }> = [

  { key: "market", label: "Market", items: NAV.filter((n) => ["/", "/market", "/orderflow", "/news"].includes(n.href)) },

  { key: "analysis", label: "Analysis", items: NAV.filter((n) => ["/breakout", "/level-trading", "/algo", "/market", "/probability", "/signals/performance"].includes(n.href)) },

  { key: "tools", label: "Tools", items: NAV.filter((n) => ["/watchlist", "/paper-trading", "/ipo", "/portfolio", "/profile"].includes(n.href)) },

];

type IndicesResp = { index: NepseIndex[]; subIndices: NepseSubIndex[] };

type LiveResp = { data: LiveMarketData[]; count: number; source?: string };

/* ─── Live Market Stats + Breadth ─── */

const LiveHeaderBar = ({ nepse, liveData }: { nepse?: NepseIndex; liveData: LiveMarketData[] | undefined }) => {

  const adv = liveData?.filter(s => s.percentageChange > 0).length ?? 0;

  const dec = liveData?.filter(s => s.percentageChange < 0).length ?? 0;

  const unc = liveData?.filter(s => s.percentageChange === 0).length ?? 0;

  const total = liveData?.length ?? 0;

  return (

    <div className="flex items-center gap-2 sm:gap-4 text-[10px] sm:text-xs tabular-nums overflow-x-auto whitespace-nowrap">

      <span className="font-bold text-foreground">{nepse?.index || "NEPSE Index"}</span>

      <span className="font-semibold text-foreground">{num(nepse?.currentValue ?? 0)}</span>

      <span className={nepse && nepse.perChange >= 0 ? "text-up" : "text-down"}>

        {nepse ? `${nepse.perChange >= 0 ? "+" : ""}${nepse.perChange.toFixed(2)}%` : "—"}

      </span>

      <span className="text-muted">|</span>

      <span className="text-muted">Adv</span>

      <span className="font-semibold text-up">{adv}</span>

      <span className="text-muted">Dec</span>

      <span className="font-semibold text-down">{dec}</span>

      <span className="text-muted">Unch</span>

      <span className="font-semibold text-foreground">{unc}</span>

      <span className="text-muted">|</span>

      <span className="text-muted">Trx</span>

      <span className="font-semibold text-foreground">{total}</span>

    </div>

  );

};

/* ─── Ticker items ─── */

// Only real values are shown. With no live data the ticker stays empty.

/* ─── Market session hook (updates every 30s) ─── */

function useMarketSession() {

  const [session, setSession] = useState<"pre-open" | "open" | "closed">(() => getMarketSession());

  const [statusLabel, setStatusLabel] = useState(() => getMarketStatusLabel());

  useEffect(() => {

    const check = () => {

      const npt = getNPTNow();

      setSession(getMarketSession(npt));

      setStatusLabel(getMarketStatusLabel(npt));

    };

    check();

    const id = setInterval(check, 30_000);

    return () => clearInterval(id);

  }, []);

  return { session, ...statusLabel };

}

/* ─── NPT Clock ─── */

function useNPTClock() {

  const [time, setTime] = useState("");

  useEffect(() => {

    const tick = () => {

      const now = new Date();

      const npt = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kathmandu" }));

      setTime(npt.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true }));

    };

    tick();

    const id = setInterval(tick, 1000);

    return () => clearInterval(id);

  }, []);

  return time;

}

/* ─── Click-outside hook ─── */

function useClickOutside(ref: React.RefObject<HTMLElement | null>, cb: () => void) {

  useEffect(() => {

    const handler = (e: MouseEvent) => {

      if (ref.current && !ref.current.contains(e.target as Node)) cb();

    };

    document.addEventListener("mousedown", handler);

    return () => document.removeEventListener("mousedown", handler);

  }, [ref, cb]);

}

/* ─── Icon Button ─── */

function IconBtn({ d, size = 17, onClick, active, badge, cls = "", label }: { d: string; size?: number; onClick?: () => void; active?: boolean; badge?: boolean; cls?: string; label?: string }) {

  return (

    <button

      onClick={onClick}

      title={label}

      aria-label={label}

      className={`relative grid h-7 w-7 sm:h-8 sm:w-8 place-items-center rounded-lg transition ${cls}`}

      style={{ background: active ? "var(--primary)" : "transparent", color: active ? "var(--text-inverse)" : "var(--muted)" }}

    >

      <Icon d={d} size={size} />

      {badge && <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 sm:h-2 sm:w-2 rounded-full" style={{ background: "var(--danger)" }} />}

    </button>

  );

}

export default function AppHeader() {

  const pathname = usePathname();

  const [openGroup, setOpenGroup] = useState<string | null>(null);

  const clock = useNPTClock();

  // Close the mobile menu when the route changes

  useEffect(() => setOpenGroup(null), [pathname]);

  const theme = useTheme();

  const notif = useNotification();

  const auth = useAuth();

  const status = usePoll<MarketStatus>("/api/market-status", 30_000);

  // Sector/index rows change at most once a minute at the source. The old 5 s
  // poll was 12 requests a minute for data that barely moves; the shared
  // persistent poller refreshes every 30 s while open and every 5 min when
  // closed, and serves the persisted copy meanwhile.
  const indices = usePersistentPoll<IndicesResp>("/api/indices", 30_000);

  const live = usePersistentPoll<LiveResp>("/api/live", 5_000);

  const mkt = useMarketSession();

  const open = mkt.session !== "closed";

  /* Calculate real market stats from live data */

  const marketStats = useMemo(() => {

    const liveData = live.data?.data ?? [];

    const totalVolume = liveData.reduce((sum, s) => sum + (s.totalTradeQuantity ?? s.lastTradedVolume ?? 0), 0);

    const totalValue = liveData.reduce((sum, s) => sum + (s.totalTradeValue ?? (s.totalTradeQuantity ?? 0) * (s.lastTradedPrice ?? 0)), 0);

    // Format turnover in Crores

    const turnoverCr = totalValue / 100000000;

    const turnoverFormatted = turnoverCr >= 1 ? `Rs. ${turnoverCr.toFixed(2)} Cr` : `Rs. ${(turnoverCr * 100).toFixed(2)} L`;

    // Format volume

    const volumeFormatted = totalVolume >= 10000000 

      ? `${(totalVolume / 10000000).toFixed(2)} Cr` 

      : totalVolume >= 100000 

        ? `${(totalVolume / 100000).toFixed(2)} L` 

        : totalVolume.toLocaleString();

    return {

      totalVolume: volumeFormatted,

      totalValue: turnoverFormatted,

      adv: liveData.filter(s => s.percentageChange > 0).length,

      dec: liveData.filter(s => s.percentageChange < 0).length,

      unc: liveData.filter(s => s.percentageChange === 0).length,

    };

  }, [live.data]);

  /* Build ticker */

  const ticks = useMemo(() => {

    const nepse = indices.data?.index?.find((i) => i.index === "NEPSE Index") ?? indices.data?.index?.[0];

    const sensitive = indices.data?.subIndices?.find((i) => i.index?.includes("Sensitive"));

    const floatIdx = indices.data?.subIndices?.find((i) => i.index?.includes("Float"));

    const liveData = live.data?.data ?? [];

    if (nepse && liveData.length > 0) {

      const topStocks = liveData

        .filter((s) => s.lastTradedPrice > 0)

        .slice(0, 9)

        .map((s) => ({ s: s.symbol, v: num(s.lastTradedPrice), ch: s.percentageChange }));

      const idx = [{ s: "NEPSE", v: npr(nepse.currentValue ?? nepse.close), ch: nepse.change ?? 0 }];

      if (sensitive) idx.push({ s: "Sensitive", v: npr(sensitive.currentValue), ch: sensitive.change ?? 0 });

      if (floatIdx) idx.push({ s: "Float", v: npr(floatIdx.currentValue), ch: floatIdx.change ?? 0 });

      return [...idx, ...topStocks];

    }

    if (nepse) {

      const idx = [{ s: "NEPSE", v: npr(nepse.currentValue ?? nepse.close), ch: nepse.change ?? 0 }];

      if (sensitive) idx.push({ s: "Sensitive", v: npr(sensitive.currentValue), ch: sensitive.change ?? 0 });

      if (floatIdx) idx.push({ s: "Float", v: npr(floatIdx.currentValue), ch: floatIdx.change ?? 0 });

      return idx;

    }

    return [];

  }, [indices.data, live.data]);

  const newsCount = 5;

  return (

    <header className="sticky top-0 z-50">

      {/* ── Main Header Bar: Logo + Market Stats + Search ──── */}

      <div className="border-b" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>

        <div className="mx-auto flex max-w-[1400px] items-center gap-2 px-2 py-1.5 sm:gap-4 sm:px-4 sm:py-2">

          {/* Left: Logo + Market Stats */}

          <div className="flex items-center gap-2 sm:gap-4 flex-1 min-w-0">

            {/* Logo */}

            <Link href="/" className="flex shrink-0 items-center">

              <Logo variant="medium" size={24} />

            </Link>

            {/* Market Stats - one compact line on phones */}

            <div className="flex items-center gap-1.5 sm:gap-5 text-xs sm:text-sm font-semibold whitespace-nowrap flex-1 min-w-0">

              <div className="flex items-baseline gap-1 sm:gap-1.5 shrink-0">

                <span className="text-[9px] sm:text-xs text-muted font-medium">NEPSE</span>

                <span className="text-[15px] sm:text-xl font-bold tabular-nums text-foreground">{num(indices.data?.index?.find(i => i.index === "NEPSE Index")?.currentValue ?? 0)}</span>

                <span className={`text-[10px] sm:text-base font-bold tabular-nums ${(() => {

                  const nepse = indices.data?.index?.find(i => i.index === "NEPSE Index");

                  return (nepse?.perChange ?? 0) >= 0 ? "text-up" : "text-down";

                })()}`}>

                  {(() => {

                    const nepse = indices.data?.index?.find(i => i.index === "NEPSE Index");

                    return nepse ? `${nepse.perChange >= 0 ? "+" : ""}${nepse.perChange.toFixed(2)}%` : "—";

                  })()}

                </span>

              </div>

              <div className="hidden items-center gap-3 text-xs md:flex">

                <div className="flex items-baseline gap-1">

                  <span className="text-muted font-medium">Turnover</span>

                  <span className="font-bold tabular-nums text-foreground">{marketStats.totalValue}</span>

                </div>

                <div className="hidden items-baseline gap-1 lg:flex">

                  <span className="text-muted font-medium">Volume</span>

                  <span className="font-bold tabular-nums text-foreground">{marketStats.totalVolume}</span>

                </div>

              </div>

            </div>

          </div>

          {/* Right: Search + Notification Bell */}

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1.5">

            {/* Divider keeps the market numbers separate from the actions */}

            <div className="mx-0.5 hidden h-6 w-px sm:block" style={{ background: "var(--border)" }} />

            {/* Search Button */}

            <StockSearchPopup />

            {/* Fullscreen toggle (hides browser URL bar) */}
            <IconBtn
              d="M8 3H5a2 2 0 00-2 2v3m18 0V5a2 2 0 00-2-2h-3m0 18h3a2 2 0 002-2v-3M3 16v3a2 2 0 002 2h3"
              size={16}
              onClick={() => {
                try {
                  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
                  else document.exitFullscreen?.();
                } catch { /* ignore */ }
              }}
              cls="hover:bg-surface-2 text-muted"
              label="Fullscreen"
            />

            {/* Notification Bell */}

            <NotificationBell />

            {/* Sign out: clears the session token and returns to login */}

            {auth.user && (

              <IconBtn

                d={icons.logout}

                size={16}

                onClick={() => void auth.logout()}

                cls="hover:bg-surface-2 text-muted"

                label="Sign out"

              />

            )}

          </div>

        </div>

      </div>

      {/* ── Navigation (second line) ──────────────────── */}

      <nav className="border-b" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>

        {/* Mobile: 3 grouped buttons (replaces the long nav list) */}

        <div className="md:hidden px-2 py-1">

          <div className="flex gap-1.5">

            {MOBILE_GROUPS.map((g) => {

              const groupActive = g.items.some((it) => (it.href === "/" ? pathname === "/" : pathname.startsWith(it.href)));

              const isOpen = openGroup === g.key;

              return (

                <button

                  key={g.key}

                  onClick={() => setOpenGroup(isOpen ? null : g.key)}

                  aria-expanded={isOpen}

                  className="flex flex-1 items-center justify-between gap-1 rounded-lg border px-2 py-1.5 text-[10.5px] font-semibold transition"

                  style={

                    isOpen || groupActive

                      ? { flex: "1 1 0", borderColor: "var(--primary)", background: "var(--primary)", color: "var(--text-inverse)" }

                      : { flex: "1 1 0", borderColor: "rgba(0,0,0,0.12)", background: "var(--surface)", color: "var(--fg)" }

                  }

                >

                  <span>{g.label}</span>

                  <span className="text-[9px] leading-none opacity-80" style={{ transform: isOpen ? "rotate(180deg)" : "none", transition: "transform 150ms" }}>▾</span>

                </button>

              );

            })}

          </div>

          {openGroup && (

            <div className="mt-1.5 flex flex-wrap gap-1 rounded-lg border p-1.5" style={{ borderColor: "var(--border)", background: "var(--surface-2)" }}>

              {MOBILE_GROUPS.find((g) => g.key === openGroup)?.items.map((item) => {

                const active = item.href === "/" ? pathname === "/" : !item.href.includes("#") && pathname.startsWith(item.href);

                return (

                  <Link

                    key={item.href}

                    href={item.href}

                    onClick={() => setOpenGroup(null)}

                    className="flex items-center gap-1.5 rounded-md px-2 py-2 text-[11px] font-semibold transition"

                    style={{ flex: "1 1 45%", ...(active ? { background: "var(--primary)", color: "var(--text-inverse)" } : { background: "var(--surface)", color: "var(--fg)" }) }}

                  >

                    <Icon d={item.icon} size={12} />

                    <span className="truncate">{item.label}</span>

                    {item.badge && (

                      <span className="ml-auto rounded border px-1 py-0.5 text-[7px] font-bold leading-none tracking-wider"

                        style={{ borderColor: "var(--warning)", color: active ? "var(--text-inverse)" : "var(--warning)" }}>

                        DEMO

                      </span>

                    )}

                  </Link>

                );

              })}

            </div>

          )}

        </div>

        {/* Desktop: full nav row */}

        <div className="hidden md:block mx-auto max-w-[1400px] px-2 sm:px-4 py-1">

          <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5">

            {NAV.map((item) => {

              const active = item.href === "/" ? pathname === "/" : !item.href.includes("#") && pathname.startsWith(item.href);

              return (

                <Link

                  key={item.href}

                  href={item.href}

                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] sm:text-[12px] font-medium transition whitespace-nowrap"

                  style={active ? { background: "var(--primary)", color: "var(--text-inverse)" } : { background: "transparent", color: "var(--muted)" }}

                >

                  <Icon d={item.icon} size={13} />

                  <span>{item.label}</span>

                  {item.href === "/paper-trading" ? (

                    <span className="rounded border px-1 py-0.5 text-[7px] font-bold uppercase leading-none tracking-wider"

                      style={{ borderColor: "var(--warning)", color: "var(--warning)" }}>

                      DEMO

                    </span>

                  ) : null}

                </Link>

              );

            })}

          </div>

        </div>

      </nav>

      {/* Live Ticker Bar: readable on small screens */}

      <div className="flex min-h-10 items-stretch overflow-hidden border-b border-border bg-surface-2">

        <div className="flex shrink-0 items-center gap-2 border-r border-border px-2.5 sm:gap-3 sm:px-3">

          <span className="hidden items-center gap-1.5 min-[420px]:flex">

            <span className={`h-2 w-2 rounded-full ${mkt.session === "open" ? "bg-up" : "bg-muted"}`} />

            <span className="text-[11px] font-bold text-foreground sm:text-xs">{mkt.session === "open" ? "OPEN" : "CLOSED"}</span>

          </span>

          <span className="flex items-center gap-1 text-[12px] tabular-nums sm:text-[13px]">

            <span className="font-medium text-muted">Adv</span>

            <span className="font-bold text-up">{live.data?.data?.filter(s => s.percentageChange > 0).length ?? 0}</span>

          </span>

          <span className="flex items-center gap-1 text-[12px] tabular-nums sm:text-[13px]">

            <span className="font-medium text-muted">Dec</span>

            <span className="font-bold text-down">{live.data?.data?.filter(s => s.percentageChange < 0).length ?? 0}</span>

          </span>

          <span className="hidden items-center gap-1 text-[12px] tabular-nums min-[420px]:flex sm:text-[13px]">

            <span className="font-medium text-muted">Unch</span>

            <span className="font-bold text-foreground">{live.data?.data?.filter(s => s.percentageChange === 0).length ?? 0}</span>

          </span>

        </div>

        <div className="relative min-w-0 flex-1 overflow-hidden">

          {ticks.length === 0 ? (

            <div className="flex h-10 items-center px-3 text-[12px] text-muted">Loading market...</div>

          ) : (

            <div className="ticker-scroll flex h-10 w-max items-center whitespace-nowrap">

              {[...ticks, ...ticks].map((t, i) => (

                <span key={i} className="inline-flex items-center gap-1.5 px-3 text-[13px] sm:px-4 sm:text-sm">

                  <span className="font-bold tracking-tight text-foreground">{t.s}</span>

                  <span className="font-semibold tabular-nums text-foreground">{t.v}</span>

                  <span className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[11px] font-bold tabular-nums sm:text-xs ${t.ch >= 0 ? "bg-up-bg text-up" : "bg-down-bg text-down"}`}>

                    {t.ch >= 0 ? "\u25b2" : "\u25bc"}{Math.abs(t.ch).toFixed(2)}

                  </span>

                  <span className="ml-2 h-4 w-px bg-border" />

                </span>

              ))}

            </div>

          )}

          <div className="pointer-events-none absolute inset-y-0 left-0 w-4 bg-gradient-to-r from-surface-2 to-transparent" />

          <div className="pointer-events-none absolute inset-y-0 right-0 w-4 bg-gradient-to-l from-surface-2 to-transparent" />

        </div>

        <div className="hidden shrink-0 items-center gap-1.5 border-l border-border px-3 md:flex">

          <Icon d={icons.clock} size={14} cls="text-muted" />

          <span className="text-xs font-semibold tabular-nums text-muted">{clock} NPT</span>

        </div>

      </div>

      {/* ── Toast Overlay ── */}

      <div className="fixed right-2 sm:right-4 top-16 sm:top-20 z-[999] flex flex-col gap-2 pointer-events-none max-w-[260px] sm:max-w-xs">

        {notif.toasts.slice(0, 3).map((t) => (

          <div

            key={t.id}

            className="pointer-events-auto flex gap-2 rounded-lg border border-border bg-surface px-3 py-2 shadow-lg animate-slide-in"

            style={{ animation: "slideIn 0.3s ease-out" }}

          >

            {/* Thumbnail for news */}

            {t.image ? (

              <div className="h-12 w-16 shrink-0 overflow-hidden rounded-md bg-surface-2">

                <img src={t.image} alt="" className="h-full w-full object-cover" onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />

              </div>

            ) : (

              <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full" style={{ background: t.type === "news" ? "var(--primary)" : t.type === "broker" ? "var(--warning)" : "var(--info)" }} />

            )}

            <div className="min-w-0 flex-1">

              <div className="text-xs font-bold text-foreground">{t.title}</div>

              <div className="text-[10px] text-muted line-clamp-1">{t.message}</div>

            </div>

            <button onClick={() => notif.dismiss(t.id)} className="text-muted hover:text-foreground shrink-0">

              <Icon d={icons.x} size={12} />

            </button>

          </div>

        ))}

      </div>

      {/* Ticker + toast animation styles */}

      <style jsx>{`

        .ticker-scroll {

          animation: tickerSlide 45s linear infinite;

        }

        .ticker-scroll:hover { animation-play-state: paused; }

        @media (max-width: 767px) {

          .ticker-scroll { animation-duration: 38s; }

        }

        @media (prefers-reduced-motion: reduce) {

          .ticker-scroll { animation: none; overflow-x: auto; }

        }

        @keyframes tickerSlide {

          0% {

            transform: translateX(0);

          }

          100% {

            transform: translateX(-50%);

          }

        }

        @keyframes slideIn {

          from {

            opacity: 0;

            transform: translateX(40px);

          }

          to {

            opacity: 1;

            transform: translateX(0);

          }

        }

        .no-scrollbar::-webkit-scrollbar { display: none; }

        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }

      `}</style>

    </header>

  );

}
