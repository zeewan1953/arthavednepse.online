"use client";

import TmsPanel from "@/components/paper/TmsPanel";
import MySharePanel from "@/components/paper/MySharePanel";

/**
 * NEPTUNE · Orders.
 *
 * This planet is the login desk: TMS (broker trade management) in one panel
 * and My Share (MeroShare) in the other. The old order-flow data is no longer
 * shown here.
 */
export default function OrderFlowPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-5">
      <div className="mb-4">
        <p className="text-[10px] font-bold tracking-widest text-cyan-400">NEPTUNE</p>
        <h1 className="text-xl font-bold text-foreground">Orders</h1>
        <p className="mt-0.5 text-xs text-muted">Broker TMS and MeroShare login, in one place.</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <TmsPanel />
        <MySharePanel />
      </div>
    </div>
  );
}
