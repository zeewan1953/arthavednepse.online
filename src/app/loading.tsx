export default function GlobalLoading() {
  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-4 animate-pulse" aria-busy="true" aria-label="Loading page">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="ref-card h-[94px] p-4">
            <div className="h-3 w-24 rounded bg-[#EAF2FF]" />
            <div className="mt-3 h-6 w-32 rounded bg-[#DCE6F5]" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="ref-card h-[300px] p-4 lg:col-span-8">
          <div className="h-4 w-40 rounded bg-[#EAF2FF]" />
          <div className="mt-4 h-[220px] rounded bg-[#F4F8FF]" />
        </div>
        <div className="ref-card h-[300px] p-4 lg:col-span-4">
          <div className="h-4 w-32 rounded bg-[#EAF2FF]" />
          <div className="mt-4 space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-7 rounded bg-[#F4F8FF]" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
