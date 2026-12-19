"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import AppHeader from "@/components/AppHeader";
import NotificationWatcher from "@/components/NotificationWatcher";
import MobileBottomNav from "@/components/mobile/MobileBottomNav";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import CosmicRouteTheme from "@/components/cosmic/CosmicRouteTheme";

// Permanently disable pinch / double-tap / Ctrl+wheel zoom on every page.
function useDisableZoom() {
  useEffect(() => {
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
  }, []);
}

/** Public pages (login, signup) show no header, ticker or bottom nav. */
export default function AppShell({ children }: { children: React.ReactNode }) {
  useDisableZoom();
  const pathname = usePathname() ?? "/";
  const bare = pathname === "/login" || pathname === "/signup" || pathname === "/" || pathname === "/dashboard";

  if (bare) {
    return <main className="flex w-full flex-1 items-center justify-center px-3 py-6 sm:px-4">{children}</main>;
  }

  return (
    <>
      <CosmicRouteTheme />
      <ServiceWorkerRegister />
      <NotificationWatcher />
      <AppHeader />
      <main className="w-full flex-1 px-3 pt-2 pb-20 sm:px-4 sm:pt-3 sm:pb-4">{children}</main>
      <MobileBottomNav />
    </>
  );
}
