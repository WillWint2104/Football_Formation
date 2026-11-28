import { pathIndex, type Point, type TacticalPath, type PathSegment } from "../domain/tactical-path";
import type { Bounds } from "./viewport";

const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
const subtract = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const multiply = (a: Point, n: number): Point => ({ x: a.x * n, y: a.y * n });
const lerp = (a: Point, b: Point, t: number): Point => add(a, multiply(subtract(b, a), t));
type Cubic = [Point, Point, Point, Point];

export function controls(a: Point, b: Point, segment: PathSegment): Cubic {
  return segment.kind === "line" ? [a, lerp(a, b, 1 / 3), lerp(a, b, 2 / 3), b]
    : [a, add(a, segment.fromControl), add(b, segment.toControl), b];
}

export function divide([a, b, c, d]: Cubic, t: number): [Cubic, Cubic] {
  const ab = lerp(a, b, t), bc = lerp(b, c, t), cd = lerp(c, d, t);
  const left = lerp(ab, bc, t), right = lerp(bc, cd, t), joint = lerp(left, right, t);
  return [[a, ab, left, joint], [joint, right, cd, d]];
}

function criticalTimes(a: number, b: number, c: number, d: number) {
  const quadratic = -a + 3 * b - 3 * c + d, linear = 2 * (a - 2 * b + c), constant = b - a;
  if (Math.abs(quadratic) < 1e-10) return Math.abs(linear) < 1e-10 ? [] : [-constant / linear];
  const discriminant = linear * linear - 4 * quadratic * constant;
  if (discriminant < 0) return [];
  const square = Math.sqrt(discriminant);
  return [(-linear + square) / (2 * quadratic), (-linear - square) / (2 * quadratic)];
}

function pointBounds(points: Point[]): Bounds {
  return {
    minX: Math.min(...points.map(p => p.x)), minY: Math.min(...points.map(p => p.y)),
    maxX: Math.max(...points.map(p => p.x)), maxY: Math.max(...points.map(p => p.y)),
  };
}

export function pathBounds(path: TacticalPath): Bounds {
  const { nodes } = pathIndex(path);
  return path.segments.map(segment => {
    const from = nodes.get(segment.from)!.position, to = nodes.get(segment.to)!.position;
    if (segment.kind === "line") return pointBounds([from, to]);
    const points = controls(from, to, segment);
    const x = points.map(p => p.x) as [number, number, number, number];
    const y = points.map(p => p.y) as [number, number, number, number];
    const extrema = [...criticalTimes(...x), ...criticalTimes(...y)].filter(t => t > 0 && t < 1);
    return pointBounds([from, to, ...extrema.map(t => divide(points, t)[0][3])]);
  }).reduce((a, b) => ({ minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) }));
}
