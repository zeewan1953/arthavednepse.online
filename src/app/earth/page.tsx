import EngineWorkspace from "@/components/engines/EngineWorkspace";
import EarthUniversePanel from "@/components/cosmic/EarthUniversePanel";

export default function Page() {
  return (
    <div className="min-h-screen bg-slate-950">
      <EngineWorkspace view="EARTH" />
      <div className="mx-auto max-w-7xl px-3 pb-8 sm:px-6">
        <EarthUniversePanel />
      </div>
    </div>
  );
}
