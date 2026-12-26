"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import { Dropdown } from "./ui";

export type ChartRange = "5y" | "1y" | "6m" | "3m" | "1m" | "5d" | "1d";

const RANGES: ChartRange[] = ["5y", "1y", "6m", "3m", "1m", "5d", "1d"];
type NavMenu = "modes" | "scanners" | "signals";
const NAV: Record<NavMenu, Array<{ label: string; href: string }>> = {
  modes: [
    { label: "Main chart", href: "/chart" },
    { label: "Advanced Chart", href: "/chart" },
    { label: "Level Trading", href: "/level-trading" },
    { label: "Probability Watchlist", href: "/probability" },
    { label: "Relative strength", href: "/relative-strength" },
    { label: "Order Flow", href: "/orderflow" },
    { label: "Trade Strategy", href: "/trade-plan" },
    { label: "Compare symbols", href: "/compare" },
    { label: "Market breadth", href: "/market" },
    { label: "Floorsheet", href: "/floorsheet" },
    { label: "Paper trading", href: "/paper-trading" },
  ],
  scanners: [
    { label: "Market scanner", href: "/scanner" },
    { label: "Breakout scanner", href: "/breakout" },
    { label: "Accumulation", href: "/accumulation" },
  ],
  signals: [
    { label: "Trade signals", href: "/signals" },
    { label: "Mercury engine", href: "/mercury" },
    { label: "Venus engine", href: "/venus" },
    { label: "Earth engine", href: "/earth" },
  ],
};

function NepalClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const update = () => setNow(new Date());
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, []);
  return <span className="chart-clock" title="Nepal time">
    {now ? new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kathmandu", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(now) : "—"} (UTC+5:45)
  </span>;
}

export default function ChartBottomBar({ onRange, onGoTo, onWorkspace, onScale, scaleMode, autoScale, onAutoScale }: {
  onRange: (range: ChartRange) => Promise<boolean>;
  onGoTo: () => void;
  onWorkspace: () => void;
  onScale: (mode: "auto" | "percent" | "log") => void;
  scaleMode: string;
  autoScale: boolean;
  onAutoScale: () => void;
}) {
  const [activeRange, setActiveRange] = useState<ChartRange | null>(null);
  const [menu, setMenu] = useState<NavMenu | null>(null);
  const [message, setMessage] = useState("");
  const modes = useRef<HTMLButtonElement>(null);
  const scanners = useRef<HTMLButtonElement>(null);
  const signals = useRef<HTMLButtonElement>(null);
  const refs = { modes, scanners, signals };
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 2500);
    return () => clearTimeout(timer);
  }, [message]);
  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setMessage("Chart link copied");
    } catch {
      setMessage("Unable to copy the chart link");
    }
  };
  const navButton = (id: NavMenu, label: string) => <button ref={refs[id]} type="button"
    aria-expanded={menu === id} onClick={() => setMenu(menu === id ? null : id)}>
    {label}<Icon name="chevronDown" size={13} />
  </button>;
  return <>
    <div className="chart-range-bar" aria-label="Chart range and scale">
      <div className="chart-range-options">
        {RANGES.map(range => <button type="button" key={range} className={activeRange === range ? "selected" : ""}
          onClick={async () => {
            if (await onRange(range)) setActiveRange(range);
            else setMessage("Price history is unavailable for this range");
          }}>{range}</button>)}
        <button type="button" title="Go to date" aria-label="Go to date" onClick={onGoTo}><Icon name="calendar" size={16} /></button>
      </div>
      <div className="chart-scale-options">
        <NepalClock />
        <button type="button" title="Percentage scale" className={scaleMode === "percent" ? "selected" : ""} onClick={() => onScale(scaleMode === "percent" ? "auto" : "percent")}>%</button>
        <button type="button" title="Logarithmic scale" className={scaleMode === "log" ? "selected" : ""} onClick={() => onScale(scaleMode === "log" ? "auto" : "log")}>log</button>
        <button type="button" title="Auto scale" className={autoScale ? "selected" : ""} onClick={onAutoScale}>auto</button>
      </div>
    </div>
    <nav className="chart-bottom-nav" aria-label="Chart navigation">
      {navButton("modes", "Chart modes")}
      {navButton("scanners", "Scanners")}
      {navButton("signals", "Trade signals")}
      <a href="/algo">My algorithms</a>
      <a href="/portfolio">Portfolios</a>
      <button type="button" onClick={onWorkspace}>Workspace</button>
      <button type="button" onClick={share}><Icon name="share" size={15} /> Share</button>
      <a className="chart-paper-link" href="/paper-trading"><Icon name="wallet" size={15} /> Paper trade</a>
    </nav>
    {(["modes", "scanners", "signals"] as const).map(id => <Dropdown key={id} open={menu === id}
      onClose={() => setMenu(null)} anchorRef={refs[id]} width={250} ariaLabel={id}>
      <div className="chart-nav-menu">
        {NAV[id].map(item => <a key={item.href} href={item.href} onClick={() => setMenu(null)}>{item.label}</a>)}
      </div>
    </Dropdown>)}
    {message && <div className="chart-toast" role="status">{message}</div>}
  </>;
}
