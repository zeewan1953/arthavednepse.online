"use client";
import Link from "next/link";

const NAV = [
  { href: "/new-ui/dashboard", label: "Dashboard", icon: "📊" },
  { href: "/new-ui/market", label: "Live Market", icon: "📈" },
  { href: "/new-ui/chart", label: "Chart", icon: "🕯️" },
  { href: "/new-ui/stocks", label: "Stocks", icon: "🔍" },
  { href: "/new-ui/broker-analysis", label: "Broker Analysis", icon: "🏢" },
  { href: "/new-ui/floorsheet", label: "Floorsheet", icon: "📋" },
  { href: "/new-ui/portfolio", label: "Portfolio", icon: "💼" },
  { href: "/new-ui/watchlist", label: "Watchlist", icon: "⭐" },
  { href: "/new-ui/signals", label: "Signals", icon: "📡" },
  { href: "/new-ui/news", label: "News", icon: "📰" },
  { href: "/new-ui/alerts", label: "Alerts", icon: "🔔" },
  { href: "/new-ui/settings", label: "Settings", icon: "⚙️" },
];

type NewSidebarProps = { open?: boolean; onClose?: () => void };

export default function NewSidebar({ open = false, onClose }: NewSidebarProps = {}) {
  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-30 bg-black/60 md:hidden"
          onClick={() => onClose?.()}
        />
      )}
      <aside
        className={
          "w-64 flex-none shrink-0 border-r border-[#1a2536] bg-[#0a0e1a] " +
          (open ? "fixed z-40 top-0 left-0 h-full md:static md:z-auto" : "hidden md:block")
        }
      >
        <nav className="space-y-0.5 px-2 py-4">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => onClose?.()}
              className="flex items-center gap-3 px-3 py-2.5 rounded-xl transition-colors duration-200 hover:bg-[#161e2b]/50 hover:text-[#00ff87] active:bg-[#00ff87]/10 active:text-[#00ff87]"
            >
              <span className="w-7 h-7 rounded bg-[#0f172a] border border-[#1a2536] flex items-center justify-center text-xs">
                {item.icon}
              </span>
              <span className="text-xs font-semibold leading-none">{item.label}</span>
            </Link>
          ))}
        </nav>
      </aside>
    </>
  );
}