import type { SvgNode } from "./drawing";
import { worldToScreen, type Projection } from "./viewport";
import type { Head, StrokeAppearance } from "../domain/tactical-appearance";
import { controls, divide } from "./path-geometry";
import type { Point, TacticalPath } from "../domain/tactical-path";
import { bodyLimits, profileWidth, type Body } from "../domain/tactical-body";
import { compactAppearance, displayHead, resolvePathPaint } from "./path-paint";

const add = (a: Point, b: Point) => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
const times = (a: Point, n: number) => ({ x: a.x * n, y: a.y * n });
const len = (a: Point) => Math.hypot(a.x, a.y);
const unit = (a: Point) => times(a, 1 / (len(a) || 1));
const normal = (a: Point) => ({ x: -a.y, y: a.x });
const mix = (a: Point, b: Point, t: number) => add(a, times(sub(b, a), t));
const fmt = (n: number) => String(Math.round(n * 10_000) / 10_000);
const xy = (p: Point) => fmt(p.x) + "," + fmt(p.y);
const pathData = (points: Point[]) => "M" + points.map(xy).join(" L");
const filled = (points: Point[], fill: string, attrs: SvgNode["attrs"] = {}): SvgNode =>
  ({ tag: "polygon", attrs: { points: points.map(xy).join(" "), fill, ...attrs } });
const line = (points: Point[], stroke: string, width: number, attrs: SvgNode["attrs"] = {}): SvgNode =>
  ({ tag: "polyline", attrs: { points: points.map(xy).join(" "), fill: "none", stroke, strokeWidth: width,
    strokeLinejoin: "round", strokeLinecap: "butt", ...attrs } });
const casing = (ink: StrokeAppearance, scale: number): SvgNode["attrs"] => ink.outline && ink.outline.opacity > 0 ? {
  stroke: ink.outline.color, strokeWidth: ink.outline.widthPx * scale,
  strokeOpacity: ink.outline.opacity, strokeLinejoin: "round",
} : {};
const shade = (a: string, b: string, t: number) => "#" + [1, 3, 5].map(index => {
  const low = parseInt(a.slice(index, index + 2), 16), high = parseInt(b.slice(index, index + 2), 16);
  return Math.round(low + (high - low) * t).toString(16).padStart(2, "0");
}).join("");

type Sample = { p: Point; s: number };
type Span = { samples: Sample[]; total: number };

function measure(points: Point[]): Span {
  let total = 0;
  const samples = points.reduce<Sample[]>((list, p) => {
    const previous = list.at(-1);
    if (!previous) list.push({ p, s: 0 });
    else {
      const step = len(sub(p, previous.p));
      if (step > 1e-6) {
        total += step;
        list.push({ p, s: total });
      }
    }
    return list;
  }, []);
  return { samples, total };
}

function pointAt(span: Span, distance: number) {
  const { samples } = span;
  let low = 0, high = samples.length - 1;
  const s = Math.max(0, Math.min(span.total, distance));
  while (high - low > 1) {
    const mid = Math.floor((high + low) / 2);
    if (s <= samples[mid].s) high = mid;
    else low = mid;
  }
  const a = samples[low], b = samples[high];
  return mix(a.p, b.p, (s - a.s) / (b.s - a.s || 1));
}

function slice(span: Span, start: number, end: number) {
  return [{ p: pointAt(span, start), s: start }, ...span.samples.filter(item => item.s > start && item.s < end),
    { p: pointAt(span, end), s: end }];
}

function rails(samples: Sample[], radius: (s: number) => number, miter: number = bodyLimits.miterRatio) {
  const pairs = samples.map(({ p, s }, index) => {
    const before = unit(sub(p, samples[Math.max(0, index - 1)].p));
    const after = unit(sub(samples[Math.min(samples.length - 1, index + 1)].p, p));
    const sum = add(before, after), tangent = len(sum) < 0.01 ? after : unit(sum);
    const offset = times(normal(tangent), radius(s) * (index > 0 && index + 1 < samples.length
      ? Math.min(miter, 1 / Math.max(0.15, tangent.x * after.x + tangent.y * after.y))
      : 1));
    return [add(p, offset), sub(p, offset)] as const;
  });
  return [pairs.map(pair => pair[0]), pairs.map(pair => pair[1])] as const;
}

