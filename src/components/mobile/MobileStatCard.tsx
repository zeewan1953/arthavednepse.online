"use client";

interface MobileStatCardProps {
  label: string;
  value: string;
  sub?: string;
  tone?: "up" | "down" | "neutral" | "gold";
  icon?: string;
}

const Icon = ({ d, size = 14, cls = "" }: { d: string; size?: number; cls?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={cls}>
    <path d={d} />
  </svg>
);

const toneColors: Record<string, string> = {
  up: "text-up bg-up-bg",
  down: "text-down bg-down-bg",
  neutral: "text-foreground bg-surface-2",
  gold: "text-gold bg-gold-bg",
};

export default function MobileStatCard({ label, value, sub, tone = "neutral", icon }: MobileStatCardProps) {
  return (
    <div className="rounded-lg border border-border bg-surface p-3 shadow-sm">
      <div className="flex items-center justify-between mb-2">
        <div className="text-[9px] font-semibold uppercase tracking-wider text-muted">{label}</div>
        {icon && (
          <div className={`rounded-full p-1 ${toneColors[tone]}`}>
            <Icon d={icon} size={12} cls="text-[8px]" />
          </div>
        )}
      </div>
      <div className="text-lg font-bold tabular-nums text-foreground">{value}</div>
      {sub && <div className="text-[9px] text-muted mt-0.5">{sub}</div>}
    </div>
  );
}