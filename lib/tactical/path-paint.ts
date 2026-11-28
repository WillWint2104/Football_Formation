import type { SvgNode } from "./drawing";
import { worldToScreen, type Projection } from "./viewport";
import { PAINT_LIMITS, type Head, type StrokeAppearance } from "../domain/tactical-appearance";
import { controls, divide } from "./path-geometry";
import { pathIndex, type PathOption, type PathSegment, type Point, type TacticalPath } from "../domain/tactical-path";

const xy = (p: Point) => p.x + "," + p.y;
const delta = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
const norm = (p: Point) => Math.hypot(p.x, p.y);
const vector = (p: Point) => {
  const length = norm(p);
  return length > 1e-9 ? { x: p.x / length, y: p.y / length } : { x: 0, y: 0 };
};
const dash = { solid: [], dash: [4, 2.5], dot: [0.12, 2.5], "dash-dot": [4, 2, 0.12, 2], "double-line": [] } as const;

export function resolvePathPaint(path: TacticalPath, reveal?: readonly string[]) {
  const topology = pathIndex(path), terminals = new Map(path.options.map(option => [option.terminal, option]));
  const shownOptions = new Set(reveal ?? path.options.map(option => option.id));
  if ([...shownOptions].some(id => !path.options.some(option => option.id === id)))
    throw new Error("Presentation option unavailable at the exact revision.");
  const owner = new Map<string, PathOption | null>(), shown = new Set<string>();
  function inspect(id: string): PathOption | null {
    const terminal = terminals.get(id);
    if (terminal) {
      if (shownOptions.has(terminal.id)) shown.add(id);
      owner.set(id, terminal);
      return terminal;
    }
    const children = topology.outgoing.get(id)!, successors = children.map(segment => inspect(segment.to));
    if (children.some(segment => shown.has(segment.to))) shown.add(id);
    const value = successors.length === 1 ? successors[0] : null;
    owner.set(id, value);
    return value;
  }
  inspect(path.root);
  const explicit = new Map(path.segmentOverrides?.map(override => [override.segment, override.appearance]));
  const appearance = (edge: PathSegment): StrokeAppearance => {
    const option = owner.get(edge.to);
    return { ...path.appearance, ...(option ? option.appearance : path.sharedAppearance), ...explicit.get(edge.id) };
  };
  return { ...topology, terminals, owner, shown, appearance };
}

/** A conservative screen-space gutter. The physical station footprint still uses world geometry. */
export function pathInkPadding(path: TacticalPath, worldScale = 0) {
  const { appearance } = resolvePathPaint(path);
  const reach = (paint: StrokeAppearance, head: Head | null) => {
    const marker = head ? Math.hypot(head.lengthPx, head.widthPx / 2) : 0;
    const effect = Math.max(paint.halo?.widthPx ?? 0, paint.outline?.widthPx ?? 0, paint.shadow
      ? Math.hypot(paint.shadow.offsetX, paint.shadow.offsetY) + paint.shadow.softnessPx : 0);
    const body = paint.body;
    const bodyReach = !body ? 0 : body.kind === "corridor" ? body.widthMetres * worldScale * .75 :
      body.widthPx * .75 + (body.kind === "wave" ? body.amplitudePx : body.kind === "loft" ? body.liftPx : body.kind === "block" ? body.barPx / 2 : 0);
    return Math.max(bodyReach, paint.strokeWidthPx, marker) + paint.strokeWidthPx / 2 + effect;
  };
  return Math.max(reach(path.appearance, path.appearance.startHead), ...path.segments.map(edge => {
    const paint = appearance(edge);
    return reach(paint, paint.endHead);
  }));
}

function sampled(points: ReturnType<typeof controls>, kind: PathSegment["kind"]) {
  if (kind === "line") return [points[0], points[3]];
  return Array.from({ length: PAINT_LIMITS.curveSamples + 1 }, (_, index) => divide(points, index / PAINT_LIMITS.curveSamples)[0][3]);
}

function length(points: Point[]) {
  return points.slice(1).reduce((sum, p, index) => sum + norm(delta(p, points[index])), 0);
}

function shiftedRail(points: Point[], offset: number, join: StrokeAppearance["join"]) {
  return points.map((point, index) => {
    const previous = vector(delta(point, points[Math.max(0, index - 1)]));
    const next = vector(delta(points[Math.min(points.length - 1, index + 1)], point));
    const average = vector({ x: previous.x + next.x, y: previous.y + next.y });
    const tangent = norm(average) > 0 ? average : next;
    const correction = join === "miter" && norm(previous) && norm(next)
      ? 1 / Math.max(0.5, tangent.x * next.x + tangent.y * next.y) : 1;
    return { x: point.x - tangent.y * offset * correction, y: point.y + tangent.x * offset * correction };
  });
}

