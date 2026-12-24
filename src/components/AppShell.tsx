"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import AppHeader, { AppSidebar, useMarketClock } from "@/components/AppHeader";
import NotificationWatcher from "@/components/NotificationWatcher";
import PushSubscriber from "@/components/PushSubscriber";
import MobileBottomNav from "@/components/mobile/MobileBottomNav";
import CosmicRouteTheme from "@/components/cosmic/CosmicRouteTheme";

// Permanently disable pinch / double-tap / Ctrl+wheel zoom on every page except /chart.
function useDisableZoom(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const prevent = (e: Event) => e.preventDefault();
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) e.preventDefault();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "+" || e.key === "-" || e.key === "=" || e.key === "0")) {
        e.preventDefault();
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches && e.touches.length > 1) e.preventDefault();
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("gesturestart", prevent as EventListener, { passive: false } as AddEventListenerOptions);
    window.addEventListener("gesturechange", prevent as EventListener, { passive: false } as AddEventListenerOptions);
    window.addEventListener("gestureend", prevent as EventListener, { passive: false } as AddEventListenerOptions);
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("gesturestart", prevent as EventListener);
      window.removeEventListener("gesturechange", prevent as EventListener);
      window.removeEventListener("gestureend", prevent as EventListener);
    };
  }, [enabled]);
}

/** Public auth pages show no sidebar/header; /chart keeps its full-screen licensed Advanced Chart untouched. */
export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "/";
  useDisableZoom(pathname !== "/chart");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const clock = useMarketClock();

  const bare = pathname === "/login" || pathname === "/signup";

  if (pathname === "/chart") return <>{children}</>;

  if (bare) {
    return (
      <>
        <CosmicRouteTheme />
        <main className="flex w-full flex-1 items-center justify-center bg-[#F5F8FD] px-3 py-6 sm:px-4">
          {children}
        </main>
      </>
    );
  }

  return (
    <div className="flex min-h-screen w-full" style={{ background: "var(--canvas)" }}>
      <CosmicRouteTheme />
      <NotificationWatcher />
      <PushSubscriber />

      <AppSidebar
        collapsed={sidebarCollapsed}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        marketSession={clock.session}
        clockTime={clock.time}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-x-clip">
        <AppHeader
          clock={clock}
          onToggleSidebar={() => setSidebarCollapsed((c) => !c)}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
        />
        <main className="w-full min-w-0 flex-1 px-2.5 py-3 pb-24 sm:px-5 sm:py-4 md:pb-6">
          {children}
        </main>
      </div>

      <MobileBottomNav />
    </div>
  );
}
