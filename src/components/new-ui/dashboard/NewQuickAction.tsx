"use client";
import Link from "next/link";

type NewQuickActionProps = {
  icon: string;
  label: string;
  href: string;
};

export default function NewQuickAction({ icon, label, href }: NewQuickActionProps) {
  return (
    <Link href={href} className="flex flex-col items-center gap-1 p-2 rounded-lg border border-[#222a3a] bg-[#161e2b] text-center hover:border-[#00ff87] transition">
      <span className="text-lg">{icon}</span>
      <span className="text-[9px] font-semibold text-text-inverse">{label}</span>
    </Link>
  );
}