type Marker = { tip: Point; tangent: Point; length: number; width: number; shape: Head["shape"]; shoulder?: Head["shoulder"]; base: Point };
function marker(tip: Point, tangent: Point, paint: Head, scale: number, available: number): Marker {
  const length = Math.min(paint.lengthPx * scale, available);
  return { tip, tangent, length, shape: paint.shape, shoulder: paint.shoulder, width: paint.widthPx * length / paint.lengthPx,
    base: sub(tip, times(tangent, length)) };
}
function shoulder(head: Marker, side: number, along = 0) {
  return add(add(head.base, times(head.tangent, along * head.length)), times(normal(head.tangent), side * head.width / 2));
}

function arrowMark(head: Marker, color: string, scale: number): SvgNode[] {
  const attrs = { "data-path-tip": xy(head.tip), "data-path-head": head.shape };
  const left = shoulder(head, 1), right = shoulder(head, -1);
  if (head.shape === "open") return [line([left, head.tip, right], color, Math.min(head.width * 0.19, 2.8 * scale),
    { ...attrs, strokeLinejoin: "bevel" })];
  if (head.shape === "chevron" || head.shape === "double-chevron") {
    const chevron = (behind: number) => {
      const shift = times(head.tangent, -behind * head.length);
      const left = shoulder(head, 1), right = shoulder(head, -1);
      return filled([head.tip, left, mix(left, head.base, 0.42), mix(head.base, head.tip, 0.49),
        mix(right, head.base, 0.42), right].map(p => add(p, shift)), color, behind ? {} : attrs);
    };
    return head.shape === "double-chevron" ? [chevron(0.48), chevron(0)] : [chevron(0)];
  }
  const corners = head.shape === "broad" ? [left, shoulder(head, 1, 0.25), head.tip, shoulder(head, -1, 0.25), right]
    : [left, head.tip, right];
  if (head.shape === "stealth") corners.push(mix(head.base, head.tip, 0.24));
  return [filled(corners, color, attrs)];
}

type Run = { p: Point[]; prefix: number; ink: StrokeAppearance; body: Body | null;
  start?: Head | null; end?: Head | null; startTangent: Point; endTangent: Point };

