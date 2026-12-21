"use client";
import MobileHeader from "./MobileHeader";
import MobileBottomNav from "./MobileBottomNav";
import MobileTicker from "./MobileTicker";

interface MobileLayoutProps {
  children: React.ReactNode;
}

export default function MobileLayout({ children }: MobileLayoutProps) {
  return (
    <div className="min-h-screen flex flex-col bg-background">
      {/* Header */}
      <MobileHeader />

      {/* Ticker */}
      <MobileTicker />

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto px-3 pb-24 pt-2 sm:pb-24">
        {children}
      </main>

      {/* Bottom Navigation */}
      <MobileBottomNav />
    </div>
  );
}