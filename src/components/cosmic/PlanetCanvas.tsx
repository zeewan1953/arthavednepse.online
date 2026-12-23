"use client";
import { memo } from "react";
import type { PlanetKey } from "./planets";

// Static planet artwork. The old component built a Three.js WebGL scene per
// planet (9 GPU contexts + 9 animation loops). That work is permanently gone:
// every planet is now one pre-optimised WebP image, so the dashboard paints
// fast, uses no GPU render loop, and never shifts layout.
const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");
const TEX = `${BASE_PATH}/cosmic/textures/lite/`;

type Art = { src: string; fallback: string };

const ART: Record<PlanetKey, Art> = {
  mercury: { src: TEX + "2k_mercury.webp", fallback: "#9a948c" },
  venus: { src: TEX + "2k_venus_atmosphere.webp", fallback: "#d9b77a" },
  earth: { src: TEX + "2k_earth_daymap.webp", fallback: "#1b4f9c" },
  mars: { src: TEX + "2k_mars.webp", fallback: "#b4532f" },
  jupiter: { src: TEX + "2k_jupiter.webp", fallback: "#c58b57" },
  saturn: { src: TEX + "2k_saturn.webp", fallback: "#d8c08a" },
  uranus: { src: TEX + "2k_uranus.webp", fallback: "#9ad8e0" },
  neptune: { src: TEX + "2k_neptune.webp", fallback: "#3556c9" },
  pluto: { src: TEX + "2k_pluto.webp", fallback: "#b89a7f" },
};

/**
 * Static replacement for the WebGL planet. The `motion` prop is accepted for
 * API compatibility and intentionally ignored: 3D animation cannot be
 * re-enabled by a caller, a media query or a viewport change.
 */
function PlanetCanvas({
  planet,
  className = "",
}: {
  planet: PlanetKey;
  className?: string;
  motion?: boolean;
}) {
  const art = ART[planet];
  return (
    <span
      className={className || undefined}
      style={{ position: "absolute", inset: 0, display: "block", overflow: "hidden", borderRadius: "50%", backgroundColor: art.fallback }}
      aria-hidden="true"
    >
      {/* width/height keep the intrinsic size known, so no layout shift. */}
      <img
        src={art.src}
        alt=""
        width={512}
        height={512}
        loading="lazy"
        decoding="async"
        draggable={false}
        style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "center", display: "block" }}
      />
    </span>
  );
}

// Props are primitives, so the 9 planets never re-render with market state.
export default memo(PlanetCanvas);
