"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import NewHeader from "@/components/new-ui/layout/NewHeader";
import NewSidebar from "@/components/new-ui/layout/NewSidebar";

export default function NewUiLayout({ children }: { children: ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  return (
    <div className="min-h-screen bg-[#0a0e1a] text-[#d1d4dc]">
      <NewHeader onMenuToggle={() => setSidebarOpen((v) => !v)} />
      <div className="mx-auto flex max-w-[1400px]">
        <NewSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
        <main className="flex-1 min-w-0">{children}</main>
      </div>
    </div>
  );
}