function renderRun(run: Run, view: Projection, scale: number, compact: boolean, inspectOutline = false, separateCasing = false): SvgNode[] {
  const { ink, body } = run;
  let span = measure(run.p);
  if (span.total < 0.5 || ink.opacity === 0) return [];
  const straight = span;
  const sharpTurn = body && "profile" in body && hasUnsafeTurn(span, body.widthPx * scale / 2);
  const fallback = (reason: string) => renderRun({ ...run, body: null }, view, scale, compact, false, separateCasing).map((mark, i) =>
    (inspectOutline || separateCasing) && i === 0 ? { ...mark, attrs: { ...mark.attrs, "data-flex-fallback": reason } } : mark);
  if (sharpTurn) return fallback("tight-turn");
  if (body?.kind === "wave" || body?.kind === "loft") {
    const shape = body;
    const count = Math.min(192, Math.max(32, Math.ceil(straight.total / 3)));
    span = measure(Array.from({ length: count + 1 }, (_, index) => {
      const t = index / count, at = t * straight.total, p = pointAt(straight, at);
      if (index === 0 || index === count) return p;
      if (shape.kind === "loft") return { x: p.x, y: p.y - Math.sin(t * Math.PI) * shape.liftPx * scale };
      const tangent = unit(sub(pointAt(straight, at + 0.8), pointAt(straight, at - 0.8)));
      const amplitude = shape.amplitudePx * scale * Math.min(1, t * 7, (1 - t) * 7);
      return add(p, times(normal(tangent), amplitude * Math.sin((run.prefix + at) * Math.PI * 2 / (shape.wavelengthPx * scale))));
    }));
    // A loose amplitude envelope converges exactly at each authored seam.
  }
  const inkStart = pointAt(span, 0), inkEnd = pointAt(span, span.total), { total } = span;
  const loft = body?.kind === "loft";
  const block = body?.kind === "block", corridor = body?.kind === "corridor";
  const canHead = !block && !corridor;
  const headLimit = total * (run.start && run.end ? 0.34 : 0.54);
  const start = canHead && run.start ? marker(inkStart, run.startTangent, run.start, scale, headLimit) : undefined;
  const end = canHead && run.end ? marker(inkEnd, loft
    ? unit(sub(inkEnd, pointAt(span, total - 1))) : run.endTangent, run.end, scale, headLimit) : undefined;
  const patterned = body?.kind === "trail" || body?.kind === "chevrons" || body?.kind === "wave" ||
    body?.kind === "loft" || !body;
  const mergedHead = end && body && "profile" in body && !patterned &&
    (end.shape === "broad" || end.shape === "classic") ? end : undefined;
  const finish = end ? Math.max(0, total - end.length * (mergedHead ? 1 : end.shape !== "open" ? 0.86 : 0.24)) : total;
  const startCut = start ? start.length * 0.82 : 0;
  const color = compact && body?.kind === "channel" ? shade(ink.color, "#ffffff", 0.24) : ink.color;
  const widths = (s: number) => body && "profile" in body ? profileWidth(body.profile, body.widthPx * scale, (s - startCut) / Math.max(0.01, finish - startCut))
    : body && "widthPx" in body ? body.widthPx * scale : ink.strokeWidthPx * scale;
  const atMostHead = (s: number) => {
    const width = widths(s);
    return mergedHead && s === finish ? Math.min(width, mergedHead.width * 0.82) : width;
  };
  const samples = slice(span, startCut, finish);
  const strip = (sequence: Sample[], width: (s: number) => number, tip?: Marker) => {
    const [left, right] = rails(sequence, s => width(s) / 2, ink.join === "miter" ? bodyLimits.miterRatio : 1);
    if (!tip) return [...left, ...right.reverse()];
    const neck = times(normal(tip.tangent), width(sequence.at(-1)!.s) / 2);
    left[left.length - 1] = add(tip.base, neck);
    right[right.length - 1] = sub(tip.base, neck);
    const shoulderShift = tip.shape === "broad" ? 0.20 : 0;
    const shoulderRun = (side: 1 | -1, entry: Point) => {
      const edge = shoulder(tip, side, shoulderShift);
      if (!tip.shoulder || tip.shoulder === "defined")
        return shoulderShift ? [shoulder(tip, side), edge] : [edge];
      // Sample the small transition independently from the authored curve and endpoint.
      const control = tip.shoulder === "blended" ? mix(entry, shoulder(tip, side), 0.62)
        : sub(shoulder(tip, side), times(tip.tangent, tip.length * 0.27));
      return Array.from({ length: 4 }, (_, index) => {
        const t = (index + 1) / 4;
        return mix(mix(entry, control, t), mix(control, edge, t), t);
      });
    };
    return [...left, ...shoulderRun(1, left.at(-1)!), tip.tip,
      ...shoulderRun(-1, right.at(-1)!).reverse(), ...right.reverse()];
  };
  const nodes: SvgNode[] = [];
  if (loft) nodes.push(line(straight.samples.map(sample => sample.p), "#233b4d", Math.max(0.9, 1.3 * scale),
    { strokeDasharray: fmt(5 * scale) + " " + fmt(5 * scale), opacity: 0.75, "data-ground-reference": 1 }));
  if (corridor) {
    const width = body.widthMetres * view.scale, [left, right] = rails(samples, () => width / 2);
    nodes.push(filled([...left, ...right.slice().reverse()], color, { fillOpacity: body.fillOpacity }));
    for (const rail of [left, right]) nodes.push(line(rail, color, Math.max(0.8, 1.4 * scale),
      { strokeDasharray: fmt(6 * scale) + " " + fmt(4 * scale), opacity: 0.8 }));
  } else if (body?.kind === "chevrons") {
    const available = finish - startCut;
    const gap = Math.max(body.spacingPx * scale, available / bodyLimits.maxRepeats);
    const count = Math.min(bodyLimits.maxRepeats, Math.max(1, Math.floor(available / gap)));
    for (let i = 0; i < count; i++) {
      const s = startCut + (i + 0.71) * available / count;
      const p = pointAt(span, s), tangent = unit(sub(pointAt(span, s + 1), pointAt(span, s - 1)));
      const inset = Math.min(gap * 0.52, s - startCut);
      const width = Math.min(widths(s) * (0.52 + (s / total) * 0.48), inset * 2);
      const chevron = marker(p, tangent, { shape: "chevron", lengthPx: inset, widthPx: width }, 1, inset);
      nodes.push(...arrowMark(chevron, color, scale).map(node => ({ ...node, attrs: {
        ...Object.fromEntries(Object.entries(node.attrs).filter(([key]) => !key.startsWith("data-"))),
        fill: color, opacity: 0.55 + s / total * 0.45, "data-repeat": i + 1,
      } })));
    }
  } else if (body?.kind === "trail") {
    const limit = Math.min(bodyLimits.gradientBands, Math.max(1, Math.ceil((finish - startCut) / 4)));
    // A tiny overlap maintains coverage at shared subpixel band edges in SVG and PDF rasterisers.
    for (let i = 0; i < limit; i++) {
      const left = startCut + (finish - startCut) * i / limit;
      const right = startCut + (finish - startCut) * (i + 1) / limit;
      const t = (i + 0.55) / limit;
      nodes.push(filled(strip(slice(span, left, Math.min(right + 0.25, finish)), widths),
        shade(body.tailColor, color, t), { fillOpacity: body.tailOpacity + (1 - body.tailOpacity) * t }));
    }
  } else if (body?.kind === "ribbon" || body?.kind === "channel" || body?.kind === "bevel") {
    const outline = strip(samples, atMostHead, mergedHead);
    // Tight offsets are checked above. For branches inspect the open centreline
    // here, since merged shoulders and hollow tips may intentionally fold at the neck.
    if (separateCasing ? crossesOutline(samples.map(sample => sample.p), false) : inspectOutline && crossesOutline(outline))
      return fallback("crossing-outline");
    if (body.kind === "channel" && finish - startCut > body.wallPx * scale * 6 &&
      widths(startCut) > Math.max(body.wallPx * scale, compact ? 1.0 : 0) * 2.1 && widths(finish) > Math.max(body.wallPx * scale, compact ? 1.0 : 0) * 2.1) {
      const wall = Math.max(body.wallPx * scale, compact ? 1.0 : 0);
      const inner = mergedHead && mergedHead.width > wall * 3 && mergedHead.length > wall * 3
        ? { ...mergedHead, tip: sub(mergedHead.tip, times(mergedHead.tangent, wall * 2)),
          width: mergedHead.width - wall * 2.8, base: add(mergedHead.base, times(mergedHead.tangent, wall * 0.65)) }
        : undefined;
      const innerEnd = inner ? finish : finish - wall;
      const hole = strip(slice(span, startCut + wall, innerEnd), s => Math.min(atMostHead(s) - wall * 2, inner?.width ?? Infinity), inner);
      nodes.push({ tag: "path", attrs: { d: pathData(outline) + " Z " + pathData(hole) + " Z",
        fill: color, fillRule: "evenodd", "data-channel": 1 } });
      if (ink.outline?.opacity) nodes.push({ tag: "path", attrs: { d: pathData(outline) + " Z", fill: "none", ...casing(ink, scale) } });
    } else {
      nodes.push(filled(outline, body.kind === "bevel" ? shade(color, "#123747", 0.35) : color, casing(ink, scale)));
      if (body.kind === "bevel") {
        const face = mergedHead ? { ...mergedHead, width: mergedHead.width * 0.78,
          tip: sub(mergedHead.tip, times(mergedHead.tangent, 1.4 * scale)) } : undefined;
        nodes.push(filled(strip(samples, s => (1 - body.depth) * atMostHead(s), face), color));
        const [edge, inner] = rails(samples, s => atMostHead(s) * 0.29);
        nodes.push(line(edge.map((p, index) => mix(p, inner[index], 0.09)), shade(color, "#ffffff", 0.65),
          Math.max(0.85, body.depth * scale * 5), { opacity: 0.75 }));
      }
    }
  } else {
    const width = widths(0), points = samples.map(sample => sample.p);
    const dashes = { solid: [], dash: [4, 2.5], dot: [0.12, 2.5], "dash-dot": [4, 2, 0.12, 2], "double-line": [] }[ink.pattern];
    const period = dashes.reduce((sum, n) => sum + n * width, 0);
    const pattern: SvgNode["attrs"] = !body && period ? {
      strokeDasharray: dashes.map(n => fmt(n * width)).join(" "), strokeDashoffset: (run.prefix + startCut) % period,
    } : {};
    const railPair = !body && ink.pattern === "double-line";
    const outline = ink.outline;
    for (const rail of railPair ? rails(samples, () => width * 0.32) : [points]) {
      const thick = railPair ? width * 0.28 : width;
      const attrs = { ...pattern, strokeLinecap: (start || end) && ink.pattern !== "dot" ? "butt" : ink.cap };
      if (outline && outline.opacity) nodes.push(line(rail, outline.color, thick + outline.widthPx * scale * 2,
        { ...attrs, opacity: outline.opacity, ...(separateCasing && { "data-branch-casing": 1 }) }));
      nodes.push(line(rail, color, thick, attrs));
    }
    if (block) {
      const bars = body.ends === "both" ? [[inkStart, run.startTangent], [inkEnd, run.endTangent]] : [[inkEnd, run.endTangent]];
      for (const [p, tangent] of bars) {
        const offset = times(normal(tangent), Math.min(body.barPx * scale / 2, total * 0.46));
        nodes.push(line([sub(p, offset), add(p, offset)], color, width, { "data-block-cap": 1 }));
      }
    }
  }
  if (start) nodes.push(...arrowMark(start, color, scale));
  if (end && !mergedHead) nodes.push(...arrowMark(end, color, scale));
  if (mergedHead) {
    nodes[0].attrs["data-path-tip"] = xy(mergedHead.tip);
    nodes[0].attrs["data-path-head"] = mergedHead.shape;
  }
  return nodes;
}

