"use client";

type NewMiniStatProps = {
  label: string;
  value: number;
  color: string;
};

export default function NewMiniStat({ label, value, color }: NewMiniStatProps) {
  return (
    <div className="text-center">
      <div className={`text-xs font-bold ${color}`}>{value}</div>
      <div className="text-[9px] text-[#64748b]">{label}</div>
    </div>
  );
}