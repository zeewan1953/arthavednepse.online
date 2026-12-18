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
    label: "Breakout Scanner",
    hint: "Breakout0 stock scanner",
    href: "/breakout",
    accent: "#B9B3AA",
  },
  {
    key: "venus",
    name: "VENUS",
    label: "Level Trading",
    hint: "Support, resistance and level plans",
    href: "/level-trading",
    accent: "#F0C88A",
  },
  {
    key: "earth",
    name: "EARTH",
    label: "Live Market",
    hint: "Live prices, movers and market breadth",
    href: "/market",
    accent: "#55DDF4",
  },
  {
    key: "mars",
    name: "MARS",
    label: "AI Insights",
    hint: "AI stock analysis and signals",
    href: "/ai-analysis",
    accent: "#E2724A",
  },
  {
    key: "jupiter",
    name: "JUPITER",
    label: "Technical Charts",
    hint: "NEPSE index and stock charts",
    href: "/chart?symbol=NEPSE%20INDEX",
    accent: "#F0B36A",
  },
  {
    key: "saturn",
    name: "SATURN",
    label: "Broker Analysis",
    hint: "Broker flow and holdings",
    href: "/broker-analysis",
    accent: "#D8C27A",
  },
  {
    key: "uranus",
    name: "URANUS",
    label: "Probability",
    hint: "Probability watchlist",
    href: "/probability",
    accent: "#8FE3F0",
  },
  {
    key: "neptune",
    name: "NEPTUNE",
    label: "Order Flow",
    hint: "Live order flow",
    href: "/orderflow",
    accent: "#5A86FF",
  },
  {
    key: "pluto",
    name: "PLUTO",
    label: "Portfolio",
    hint: "Holdings and portfolio tracking",
    href: "/portfolio",
    accent: "#D9B99A",
  },
];
