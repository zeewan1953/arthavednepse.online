import EngineWorkspace from "@/components/engines/EngineWorkspace";
import VenusUniversePanel from "@/components/cosmic/VenusUniversePanel";

export default function Page() {
  return (
    <div className="min-h-screen bg-slate-950">
      <EngineWorkspace view="VENUS" />
      <div className="mx-auto max-w-7xl px-3 pb-8 sm:px-6">
        <VenusUniversePanel />
      </div>
    </div>
  );
}