type Primitive = { tag: SvgNode["tag"]; attrs: SvgNode["attrs"]; width: number; paint: StrokeAppearance; filled?: boolean };
function paintPrimitive(shape: Primitive, color: string, opacity: number, expansion = 0): SvgNode {
  const { tag, attrs, width, filled } = shape;
  return {
    tag, attrs: { ...attrs, ...(filled ? { fill: color, ...(expansion ? { stroke: color, strokeWidth: expansion * 2 } : {}) }
      : { fill: "none", stroke: color, strokeWidth: width + expansion * 2 }), opacity },
  };
}

function decoration(primitive: Primitive, scale: number): SvgNode[] {
  const { paint, width } = primitive;
  const { opacity, halo, outline, shadow } = paint;
  const copy = (color: string, alpha: number, expansion: number): SvgNode => {
    const result = paintPrimitive(primitive, color, 1, expansion);
    const attrs = Object.fromEntries(Object.entries(result.attrs).filter(([k]) => !k.startsWith("data-")));
    return { tag: "g", attrs: { opacity: opacity * alpha }, children: [{ ...result, attrs }] };
  };
  const result: SvgNode[] = [];
  if (halo?.opacity) {
    const node = copy(halo.color, halo.opacity, halo.widthPx * scale);
    result.push({ ...node, attrs: { ...node.attrs, "data-effect": "halo" } });
  }
  if (shadow?.opacity) {
    const offset = "translate(" + shadow.offsetX * scale + " " + shadow.offsetY * scale + ")";
    const softness = shadow.softnessPx * scale;
    const passes = softness > 0 ? PAINT_LIMITS.shadowPasses : 1;
    for (let pass = passes; pass >= 1; pass--) {
      const node = copy(shadow.color, 1 - Math.pow(1 - shadow.opacity, 1 / passes), softness * pass / passes);
      result.push({ ...node, attrs: { ...node.attrs, transform: offset, "data-effect": "shadow" } });
    }
  }
  if (outline?.opacity) {
    const node = copy(outline.color, outline.opacity, outline.widthPx * scale);
    result.push({ ...node, attrs: { ...node.attrs, "data-effect": "outline" } });
  }
  if (!width && !primitive.filled) return [];
  return result;
}

type Marker = { primitive: Primitive; points: Point[] };
function marker(points: Point[], style: StrokeAppearance, head: Head, scale: number,
  edgeLength: number, end: "start" | "end", other?: Head | null): Marker[] {
  const tip = points.at(-1)!;
  const prior = points.findLast(point => norm(delta(tip, point)) > 1e-9);
  if (!prior || edgeLength < 0.15) return [];
  const tangent = vector(delta(tip, prior));
  const shrink = Math.min(scale, edgeLength * 0.84 / (head.lengthPx + (other?.lengthPx ?? 0)));
  const l = head.lengthPx * shrink, w = head.widthPx * shrink / 2;
  const at = (along: number, across: number): Point => ({
    x: tip.x - tangent.x * along * l + tangent.y * across * w,
    y: tip.y - tangent.y * along * l - tangent.x * across * w,
  });
  const headData = { "data-arrowhead": head.shape, "data-head-at": end, "data-tip-x": tip.x, "data-tip-y": tip.y,
    "data-head-length": l, "data-head-width": w * 2, strokeLinecap: "round", strokeLinejoin: "round" };
  const shape = (points: Point[], filled: boolean): Marker => ({ points,
    primitive: { tag: filled ? "polygon" : "polyline", attrs: { ...headData, points: points.map(xy).join(" ") },
      width: filled ? 0 : Math.min(w, Math.max(0.65, style.strokeWidthPx * shrink * 0.72)), paint: style, filled } });
  if (head.shape === "open") return [shape([at(1, -1), tip, at(1, 1)], false)];
  if (head.shape === "stealth") return [shape([tip, at(1, -1), at(0.68, 0), at(1, 1)], true)];
  if (head.shape === "broad") return [shape([tip, at(0.76, -1), at(1, -1), at(0.86, 0), at(1, 1), at(0.76, 1)], true)];
  if (head.shape === "chevron" || head.shape === "double-chevron") {
    const chevron = (root: number, d: number) => shape([at(root, 0), at(root + d, -1),
      at(root + d + 0.17, -0.76), at(root + 0.24, 0), at(root + d + 0.17, 0.76), at(root + d, 1)], true);
    return head.shape === "chevron" ? [chevron(0, 0.83)] : [chevron(0.54, 0.29), chevron(0, 0.29)];
  }
  return [shape([tip, at(1, -1), at(1, 1)], true)];
}