/** Structural owner and paint runs come from the full topology before presentation reveal. */
export function paintBodies(path: TacticalPath, view: Projection, scale: number, compact: boolean, reveal?: readonly string[], inspectOutline = false) {
  const { nodes, outgoing, incoming, owner, shown, appearance } = resolvePathPaint(path, reveal);
  const terminals = new Set(path.options.map(option => option.terminal));
  const edgePlans = new Map(path.segments.map(edge => {
    const branch = owner.get(edge.to)?.id;
    const ink = compactAppearance(appearance(edge), scale, compact);
    const body = ink.body ?? null;
    const cubic = controls(nodes.get(edge.from)!.position, nodes.get(edge.to)!.position, edge).map(p => worldToScreen(p, view)) as ReturnType<typeof controls>;
    const p = edge.kind === "line" ? [cubic[0], cubic[3]]
      : Array.from({ length: bodyLimits.samplesPerSegment + 1 }, (_, index) =>
        divide(cubic, index / bodyLimits.samplesPerSegment)[0][3]);
    const direction = (end: boolean) => {
      const points = end ? cubic.slice().reverse() : cubic;
      return unit(sub(points[0], points.slice(1).find(p => len(sub(p, points[0])) > 1e-6) ?? points[3]));
    };
    return [edge.id, { edge, branch, ink, body, p, length: measure(p).total,
      signature: JSON.stringify([branch, ink]), startTangent: direction(false), endTangent: direction(true) }];
  }));
  const prefix = new Map([[path.root, 0]]);
  const stack = [path.root];
  while (stack.length) {
    const id = stack.pop()!;
    for (const edge of outgoing.get(id)!) {
      prefix.set(edge.to, prefix.get(id)! + edgePlans.get(edge.id)!.length);
      stack.push(edge.to);
    }
  }
  const rootEdges = outgoing.get(path.root)!;
  const rootEdge = rootEdges[0]?.id;
  const rootFork = rootEdges.length > 1;
  const joins = path.options.length > 1;
  const authoredOpacity = path.segments.map(edge => edgePlans.get(edge.id)!.ink.opacity);
  const commonOpacity = authoredOpacity.every(alpha => alpha === authoredOpacity[0]) ? authoredOpacity[0] : undefined;
  const runs: SvgNode[] = [];
  const fallbackEdges = new Set<string>();
  for (const item of edgePlans.values()) {
    if (!shown.has(item.edge.to)) continue;
    const parent = incoming.get(item.edge.from);
    if (parent && outgoing.get(item.edge.from)!.length === 1 && edgePlans.get(parent.id)!.signature === item.signature) continue;
    const p = item.p.slice(), ids = [item.edge.id];
    let last = item;
    for (;;) {
      const next = outgoing.get(last.edge.to)!;
      const candidate = next.length === 1 ? edgePlans.get(next[0].id) : undefined;
      if (!candidate || candidate.signature !== item.signature) break;
      ids.push(candidate.edge.id);
      p.push(...candidate.p.slice(1));
      last = candidate;
    }
    const children = renderRun({ p, prefix: prefix.get(item.edge.from)!, ink: item.ink, body: item.body,
      start: !rootFork && item.edge.id === rootEdge ? displayHead(path.appearance.startHead, scale, compact) : null,
      end: terminals.has(last.edge.to) ? last.ink.endHead : null,
      startTangent: item.startTangent, endTangent: last.endTangent }, view, scale, compact, inspectOutline, joins);
    if (joins && children.some(child => child.attrs["data-flex-fallback"])) for (const id of ids) fallbackEdges.add(id);
    runs.push({ tag: "g", attrs: { "data-path-segments": ids.join(" "), "data-path-body": item.body?.kind ?? "stroke",
      ...(item.branch ? { "data-path-option": item.branch } : {}), opacity: item.ink.opacity }, children: bodyEffects(children, item.ink, scale) });
  }
  if (!joins) return runs;

  const joints: SvgNode[] = [];
  for (const [id, node] of nodes) {
    const stem = incoming.get(id);
    if (!stem || !shown.has(id) || outgoing.get(id)!.length < 2) continue;
    const { ink, body } = edgePlans.get(stem.id)!;
    if (!ink.opacity) continue;
    // The incoming stem owns the join even when only one of its destinations is revealed.
    const width = !fallbackEdges.has(stem.id) && body && "profile" in body
      ? profileWidth(body.profile, body.widthPx * scale, 1) : ink.strokeWidthPx * scale;
    const at = worldToScreen(node.position, view);
    const color = compact && ink.body?.kind === "channel" ? shade(ink.color, "#ffffff", 0.24) : ink.color;
    const patch: SvgNode = { tag: "circle", attrs: { cx: at.x, cy: at.y, r: width / 2,
      fill: color, ...casing(ink, scale), "data-branch-junction": id } };
    joints.push({ tag: "g", attrs: { opacity: ink.opacity }, children: bodyEffects([patch], ink, scale) });
  }
  const start = rootFork && shown.has(path.root) && displayHead(path.appearance.startHead, scale, compact);
  if (start) {
    const first = edgePlans.get(rootEdges[0].id)!;
    const ink = path.appearance;
    const head = marker(first.p[0], first.startTangent, start, scale, first.length * .54);
    if (ink.opacity && head.length > .15)
      runs.push({ tag: "g", attrs: { opacity: ink.opacity }, children: bodyEffects(arrowMark(head, ink.color, scale), ink, scale) });
  }
  return compositeBranchRuns([...joints, ...runs], start && path.appearance.opacity !== commonOpacity ? undefined : commonOpacity);
}



