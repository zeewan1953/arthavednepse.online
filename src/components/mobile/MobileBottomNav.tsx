"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const Icon = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

const icons = {
  dashboard: "M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6",
  market: "M13 10V3L4 14h7v7l3-3-6-6M17 9l-3 3m0 0l-3 3m3-3h3m-3 0v3",
  broker: "M17 20h5v-2a3 3 0 00-5.356-1.331m0 0a3 3 0 01-1.826-3.42M17 20h5v-2a3 3 0 00-5.356-1.331m0 0a3 3 0 01-1.826-3.42M12 14l4-4m0 0l-4-4m4 4H16m-4 0v4m4-4v4",
  portfolio: "M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2m2 2h6a2 2 0 012 2v6a2 2 0 01-2 2H7a2 2 0 01-2-2V7m2 2h6m-6 0v6",
  connect: "M12 2a10 10 0 100 20 10 10 0 000-20zm0 4a3 3 0 110 6 3 3 0 010-6zm0 14a7 7 0 01-5-2.1 5 5 0 0110 0A7 7 0 0112 20z",
  more: "M4 6h16M4 12h16M4 18h16",
};

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: icons.dashboard },
  { href: "/market", label: "Market", icon: icons.market },
  { href: "/broker-analysis", label: "Broker", icon: icons.broker },
  { href: "/chat-room", label: "Chat Room", icon: icons.connect },
  { href: "/profile", label: "Profile", icon: icons.more },
];

export default function MobileBottomNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Mobile"
      className="fixed bottom-0 left-0 right-0 z-50 flex flex-row items-center justify-around border-t bg-white shadow-lg"
      style={{ borderColor: "var(--border)", paddingBottom: "env(safe-area-inset-bottom, 0px)", minHeight: "58px" }}
    >
      {NAV_ITEMS.map((item) => {
        const active = pathname === item.href || pathname.startsWith(item.href + "/");
        return (
          <Link
            key={item.href}
            href={item.href}
            prefetch={true}
            scroll={false}
            aria-current={active ? "page" : undefined}
            className="relative flex flex-1 flex-col items-center justify-center gap-0.5 py-2 active:opacity-70"
            style={{ color: active ? "var(--blue-600)" : "var(--text-secondary)", WebkitTapHighlightColor: "transparent", touchAction: "manipulation" }}
          >
            {active ? (
              <span aria-hidden="true" className="absolute top-0 h-[3px] w-9 rounded-full" style={{ background: "var(--blue-600)" }} />
            ) : null}
            <Icon d={item.icon} size={18} />
            <span className="truncate text-center text-[10px] font-semibold leading-none">
              {item.label}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
