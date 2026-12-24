export default function ChartLoading() {
  return (
    <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-white">
      <div className="h-9 w-9 animate-spin rounded-full border-2 border-[#DCE6F5] border-t-[#0866E8]" />
      <p className="mt-3 text-xs font-semibold text-[#526581]">Loading TradingView Advanced Chart…</p>
    </div>
  );
}