/** Paint casings and effects behind every face so fork caps cannot cut across another run. */
function compositeBranchRuns(runs: SvgNode[], commonOpacity: number | undefined): SvgNode[] {
  const groupAlpha = commonOpacity ?? 1;
  const effects = new Map<string, SvgNode>(), casings: SvgNode[] = [], faces: SvgNode[] = [];
  for (const run of runs) {
    const opacity = commonOpacity === undefined ? Number(run.attrs.opacity) : 1;
    const face: SvgNode[] = [], rim: SvgNode[] = [];
    const pass = new Map<string, number>();
    for (const child of run.children ?? []) {
      if (child.attrs["data-path-effect"]) {
        const alpha = Number(child.attrs.opacity) * opacity;
        const kind = String(child.attrs["data-path-effect"]), index = pass.get(kind) ?? 0;
        pass.set(kind, index + 1);
        const signature = JSON.stringify([kind, index, child.attrs.transform ?? "", alpha,
          child.children?.[0]?.attrs.stroke]);
        const layer = effects.get(signature) ?? { ...child, attrs: { ...child.attrs, opacity: alpha }, children: [] };
        layer.children!.push(...(child.children ?? []));
        effects.set(signature, layer);
      } else if (child.attrs["data-branch-casing"] || child.attrs.fill === "none" && child.tag === "path" && child.attrs.strokeOpacity) {
        rim.push(child);
      } else if (child.attrs.fill && child.attrs.fill !== "none" && child.attrs.strokeOpacity) {
        const { stroke, strokeWidth, strokeOpacity, strokeLinejoin, ...attrs } = child.attrs;
        const decoration = Object.fromEntries(Object.entries(attrs).filter(([name]) => !name.startsWith("data-")));
        rim.push({ ...child, attrs: { ...decoration, fill: "none", stroke, strokeWidth, strokeOpacity, strokeLinejoin } });
        face.push({ ...child, attrs });
      } else face.push(child);
    }
    if (rim.length) casings.push({ tag: "g", attrs: { opacity }, children: rim });
    if (face.length) faces.push({ ...run, attrs: { ...run.attrs, opacity }, children: face });
  }
  return [{ tag: "g", attrs: { opacity: groupAlpha, "data-branch-composite": 1 },
    children: [...[...effects.values()].sort((a, b) => String(a.attrs["data-path-effect"]).localeCompare(String(b.attrs["data-path-effect"]))), ...casings, ...faces] }];
}

