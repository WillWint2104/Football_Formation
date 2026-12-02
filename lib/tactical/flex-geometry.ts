import { pathIndex, type PathNode, type PathSegment, type Point, type TacticalPath } from "../domain/tactical-path";
import { controls, divide } from "./path-geometry";

export type FlexGeometry = Pick<TacticalPath, "root" | "nodes" | "segments" | "options" | "sharedAppearance" | "segmentOverrides" | "layer">;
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
  const edge = path.segments.find(s => s.id === edgeId);
  if (!edge || path.nodes.length >= MAX_FLEX_NODES || !(t > .015 && t < .985)) return path;
  const [left, right] = divide(segmentControls(path, edge), t);
  const point: PathNode = { id: nodeId, position: left[3], point: edge.kind === "cubic" ? "smooth" : "corner" };
  const a = { id: edge.id, kind: "line", from: edge.from, to: nodeId } as const;
  const b = { id: edgeAfterId, kind: "line", from: nodeId, to: edge.to } as const;
  const overrides = path.segmentOverrides;
  const override = overrides?.find(item => item.segment === edge.id);
  return {
    ...path, ...(overrides && override && { segmentOverrides: [...overrides, { ...override, segment: b.id }] }),
    nodes: path.nodes.flatMap(n => n.id === edge.from ? [n, point] : [n]),
    segments: path.segments.flatMap(s => s.id === edge.id ? [edge.kind === "line" ? a : cubic(a, left),
      edge.kind === "line" ? b : cubic(b, right)] : [s]),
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
  const { nodes, incoming, outgoing } = pathIndex(path);
  const node = nodes.get(edge[handle.side])!;
  const children = outgoing.get(node.id)!;
  const opposite = node.point === "smooth" && children.length === 1 ? (handle.side === "from" ? incoming.get(node.id) : children[0]) : undefined;
  const otherEnd = handle.side === "from" ? "to" : "from";
  const control = handle.side === "from" ? "fromControl" : "toControl";
  const otherControl = otherEnd === "from" ? "fromControl" : "toControl";
  const offset = minus(at, node.position);
  return { ...path, segments: path.segments.map(segment => {
    if (segment.id === edge.id) return { ...edge, [control]: offset };
    if (segment.id !== opposite?.id || segment.kind !== "cubic" || length(offset) < 1e-10) return segment;
    return { ...segment, [otherControl]: times(direction(offset), -length(segment[otherControl])) };
  }) };
}

export function translateFlexPath(path: FlexGeometry, delta: Point): FlexGeometry {
  return { ...path, nodes: path.nodes.map(node => ({ ...node, position: plus(node.position, delta) })) };
}

