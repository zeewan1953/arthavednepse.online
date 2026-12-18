export type PlanetKey = "earth" | "jupiter" | "saturn" | "mars";

export type CosmicPlanet = {
  key: PlanetKey;
  name: string;
  label: string;
  hint: string;
  href: string;
  accent: string;
};

/** Four main planets mapped to existing ARTHAVED NEPSE sections. */
export const COSMIC_PLANETS: CosmicPlanet[] = [
  {
    key: "earth",
    name: "EARTH",
    label: "Live Market",
    hint: "Live prices, movers and market breadth",
    href: "/market",
    accent: "#55DDF4",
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
    key: "mars",
    name: "MARS",
    label: "AI Insights",
    hint: "AI stock analysis and signals",
    href: "/ai-analysis",
    accent: "#E2724A",
  },
];