/** Test crossings between nonadjacent edges of a centreline or outline. */
function crossesOutline(outline: Point[], closed = true) {
  const points = outline.filter((p, i) => i === 0 || len(sub(p, outline[i - 1])) > 1e-7);
  if (closed && points.length > 1 && len(sub(points[0], points.at(-1)!)) < 1e-7) points.pop();
  const edges = closed ? points.length : points.length - 1;
  const side = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  for (let i = 0; i < edges; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    for (let j = i + 2; j < edges - (closed && i === 0 ? 1 : 0); j++) {
      const c = points[j], d = points[(j + 1) % points.length];
      if (Math.max(a.x,b.x) < Math.min(c.x,d.x) || Math.max(c.x,d.x) < Math.min(a.x,b.x) ||
        Math.max(a.y,b.y) < Math.min(c.y,d.y) || Math.max(c.y,d.y) < Math.min(a.y,b.y)) continue;
      const abC = side(a, b, c), abD = side(a, b, d), cdA = side(c, d, a), cdB = side(c, d, b);
      if (abC * abD < -1e-10 && cdA * cdB < -1e-10) return true;
      if (Math.max(Math.abs(abC), Math.abs(abD), Math.abs(cdA), Math.abs(cdB)) < 1e-9) {
        const axis = Math.abs(a.x - b.x) > Math.abs(a.y - b.y) ? "x" : "y";
        if (Math.min(Math.max(a[axis], b[axis]), Math.max(c[axis], d[axis])) -
          Math.max(Math.min(a[axis], b[axis]), Math.min(c[axis], d[axis])) > 1e-7) return true;
      }
    }
  }
  return false;
}