function projectedPath(path: TacticalPath, view: Projection, reveal?: readonly string[], scale = 1, compact = false) {
  const info = resolvePathPaint(path, reveal);
  const factors = new Map<string, number>([[path.root, 0]]);
  const edges = path.segments.map(edge => {
    const from = info.nodes.get(edge.from)!.position, to = info.nodes.get(edge.to)!.position;
    const p = controls(from, to, edge).map(point => worldToScreen(point, view)) as ReturnType<typeof controls>;
    const samples = sampled(p, edge.kind);
    return { edge, p, samples, length: length(samples), paint: compactAppearance(info.appearance(edge), scale, compact) };
  });
  const byId = new Map(edges.map(item => [item.edge.id, item]));
  const stack = [path.root];
  while (stack.length) {
    const id = stack.pop()!;
    for (const edge of info.outgoing.get(id)!) {
      factors.set(edge.to, factors.get(id)! + byId.get(edge.id)!.length);
      stack.push(edge.to);
    }
  }
  return { ...info, factors, byId, edges, startHead: displayHead(path.appearance.startHead, scale, compact) };
}

function segmentDistance(p: Point, a: Point, b: Point) {
  const ab = delta(b, a), ap = delta(p, a), square = ab.x * ab.x + ab.y * ab.y;
  const t = square ? Math.max(0, Math.min(1, (ab.x * ap.x + ab.y * ap.y) / square)) : 0;
  return norm({ x: ap.x - t * ab.x, y: ap.y - t * ab.y });
}

function makeMarkers(path: TacticalPath, plan: ReturnType<typeof projectedPath>, scale: number) {
  const markers: { owner: string; shape: Marker }[] = [];
  const firstEdge = plan.outgoing.get(path.root)![0], first = plan.byId.get(firstEdge.id)!;
  if (plan.startHead && plan.shown.has(path.root)) {
    markers.push(...marker([...first.p].reverse(), path.appearance, plan.startHead, scale, first.length, "start",
      plan.terminals.has(firstEdge.to) ? first.paint.endHead : null).map(shape => ({ owner: firstEdge.id, shape })));
  }
  for (const item of plan.edges) {
    if (!plan.shown.has(item.edge.to) || !plan.terminals.has(item.edge.to) || !item.paint.endHead) continue;
    markers.push(...marker(item.p, item.paint, item.paint.endHead, scale, item.length, "end",
      item.edge.id === firstEdge.id ? plan.startHead : null).map(shape => ({ owner: item.edge.id, shape })));
  }
  return markers;
}

