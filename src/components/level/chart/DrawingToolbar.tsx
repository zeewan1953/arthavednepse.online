"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import type { ChartSettings, DrawingTool } from "./types";

const GROUPS: Array<{ name: string; tools: DrawingTool[] }> = [
  { name: "Trend lines", tools: ["trend", "ray", "extended", "arrow", "infoLine", "angle"] },
  { name: "Horizontal and vertical", tools: ["hline", "hray", "vline", "cross"] },
  { name: "Channels", tools: ["channel", "pitchfork"] },
  { name: "Fibonacci", tools: ["fib", "fibExtension", "fibChannel"] },
  { name: "Fib projections", tools: ["fibFan", "fibTime"] },
  { name: "Shapes", tools: ["rect", "ellipse", "triangle"] },
  { name: "Text", tools: ["text", "priceLabel"] },
  { name: "Measure", tools: ["priceRange", "dateRange"] },
];

const TOOLS: Record<DrawingTool, { label: string; path: string }> = {
  cursor: { label: "Cross cursor", path: "M12 2v7m0 6v7M2 12h7m6 0h7" },
  trend: { label: "Trend line", path: "M5 19L19 5M3 17h4v4H3zM17 3h4v4h-4z" },
  ray: { label: "Ray", path: "M5 19L21 3M3 17h4v4H3z" },
  extended: { label: "Extended line", path: "M2 20L22 4M6 15l3 3m6-12 3 3" },
  hline: { label: "Horizontal line", path: "M2 12h20M12 10v4" },
  hray: { label: "Horizontal ray", path: "M4 12h18M2 10h4v4H2z" },
  vline: { label: "Vertical line", path: "M12 2v20m-2-10h4" },
  cross: { label: "Cross line", path: "M2 12h20M12 2v20" },
  arrow: { label: "Arrow", path: "M3 20L20 4M13 4h7v7" },
  infoLine: { label: "Info line", path: "M3 20L17 5M15 5h4v4M6 4a3 3 0 100 6 3 3 0 000-6zM6 6v2" },
  angle: { label: "Trend angle", path: "M3 19h18M3 19L19 5M9 19a6 6 0 00-1.5-4" },
  channel: { label: "Parallel channel", path: "M3 15L17 3M7 21L21 9M4 18L19 6" },
  pitchfork: { label: "Pitchfork", path: "M2 21L14 10M7 8l6 1 8-7M13 9l8 4 2-2" },
  fib: { label: "Fib retracement", path: "M3 4h18M3 8h14M3 12h18M3 17h14M3 21h18" },
  fibExtension: { label: "Trend-based Fib extension", path: "M2 20l6-9 5 3 7-10M10 5h11M14 9h7M14 17h7M14 21h7" },
  fibChannel: { label: "Fib channel", path: "M2 13L16 3M3 18L19 7M6 22L22 11M3 15L17 5" },
  fibTime: { label: "Fib time zone", path: "M3 3v18M7 3v18M11 3v18M17 3v18M22 3v18" },
  fibFan: { label: "Fib speed resistance fan", path: "M3 21L21 3M3 21l18-9M3 21h18M21 3v18" },
  rect: { label: "Rectangle", path: "M4 5h16v14H4z" },
  ellipse: { label: "Ellipse", path: "M3 12a9 7 0 1018 0 9 7 0 10-18 0z" },
  triangle: { label: "Triangle", path: "M3 20L12 4l9 16z" },
  text: { label: "Text", path: "M4 5h16M12 5v15M8 20h8" },
  priceLabel: { label: "Price label", path: "M3 12l5-6h13v12H8zM10 10h8M10 14h6" },
  priceRange: { label: "Price range", path: "M4 4h16M4 20h16M12 5v14M9 8l3-3 3 3M9 16l3 3 3-3" },
  dateRange: { label: "Date range", path: "M4 4v16M20 4v16M5 12h14M8 9l-3 3 3 3M16 9l3 3-3 3" },
};
const COLORS = ["#2962ff", "#e91e63", "#00a86b", "#ff9800", "#7e57c2", "#787b86"];

function ToolIcon({ tool }: { tool: DrawingTool }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={TOOLS[tool].path} />
  </svg>;
}

type Props = {
  tool: DrawingTool;
  onTool: (tool: DrawingTool) => void;
  settings: ChartSettings;
  onSettings: (patch: Partial<ChartSettings>) => void;
  color: string;
  onColor: (color: string) => void;
  width: number;
  onWidth: (width: number) => void;
  stay: boolean;
  onStay: (stay: boolean) => void;
  hasDrawings: boolean;
  onDelete: () => void;
};

