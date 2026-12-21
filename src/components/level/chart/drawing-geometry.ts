export type Point = { x: number; y: number };

export const FIB_DEFAULTS: Record<string, number[]> = {
  fib: [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1],
  fibExtension: [0, 0.618, 1, 1.272, 1.618, 2, 2.618],
  fibChannel: [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1],
  fibTime: [0, 1, 2, 3, 5, 8, 13, 21, 34],
  fibFan: [0.236, 0.382, 0.5, 0.618, 0.786, 1],
};

export function parseLevels(input: string): number[] | null {
  const parts = input.split(",").map(x => x.trim());
  if (!parts.length || parts.length > 30 || parts.some(x => !x || !Number.isFinite(Number(x)))) return null;
  const levels = [...new Set(parts.map(Number))].sort((a,b) => a-b);
  return levels.every(x => x >= -10 && x <= 100) ? levels : null;
}

/** Extend a line in screen coordinates while keeping its original direction. */
export function extendLine(a: Point, b: Point, distance: number, both: boolean): [Point, Point] {
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return [a, b];
  const x = dx / length * distance, y = dy / length * distance;
  return [both ? { x: a.x - x, y: a.y - y } : a, { x: b.x + x, y: b.y + y }];
}

/** The second edge of a parallel channel passes through the third point. */
export function parallelEdge(a: Point, b: Point, c: Point): [Point, Point] {
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return [c, c];
  const nx = -dy / length, ny = dx / length;
  const offset = (c.x - a.x) * nx + (c.y - a.y) * ny;
  return [{ x: a.x + nx * offset, y: a.y + ny * offset },
    { x: b.x + nx * offset, y: b.y + ny * offset }];
}