/** Unsafe offsets fall back to a thin native stroke while retaining the exact plan and tip. */
function hasUnsafeTurn(span: Span, radius: number) {
  for (let index = 1; index + 1 < span.samples.length; index++) {
    const a = span.samples[index - 1].p, b = span.samples[index].p, c = span.samples[index + 1].p;
    const ab = sub(b, a), bc = sub(c, b), ac = sub(c, a);
    const before = unit(ab), after = unit(bc);
    const dot = before.x * after.x + before.y * after.y;
    const cross = Math.abs(ab.x * bc.y - ab.y * bc.x);
    if (dot < -.55 || (cross > 1e-8 && len(ab) * len(bc) * len(ac) / (2 * cross) < radius * 1.1)) return true;
  }
  return false;
}

function bodyEffects(nodes: SvgNode[], ink: StrokeAppearance, scale: number) {
  if (!ink.shadow?.opacity && !ink.halo?.opacity) return nodes;
  const effects: SvgNode[] = [];
  const copy = (color: string, opacity: number, expansion: number, effect: "halo" | "shadow", transform?: string) => {
    const children = nodes.filter(n => !n.attrs["data-ground-reference"]).map(({ tag, attrs }) => ({
      tag, attrs: { ...Object.fromEntries(Object.entries(attrs).filter(([name]) => !name.startsWith("data-"))),
        ...(attrs.fill && attrs.fill !== "none" ? { fill: color } : {}), stroke: color, strokeOpacity: 1,
        strokeWidth: Number(attrs.strokeWidth ?? 0) + expansion * 2, strokeLinejoin: "round", pointerEvents: "none",
      },
    }));
    effects.push({ tag: "g", attrs: { opacity, pointerEvents: "none", "data-path-effect": effect,
      ...(transform ? { transform } : {}) }, children });
  };
  if (ink.halo?.opacity) copy(ink.halo.color, ink.halo.opacity, ink.halo.widthPx * scale, "halo");
  const shadow = ink.shadow;
  if (shadow?.opacity) {
    const passes = shadow.softnessPx > 0 ? 4 : 1;
    for (let pass = passes - 1; pass >= 0; pass--) copy(shadow.color, shadow.opacity / passes,
      shadow.softnessPx * scale * pass / passes, "shadow",
      "translate(" + fmt(shadow.offsetX * scale) + " " + fmt(shadow.offsetY * scale) + ")");
  }
  return [...effects, ...nodes];
}
