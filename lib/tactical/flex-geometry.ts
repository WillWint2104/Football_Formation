import type { PathNode, PathSegment, Point, TacticalPath } from "../domain/tactical-path";
import { controls, divide } from "./path-geometry";

export type FlexGeometry = Pick<TacticalPath, "root" | "nodes" | "segments" | "options">;
export type FlexPaths = Readonly<Record<string, FlexGeometry>>;
export type FlexHandle = { kind: "node"; id: string } | { kind: "control"; id: string; side: "from" | "to" };
export const MAX_FLEX_NODES = 16;

const plus = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
const minus = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const times = (a: Point, k: number): Point => ({ x: a.x * k, y: a.y * k });
const length = (a: Point) => Math.hypot(a.x, a.y);
const direction = (a: Point) => times(a, 1 / (length(a) || 1));

export function straightFlexGeometry(from: Point, to: Point): FlexGeometry {
  return {
    root: "start",
    nodes: [{ id: "start", point: "corner", position: from }, { id: "end", point: "corner", position: to }],
    segments: [{ id: "straight", kind: "line", from: "start", to: "end" }],
    options: [{ id: "end", terminal: "end" }],
  };
}

export function segmentControls(path: FlexGeometry, segment: PathSegment) {
  return controls(path.nodes.find(n => n.id === segment.from)!.position,
    path.nodes.find(n => n.id === segment.to)!.position, segment);
}

function cubic(edge: PathSegment, [a, b, c, d]: ReturnType<typeof controls>): Extract<PathSegment, { kind: "cubic" }> {
  return { id: edge.id, from: edge.from, to: edge.to, kind: "cubic", fromControl: minus(b, a), toControl: minus(c, d) };
}

export function insertFlexPoint(path: FlexGeometry, edgeId: string, t: number, nodeId: string, edgeAfterId: string): FlexGeometry {
  const i = path.segments.findIndex(s => s.id === edgeId), edge = path.segments[i];
  if (!edge || path.nodes.length >= MAX_FLEX_NODES || !(t > .015 && t < .985)) return path;
  const [left, right] = divide(segmentControls(path, edge), t);
  const point: PathNode = { id: nodeId, position: left[3], point: edge.kind === "cubic" ? "smooth" : "corner" };
  const a = { id: edge.id, kind: "line", from: edge.from, to: nodeId } as const;
  const b = { id: edgeAfterId, kind: "line", from: nodeId, to: edge.to } as const;
  return {
    ...path, nodes: [...path.nodes.slice(0, i + 1), point, ...path.nodes.slice(i + 1)],
    segments: [...path.segments.slice(0, i), edge.kind === "line" ? a : cubic(a, left),
      edge.kind === "line" ? b : cubic(b, right), ...path.segments.slice(i + 1)],
  };
}

/** Search local basins along a cubic instead of assuming distance is unimodal over the whole segment. */
export function nearestFlexSegment(path: FlexGeometry, at: Point) {
  let best: { id: string; t: number; distance: number } | undefined;
  for (const edge of path.segments) {
    const points = segmentControls(path, edge);
    const distanceAt = (t: number) => length(minus(divide(points, t)[0][3], at));
    const samples = Array.from({ length: 33 }, (_, i) => distanceAt(i / 32));
    for (let i = 0; i < samples.length; i++) {
      if (samples[i] > (samples[i - 1] ?? Infinity) || samples[i] > (samples[i + 1] ?? Infinity)) continue;
      let lo = Math.max(0, i - 1) / 32, hi = Math.min(32, i + 1) / 32;
      for (let j = 0; j < 18; j++) {
        const l = (2 * lo + hi) / 3, r = (lo + 2 * hi) / 3;
        if (distanceAt(l) < distanceAt(r)) hi = r; else lo = l;
      }
      const t = (lo + hi) / 2, distance = distanceAt(t);
      if (!best || best.distance > distance) best = { id: edge.id, t, distance };
    }
  }
  return best;
}