/** Selection considers the shaft, casing and head ink. Decorative shadow and halo never intercept input. */
export function hitPath(path: TacticalPath, view: Projection, at: Point, scale = 1, reveal?: readonly string[]) {
  const plan = projectedPath(path, view, reveal);
  for (const { owner, shape } of makeMarkers(path, plan, scale).reverse()) {
    const { points, primitive } = shape;
    if (!primitive.paint.opacity) continue;
    let inside = false;
    if (primitive.filled) for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const a = points[i], b = points[j];
      if ((a.y > at.y) !== (b.y > at.y) && at.x < (b.x - a.x) * (at.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    const margin = Math.max(2, primitive.width / 2) + (primitive.paint.outline?.widthPx ?? 0) * scale;
    if (inside || points.some((point, i) => i > 0 && segmentDistance(at, points[i - 1], point) <= margin)) return owner;
  }
  let id: string | undefined, best = Infinity;
  for (const { edge, paint, samples } of plan.edges) {
    if (!plan.shown.has(edge.to) || !paint.opacity) continue;
    const distance = Math.min(...samples.slice(1).map((p, index) => segmentDistance(at, samples[index], p)));
    const radius = Math.max(5, (paint.strokeWidthPx / 2 + (paint.outline?.widthPx ?? 0)) * scale);
    if (distance <= radius && distance < best) { best = distance; id = edge.id; }
  }
  return id;
}

export function paintPath(path: TacticalPath, view: Projection, reveal?: readonly string[], labels = true, scale = 1, compact = false): SvgNode[] {
  const plan = projectedPath(path, view, reveal, scale, compact);
  const strokes: Primitive[] = [], tags: SvgNode[] = [];
  const same = (a: typeof plan.edges[number], b: typeof plan.edges[number]) =>
    plan.owner.get(a.edge.to)?.id === plan.owner.get(b.edge.to)?.id && JSON.stringify(a.paint) === JSON.stringify(b.paint);
  for (const item of plan.edges) {
    const { edge, paint } = item;
    if (!plan.shown.has(edge.to)) continue;
    const previous = plan.incoming.get(edge.from);
    if (previous && plan.outgoing.get(edge.from)!.length === 1 && same(plan.byId.get(previous.id)!, item)) continue;
    const run = [item];
    for (;;) {
      const last = run.at(-1)!, children = plan.outgoing.get(last.edge.to)!;
      if (children.length !== 1) break;
      const next = plan.byId.get(children[0].id)!;
      if (!same(last, next)) break;
      run.push(next);
    }
    const width = paint.strokeWidthPx * scale;
    const strokeDasharray = dash[paint.pattern].map(n => n * width);
    const period = strokeDasharray.reduce((sum, n) => sum + n, 0);
    const attrs = {
      strokeLinecap: paint.cap, strokeLinejoin: paint.join, strokeMiterlimit: 2,
      ...(period ? { strokeDasharray: strokeDasharray.join(" "), strokeDashoffset: plan.factors.get(edge.from)! % period } : {}),
      "data-segment-id": edge.id, "data-segment-ids": run.map(section => section.edge.id).join(" "),
      ...(plan.owner.get(edge.to) ? { "data-option-id": plan.owner.get(edge.to)!.id } : {}),
    };
    if (paint.pattern === "double-line") {
      const samples = run.flatMap((section, index) => index ? section.samples.slice(1) : section.samples);
      for (const side of [-1, 1]) strokes.push({ tag: "polyline", paint, width: width * 0.28,
        attrs: { ...attrs, ...(side > 0 ? { "data-segment-id": "" } : {}), "data-rail": side,
          points: shiftedRail(samples, side * width * 0.34, paint.join).map(xy).join(" ") } });
    } else {
      const d = "M " + xy(item.p[0]) + run.map(({ edge, p }) =>
        edge.kind === "line" ? " L " + xy(p[3]) : " C " + p.slice(1).map(xy).join(" ")).join("");
      strokes.push({ tag: "path", paint, width, attrs: { ...attrs, d } });
    }
  }
  const heads = makeMarkers(path, plan, scale).map(item => item.shape.primitive);
  if (labels) for (const option of path.options) {
    if (!plan.shown.has(option.terminal) || !option.label) continue;
    const tip = worldToScreen(plan.nodes.get(option.terminal)!.position, view);
    const limit = Math.max(1, Math.floor((view.width - 28) / 6.1));
    const label = option.label.length > limit ? option.label.slice(0, limit - 1) + "…" : option.label;
    const textWidth = label.length * 6.1 + 12;
    const x = Math.max(5, Math.min(view.width - textWidth - 5, tip.x + 9));
    const y = Math.max(5, Math.min(view.height - 21, tip.y - 32));
    tags.push({ tag: "g", attrs: { "data-path-label": option.id }, children: [
      { tag: "title", attrs: {}, text: option.label },
      { tag: "rect", attrs: { x, y, width: textWidth, height: 18, rx: 3, fill: "#10273d", fillOpacity: 0.94 } },
      { tag: "text", attrs: { x: x + 6, y: y + 12.5, fill: "#ffffff", fontSize: 10, fontFamily: "Arial, sans-serif" }, text: label },
    ] });
  }
  const shapes = [...strokes, ...heads];
  const order = new Map([["halo", 0], ["shadow", 1], ["outline", 2]]);
  const effects = shapes.flatMap(shape => decoration(shape, scale))
    .sort((a, b) => order.get(String(a.attrs["data-effect"]))! - order.get(String(b.attrs["data-effect"]))!);
  return [...effects, ...shapes.map(shape => paintPrimitive(shape, shape.paint.color, shape.paint.opacity)), ...tags];
}


/** Compact readability is display-only and is further bounded by the actual route length. */
export function displayHead(head: Head | null, scale: number, compact: boolean): Head | null {
  if (!head || !compact) return head;
  return { ...head, lengthPx: Math.max(head.lengthPx, 7.5 / scale), widthPx: Math.max(head.widthPx, 5.5 / scale) };
}

export function compactAppearance(ink: StrokeAppearance, scale: number, compact: boolean): StrokeAppearance {
  if (!compact) return ink;
  return { ...ink, strokeWidthPx: Math.max(ink.strokeWidthPx, 1.35 / scale),
    endHead: displayHead(ink.endHead, scale, compact),
    ...(ink.pattern === "dot" ? { cap: "round" } : {}),
    outline: ink.outline && { ...ink.outline, widthPx: Math.min(ink.outline.widthPx, 0.8 / scale) },
  };
}

export function usesPathBody(path: TacticalPath) {
  return [path.appearance, path.sharedAppearance, ...path.options.map(option => option.appearance),
    ...(path.segmentOverrides ?? []).map(item => item.appearance)].some(style => style?.body != null);
}