/** Resolve neighbours by identity. Only a non-branching interior node can be smoothed. */
export function flexPointMode(path: FlexGeometry, id: string, mode: PathNode["point"]): FlexGeometry {
  const { nodes: index, incoming, outgoing } = pathIndex(path);
  const node = index.get(id), before = incoming.get(id), next = outgoing.get(id) ?? [];
  if (!node || !before || next.length !== 1 || node.point === mode) return path;
  const nodes = path.nodes.map(n => n.id === id ? { ...n, point: mode } : n);
  if (mode === "corner") return { ...path, nodes };
  const after = next[0];
  const a = cubic(before, segmentControls(path, before));
  const b = cubic(after, segmentControls(path, after));
  const previous = index.get(before.from)!.position, following = index.get(after.to)!.position;
  const join = minus(following, previous);
  const axis = length(join) > 1e-8 ? direction(join) : direction(minus(following, node.position));
  a.toControl = times(axis, -(length(a.toControl) || length(minus(node.position, previous)) / 3));
  b.fromControl = times(axis, length(b.fromControl) || length(minus(following, node.position)) / 3);
  return { ...path, nodes, segments: path.segments.map(s => s.id === a.id ? a : s.id === b.id ? b : s) };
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

/** Preserve junctions and option endpoints. Explicit option removal owns pruning. */
export function removeFlexPoint(path: FlexGeometry, id: string): FlexGeometry {
  const { incoming, outgoing } = pathIndex(path);
  const a = incoming.get(id), children = outgoing.get(id) ?? [];
  if (!a || children.length !== 1) return path;
  const b = children[0];
  const line = { id: a.id, from: a.from, to: b.to, kind: "line" } as const;
  const controlA = segmentControls(path, a), controlB = segmentControls(path, b);
  const joined = a.kind === "line" && b.kind === "line" ? line : cubic(line, [controlA[0], controlA[1], controlB[2], controlB[3]]);
  const styleBefore = path.segmentOverrides?.some(item => item.segment === a.id);
  const overrides = path.segmentOverrides?.flatMap(item => item.segment !== b.id ? [item]
    : styleBefore ? [] : [{ ...item, segment: a.id }]);
  return { ...path, nodes: path.nodes.filter(n => n.id !== id),
    segments: path.segments.filter(s => s.id !== b.id).map(s => s.id === a.id ? joined : s),
    ...(path.segmentOverrides && { segmentOverrides: overrides?.length ? overrides : undefined }) };
}

/** Each edge occurs in the root-to-leaf chains reachable through it. */
export function flexOptionSegments(path: FlexGeometry) {
  const { incoming } = pathIndex(path);
  return new Map(path.options.map(option => {
    const segments = new Set<string>();
    let edge = incoming.get(option.terminal);
    while (edge) { segments.add(edge.id); edge = incoming.get(edge.from); }
    return [option.id, segments] as const;
  }));
}

export type FlexBranchAnchor = { node: string } | { segment: string; t: number };

export function flexBranchAnchor(path: FlexGeometry, node: string): FlexBranchAnchor | undefined {
  const { incoming, outgoing } = pathIndex(path);
  const children = outgoing.get(node);
  if (children?.length) return { node };
  const approach = incoming.get(node);
  // The contract keeps options on leaves. Fork on the approach to leave the original option intact.
  return approach ? { segment: approach.id, t: .66 } : undefined;
}

/** Add exactly one new destination and retain the old option IDs and geometry. */
export function addFlexBranch(path: FlexGeometry, anchor: FlexBranchAnchor, at: Point,
  ids: { junction: string; continuation: string; terminal: string; edge: string; option: string }): FlexGeometry {
  if (path.nodes.length + ("segment" in anchor ? 2 : 1) > MAX_FLEX_NODES) return path;
  const junction = "node" in anchor ? anchor.node : ids.junction;
  const geometry = "node" in anchor ? path : insertFlexPoint(path, anchor.segment, anchor.t, ids.junction, ids.continuation);
  const topology = pathIndex(geometry), node = topology.nodes.get(junction);
  if (!node || !topology.outgoing.get(junction)?.length || length(minus(at, node.position)) <= 1e-6) return path;
  return {
    ...geometry,
    nodes: [...geometry.nodes.map(n => n.id === junction ? { ...n, point: "corner" as const } : n),
      { id: ids.terminal, position: at, point: "corner" }],
    segments: [...geometry.segments, { id: ids.edge, kind: "line", from: junction, to: ids.terminal }],
    options: [...geometry.options, { id: ids.option, terminal: ids.terminal, role: "alternative" }],
  };
}

/** Translate the chosen option's exclusive nodes and leave shared junctions anchored. */
export function translateFlexOption(path: FlexGeometry, id: string, delta: Point): FlexGeometry {
  const routes = flexOptionSegments(path), route = routes.get(id);
  if (!route) return path;
  const nodes = new Set(path.segments.filter(edge => route.has(edge.id) &&
    [...routes.values()].filter(ids => ids.has(edge.id)).length === 1).map(edge => edge.to));
  return { ...path, nodes: path.nodes.map(node => nodes.has(node.id) ? { ...node, position: plus(node.position, delta) } : node) };
}

/** Remove an option's exclusive tail up to the closest surviving shared junction. */
export function removeFlexOption(path: FlexGeometry, id: string): FlexGeometry {
  const option = path.options.find(item => item.id === id);
  if (!option || path.options.length <= 1) return path;
  const { incoming, outgoing } = pathIndex(path);
  const pruned = new Set<string>();
  for (let node = option.terminal; node !== path.root;) {
    if ((outgoing.get(node)?.length ?? 0) > 1) break;
    pruned.add(node);
    const parent = incoming.get(node);
    if (!parent) break;
    node = parent.from;
  }
  const segments = path.segments.filter(edge => !pruned.has(edge.to));
  const ids = new Set(segments.map(edge => edge.id));
  const overrides = path.segmentOverrides?.filter(item => ids.has(item.segment));
  return {
    ...path, nodes: path.nodes.filter(node => !pruned.has(node.id)), segments,
    options: path.options.filter(item => item.id !== id),
    ...(path.segmentOverrides && { segmentOverrides: overrides?.length ? overrides : undefined }),
  };
}