export default function DrawingToolbar({ tool, onTool, settings, onSettings, color, onColor, width, onWidth,
  stay, onStay, hasDrawings, onDelete }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const [last, setLast] = useState<Record<string, DrawingTool>>({});
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const popup = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLButtonElement | null>(null);
  const close = () => setOpen(null);

  const show = (name: string, el: HTMLButtonElement) => {
    if (open === name) { close(); return; }
    anchor.current = el;
    const r = el.getBoundingClientRect();
    setPosition({ left: Math.min(r.right + 5, Math.max(8, window.innerWidth - 230)),
      top: Math.max(8, Math.min(r.top, window.innerHeight - 310)) });
    setOpen(name);
  };
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const n = e.target as Node;
      if (!popup.current?.contains(n) && !anchor.current?.parentElement?.contains(n)) setOpen(null);
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(null); anchor.current?.focus(); } };
    const resize = () => setOpen(null);
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", resize);
    return () => { document.removeEventListener("pointerdown", down); document.removeEventListener("keydown", key); window.removeEventListener("resize", resize); };
  }, [open]);
  const choose = (t: DrawingTool, group?: string) => {
    if (group) setLast(old => ({ ...old, [group]: t }));
    onTool(t); close();
  };
  const disabled = settings.lockDrawings || !settings.showDrawings;
  const group = GROUPS.find(g => g.name === open);
  const action = (name: string, icon: string, active: boolean, fn: () => void, off = false) =>
    <button type="button" className={"drawing-action" + (active ? " active" : "")} title={name}
      aria-label={name} aria-pressed={active} onClick={fn} disabled={off}><Icon name={icon} size={19} /></button>;
  return <div className="drawing-toolbar" aria-label="Drawing tools">
    <div className="drawing-toolbar-scroll">
      <button type="button" className={"drawing-action" + (tool === "cursor" ? " active" : "")}
        title="Cross cursor" aria-label="Cross cursor" aria-pressed={tool === "cursor"} onClick={() => choose("cursor")}>
        <ToolIcon tool="cursor" />
      </button>
      <div className="drawing-divider" />
      {GROUPS.map(g => {
        const current = last[g.name] ?? g.tools[0];
        const active = g.tools.includes(tool);
        return <div className="drawing-group" key={g.name}>
          <button type="button" className={"drawing-action" + (active ? " active" : "")}
            title={TOOLS[current].label} aria-label={TOOLS[current].label} aria-pressed={active}
            disabled={disabled} onClick={() => choose(current, g.name)}><ToolIcon tool={current} /></button>
          {g.tools.length > 1 && <button type="button" className="drawing-expand"
            title={g.name + " tools"} aria-label={g.name + " tools"} aria-expanded={open === g.name}
            disabled={disabled} onClick={e => show(g.name, e.currentTarget)}><span /></button>}
        </div>;
      })}
      <div className="drawing-divider" />
      {action("Magnet mode", "target", settings.crosshairMode === "magnet", () =>
        onSettings({ crosshairMode: settings.crosshairMode === "magnet" ? "normal" : "magnet" }))}
      {action("Stay in drawing mode", "edit", stay, () => onStay(!stay))}
      {action("Lock drawings", settings.lockDrawings ? "lock" : "unlock", settings.lockDrawings, () => {
        onSettings({ lockDrawings: !settings.lockDrawings }); choose("cursor");
      })}
      {action(settings.showDrawings ? "Hide drawings" : "Show drawings", settings.showDrawings ? "eye" : "eyeOff", !settings.showDrawings, () => {
        onSettings({ showDrawings: !settings.showDrawings }); choose("cursor");
      })}
      <div className="drawing-divider" />
      <button type="button" className="drawing-action" title="Drawing style" aria-label="Drawing style"
        aria-expanded={open === "style"} onClick={e => show("style", e.currentTarget)}><Icon name="palette" size={19} /></button>
      <button type="button" className="drawing-action" title="Remove drawings" aria-label="Remove drawings"
        aria-expanded={open === "remove"} disabled={!hasDrawings || settings.lockDrawings}
        onClick={e => show("remove", e.currentTarget)}><Icon name="trash" size={19} /></button>
    </div>
    {open && <div ref={popup} className="drawing-popup" style={position} role="dialog" aria-label={group?.name ?? open}>
      {group ? <>
        <div className="drawing-popup-heading">{group.name}</div>
        {group.tools.map(t => <button type="button" key={t} className={"drawing-menu-row" + (t === tool ? " selected" : "")}
          onClick={() => choose(t, group.name)}><ToolIcon tool={t} />{TOOLS[t].label}</button>)}
      </> : open === "style" ? <>
        <div className="drawing-popup-heading">Drawing style</div>
        <div className="drawing-swatch-row">{COLORS.map(c => <button key={c} type="button"
          aria-label={"Color " + c} aria-pressed={color === c} onClick={() => onColor(c)}
          className={color === c ? "selected" : ""} style={{ background: c }} />)}
          <input type="color" aria-label="Custom drawing color" value={color} onChange={e => onColor(e.target.value)} />
        </div>
        <div className="drawing-width-row">{[1, 2, 3].map(w => <button key={w} type="button"
          className={width === w ? "selected" : ""} onClick={() => onWidth(w)}>{w}px</button>)}</div>
        <button type="button" className="drawing-menu-row" onClick={close}><Icon name="check" />Done</button>
      </> : <>
        <div className="drawing-popup-heading">Remove</div>
        <button type="button" className="drawing-menu-row" onClick={() => { onDelete(); choose("cursor"); }}>
          <Icon name="trash" /> Remove all drawings
        </button>
      </>}
    </div>}
  </div>;
}
