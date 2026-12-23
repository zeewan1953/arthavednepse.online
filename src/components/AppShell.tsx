"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import AppHeader from "@/components/AppHeader";
import NotificationWatcher from "@/components/NotificationWatcher";
import PushSubscriber from "@/components/PushSubscriber";
import MobileBottomNav from "@/components/mobile/MobileBottomNav";
import CosmicRouteTheme from "@/components/cosmic/CosmicRouteTheme";

// Permanently disable pinch / double-tap / Ctrl+wheel zoom on every page.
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
    // Safari gesture events
    window.addEventListener("gesturestart", prevent as EventListener, { passive: false } as any);
    window.addEventListener("gesturechange", prevent as EventListener, { passive: false } as any);
    window.addEventListener("gestureend", prevent as EventListener, { passive: false } as any);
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

/** Public pages (login, signup) show no header, ticker or bottom nav. */
export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "/";
  useDisableZoom(pathname !== "/chart");
  const bare = pathname === "/login" || pathname === "/signup" || pathname === "/" || pathname === "/dashboard";

  if (pathname === "/chart") return <>{children}</>;

  const watermark = <span className="brand-watermark" aria-hidden="true"><img src="/arthaved-nepse-market-logo.webp" alt="" /></span>;
  if (bare) {
    return (
      <>
        {watermark}
        <main className="flex w-full flex-1 items-center justify-center px-3 pt-6 pb-24 sm:px-4 sm:pb-6">{children}</main>
        {/* Phones keep a way to move between pages on these pages too. */}
        <MobileBottomNav />
      </>
    );
  }

  return (
    <>
      {watermark}
      <CosmicRouteTheme />
      <NotificationWatcher />
      <PushSubscriber />
      <AppHeader />
      <main className="w-full flex-1 px-3 pt-2 pb-20 sm:px-4 sm:pt-3 sm:pb-4">{children}</main>
      <MobileBottomNav />
    </>
  );
}
