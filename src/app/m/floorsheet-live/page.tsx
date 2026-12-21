"use client";
import FloorsheetLiveToday from "@/components/floorsheet/FloorsheetLiveToday";
import MobileLayout from "@/components/mobile/MobileLayout";

export default function MobileFloorsheetLivePage() {
  return (
    <MobileLayout>
      <FloorsheetLiveToday compact />
    </MobileLayout>
  );
}
