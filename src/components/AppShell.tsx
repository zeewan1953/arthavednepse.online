"use client";
import { usePathname } from "next/navigation";
import AppHeader from "@/components/AppHeader";
import NotificationWatcher from "@/components/NotificationWatcher";
import MobileBottomNav from "@/components/mobile/MobileBottomNav";

/** Public pages (login, signup) show no header, ticker or bottom nav. */
export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "/";
  const bare = pathname === "/login" || pathname === "/signup";

  if (bare) {
    return <main className="flex w-full flex-1 items-center justify-center px-3 py-6 sm:px-4">{children}</main>;
  }

  return (
    <>
      <NotificationWatcher />
      <AppHeader />
      <main className="w-full flex-1 px-3 pt-2 pb-3 sm:px-4 sm:pt-3 sm:pb-4">{children}</main>
      <MobileBottomNav />
    </>
  );
}