export function flexHandlePosition(path: FlexGeometry, handle: FlexHandle): Point | undefined {
  if (handle.kind === "node") return path.nodes.find(node => node.id === handle.id)?.position;
  const edge = path.segments.find(segment => segment.id === handle.id);
  if (edge?.kind !== "cubic") return;
  return plus(path.nodes.find(node => node.id === edge[handle.side])!.position,
    handle.side === "from" ? edge.fromControl : edge.toControl);
}

export function moveFlexHandle(path: FlexGeometry, handle: FlexHandle, at: Point): FlexGeometry {
  if (handle.kind === "node") return { ...path, nodes: path.nodes.map(n => n.id === handle.id ? { ...n, position: at } : n) };
  const edge = path.segments.find(s => s.id === handle.id);
  if (edge?.kind !== "cubic") return path;
  const node = path.nodes.find(n => n.id === edge[handle.side])!;
  const otherEnd = handle.side === "from" ? "to" : "from";
  const control = handle.side === "from" ? "fromControl" : "toControl";
  const otherControl = otherEnd === "from" ? "fromControl" : "toControl";
  const offset = minus(at, node.position);
  return { ...path, segments: path.segments.map(segment => {
    if (segment.id === edge.id) return { ...edge, [control]: offset };
    if (node.point !== "smooth" || segment.kind !== "cubic" || segment[otherEnd] !== node.id || length(offset) < 1e-10) return segment;
    return { ...segment, [otherControl]: times(direction(offset), -length(segment[otherControl])) };
  }) };
}

export function translateFlexPath(path: FlexGeometry, delta: Point): FlexGeometry {
  return { ...path, nodes: path.nodes.map(node => ({ ...node, position: plus(node.position, delta) })) };
}

export function flexPointMode(path: FlexGeometry, id: string, mode: PathNode["point"]): FlexGeometry {
  const i = path.nodes.findIndex(n => n.id === id);
  if (i <= 0 || i >= path.nodes.length - 1 || path.nodes[i].point === mode) return path;
  const nodes = path.nodes.map(node => node.id === id ? { ...node, point: mode } : node);
  if (mode === "corner") return { ...path, nodes };
  const a = cubic(path.segments[i - 1], segmentControls(path, path.segments[i - 1]));
  const b = cubic(path.segments[i], segmentControls(path, path.segments[i]));
  const join = minus(nodes[i + 1].position, nodes[i - 1].position);
  const axis = length(join) > 1e-8 ? direction(join) : direction(minus(nodes[i + 1].position, nodes[i].position));
  a.toControl = times(axis, -(length(a.toControl) || length(minus(nodes[i].position, nodes[i - 1].position)) / 3));
  b.fromControl = times(axis, length(b.fromControl) || length(minus(nodes[i + 1].position, nodes[i].position)) / 3);
  const segments = path.segments.slice();
  segments.splice(i - 1, 2, a, b);
  return { ...path, nodes, segments };
}

export function setFlexSegmentKind(path: FlexGeometry, id: string, kind: PathSegment["kind"]): FlexGeometry {
  const old = path.segments.find(s => s.id === id);
  if (!old || old.kind === kind) return path;
  const line = { id, from: old.from, to: old.to, kind: "line" } as const;
  return {
    ...path,
    nodes: kind === "line" ? path.nodes.map(n => n.id === old.from || n.id === old.to ? { ...n, point: "corner" } : n) : path.nodes,
    segments: path.segments.map(s => s.id !== id ? s : kind === "line" ? line : cubic(line, segmentControls(path, old))),
  };
}

export function removeFlexPoint(path: FlexGeometry, id: string): FlexGeometry {
  const i = path.nodes.findIndex(n => n.id === id);
  if (i <= 0 || i >= path.nodes.length - 1) return path;
  const a = path.segments[i - 1], b = path.segments[i];
  const line = { id: a.id, from: a.from, to: b.to, kind: "line" } as const;
  const controlA = segmentControls(path, a), controlB = segmentControls(path, b);
  return { ...path, nodes: path.nodes.filter(n => n.id !== id), segments: [
    ...path.segments.slice(0, i - 1),
    a.kind === "line" && b.kind === "line" ? line : cubic(line, [controlA[0], controlA[1], controlB[2], controlB[3]]),
    ...path.segments.slice(i + 1),
  ] };
}
