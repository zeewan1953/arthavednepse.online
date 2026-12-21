"use client";

import type { PointerEvent } from "react";
import { extendLine, parallelEdge, FIB_DEFAULTS, type Point } from "./drawing-geometry";
import type { Drawing } from "./types";

type Props = {
  drawing: Drawing;
  a: Point;
  b: Point | null;
  c: Point | null;
  extent: number;
  plotWidth: number;
  project: (time: number, price: number) => Point | null;
  selected: boolean;
  onDown: (e: PointerEvent<SVGGElement>) => void;
  onMove: (e: PointerEvent<SVGGElement>) => void;
  onUp: (e: PointerEvent<SVGGElement>) => void;
};

export default function DrawingHitTarget({ drawing: d, a, b, c, extent, plotWidth, project, selected, onDown, onMove, onUp }: Props) {
  const stroke = { stroke: "transparent", strokeWidth: 14, fill: "none", pointerEvents: "stroke" as const };
  let hit: React.ReactNode = null;
  if (d.tool === "hline") hit = <line x1={0} x2="100%" y1={a.y} y2={a.y} {...stroke} />;
  else if (d.tool === "hray") hit = <line x1={a.x} x2="100%" y1={a.y} y2={a.y} {...stroke} />;
  else if (d.tool === "priceLabel") hit = <rect x={a.x} y={a.y-12} width={72} height={24}
    fill="transparent" pointerEvents="all" />;
  else if (d.tool === "vline") hit = <line x1={a.x} x2={a.x} y1={0} y2="100%" {...stroke} />;
  else if (d.tool === "cross") hit = <><line x1={0} x2="100%" y1={a.y} y2={a.y} {...stroke} />
    <line x1={a.x} x2={a.x} y1={0} y2="100%" {...stroke} /></>;
  else if (d.tool === "text") hit = <rect x={a.x} y={a.y-16} width={Math.max(18, (d.text?.length ?? 0)*8)} height={21}
    fill="transparent" pointerEvents="all" />;
  else if (b && ["trend", "ray", "extended", "arrow", "infoLine", "angle"].includes(d.tool)) {
    const [from, to] = ["ray", "extended"].includes(d.tool) ? extendLine(a, b, extent, d.tool === "extended") : [a, b];
    hit = <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} {...stroke} />;
  } else if (b && d.tool === "channel") {
    const [c1, c2] = c ? parallelEdge(a, b, c) : [a, b];
    hit = <><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} {...stroke} />
      {c && <line x1={c1.x} y1={c1.y} x2={c2.x} y2={c2.y} {...stroke} />}</>;
  } else if (b && d.tool === "ellipse") hit = <ellipse cx={(a.x+b.x)/2} cy={(a.y+b.y)/2}
    rx={Math.abs(b.x-a.x)/2} ry={Math.abs(b.y-a.y)/2} {...stroke} />;
  else if (b && d.tool === "triangle" && c) hit = <polygon
    points={`${a.x},${a.y} ${b.x},${b.y} ${c.x},${c.y}`} fill="transparent" stroke="transparent"
    strokeWidth={8} pointerEvents="all" />;
  else if (b && d.tool === "fib") hit = <>{(d.levels ?? FIB_DEFAULTS.fib).map(n => {
    const price = d.reverse === false ? (d.p2 ?? d.p1)+(d.p1-(d.p2 ?? d.p1))*n : d.p1+((d.p2 ?? d.p1)-d.p1)*n;
    const y = project(d.t1, price)?.y ?? a.y+(b.y-a.y)*n;
    return <line key={n} x1={d.extendLeft ? 0 : Math.min(a.x,b.x)} x2={d.extendRight ? plotWidth : Math.max(a.x,b.x)}
      y1={y} y2={y} {...stroke} />;
  })}</>;
  else if (b && c && d.tool === "fibExtension" && d.t3 != null && d.p3 != null) hit = <>{(d.levels ?? FIB_DEFAULTS.fibExtension).map(n => {
    const y = project(d.t3!, d.p3!+((d.p2 ?? d.p1)-d.p1)*n)?.y;
    return y == null ? null : <line key={n} x1={d.extendLeft ? 0 : c.x} x2={plotWidth} y1={y} y2={y} {...stroke} />;
  })}</>;
  else if (b && c && d.tool === "fibChannel") {
    const [edge] = parallelEdge(a,b,c);
    hit = <>{(d.levels ?? FIB_DEFAULTS.fibChannel).map(n => {
      const x = (edge.x-a.x)*n, y = (edge.y-a.y)*n;
      return <line key={n} x1={a.x+x} y1={a.y+y} x2={b.x+x} y2={b.y+y} {...stroke} />;
    })}</>;
  }
  else if (b && d.tool === "fibTime") hit = <>{(d.levels ?? FIB_DEFAULTS.fibTime).map(n =>
    <line key={n} x1={a.x+(b.x-a.x)*n} x2={a.x+(b.x-a.x)*n} y1={0} y2="100%" {...stroke} />)}</>;
  else if (b && d.tool === "fibFan") hit = <>{(d.levels ?? FIB_DEFAULTS.fibFan).map(n => {
    const [, end] = extendLine(a, {x:b.x, y:a.y+(b.y-a.y)*n}, extent, false);
    return <line key={n} x1={a.x} y1={a.y} x2={end.x} y2={end.y} {...stroke} />;
  })}</>;
  else if (b && ["rect", "fibChannel", "fibExtension", "pitchfork", "triangle", "priceRange", "dateRange"].includes(d.tool)) hit = <rect x={Math.min(a.x,b.x,c?.x ?? a.x)} y={Math.min(a.y,b.y,c?.y ?? a.y)}
    width={Math.max(14,Math.max(a.x,b.x,c?.x ?? b.x)-Math.min(a.x,b.x,c?.x ?? a.x))}
    height={Math.max(14,Math.max(a.y,b.y,c?.y ?? b.y)-Math.min(a.y,b.y,c?.y ?? a.y))}
    fill="transparent" stroke="transparent" strokeWidth={8} pointerEvents="all" />;
  if (!hit) return null;
  const handles = selected && !d.locked ? [a, ...(b ? [b] : []), ...(c ? [c] : [])] : [];
  return <g onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
    style={{ cursor: d.locked ? "pointer" : "move", touchAction: "none" }}>
    {hit}
    {handles.map((p, i) => <circle key={i} data-handle={i+1} cx={p.x} cy={p.y} r={5}
      fill="#ffffff" stroke="#2962ff" strokeWidth={2} pointerEvents="all" style={{ cursor: "crosshair" }} />)}
  </g>;
}
