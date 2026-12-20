export type PlanetKey =
  | "mercury"
  | "venus"
  | "earth"
  | "mars"
  | "jupiter"
  | "saturn"
  | "uranus"
  | "neptune"
  | "pluto";

export type CosmicPlanet = {
  key: PlanetKey;
  name: string;
  label: string;
  hint: string;
  href: string;
  accent: string;
};

/** Exactly nine Solar System objects mapped to existing ARTHAVED NEPSE sections. */
export const COSMIC_PLANETS: CosmicPlanet[] = [
  {
    key: "mercury",
    name: "MERCURY",
    label: "Engine (soon)",
    hint: "Mercury signal engine",
    href: "/mercury",
    accent: "#B9B3AA",
  },
  {
    key: "venus",
    name: "VENUS",
    label: "Engine (soon)",
    hint: "Venus SMC engine",
    href: "/venus",
    accent: "#F0C88A",
  },
  {
    key: "earth",
    name: "EARTH",
    label: "Engine",
    hint: "Paper trading, scanner, scan board, worker health",
    href: "/earth",
    accent: "#55DDF4",
  },
  {
    key: "mars",
    name: "MARS",
    label: "Market",
    hint: "Live prices, movers, market breadth",
    href: "/market",
    accent: "#E2724A",
  },
  {
    key: "jupiter",
    name: "JUPITER",
    label: "Fundamental",
    hint: "Company fundamentals, ratios, reports",
    href: "/fundamental",
    accent: "#F0B36A",
  },
  {
    key: "saturn",
    name: "SATURN",
    label: "Chart",
    hint: "NEPSE index and stock charts",
    href: "/chart?symbol=NEPSE%20INDEX",
    accent: "#D8C27A",
  },
  {
    key: "uranus",
    name: "URANUS",
    label: "Broker",
    hint: "Broker flow and holdings",
    href: "/broker-analysis",
    accent: "#8FE3F0",
  },
  {
    key: "neptune",
    name: "NEPTUNE",
    label: "Orders",
    hint: "Live order flow",
    href: "/orderflow",
    accent: "#5A86FF",
  },
  {
    key: "pluto",
    name: "PLUTO",
    label: "Profile",
    hint: "Account and settings",
    href: "/profile",
    accent: "#D9B99A",
  },
];
