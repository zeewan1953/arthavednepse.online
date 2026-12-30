import type { ReactNode } from "react";

export const metadata = {
  title: "Admin Panel | Arthaveda NEPSE",
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-[#0F172A] text-slate-100">
      {children}
    </div>
  );
}