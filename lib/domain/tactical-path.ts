import { z } from "zod";
import { duplicateIds, idSchema } from "./common";
import { appearanceOverrideSchema, appearanceSchema, PAINT_LIMITS } from "./tactical-appearance";
import { bodyLimits } from "./tactical-body";

export const pointSchema = z.strictObject({ x: z.number().finite(), y: z.number().finite() });
export const RENDER_LIMITS = { entities: 512, stages: 128, tracks: 4096, keyframes: 16_384, coordinate: 10_000, duration: 21_600 } as const;

export const PATH_LIMITS = Object.freeze({
  nodes: 64, segments: 63, options: 16, label: 80,
  pathsPerScene: 128, nodesPerScene: 2_048, segmentsPerScene: 1_984, optionsPerScene: 512, sceneWork: 24_576,
  scenesPerSnapshot: 2_048, snapshotWork: 131_072, snapshotBytes: 10 * 1024 * 1024,
});
const movement = z.enum(["pass", "run", "press", "rotation"]);
const nodeSchema = z.strictObject({
  id: idSchema, position: pointSchema, point: z.enum(["corner", "smooth"]),
});
const segmentEndpoints = { id: idSchema, from: idSchema, to: idSchema };
const segmentSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...segmentEndpoints, kind: z.literal("line") }),
  z.strictObject({ ...segmentEndpoints, kind: z.literal("cubic"), fromControl: pointSchema, toControl: pointSchema }),
]);
const optionSchema = z.strictObject({
  id: idSchema, terminal: idSchema, label: z.string().min(1).max(PATH_LIMITS.label).optional(),
  role: z.enum(["preferred", "alternative"]).optional(), appearance: appearanceOverrideSchema.optional(),
});
const pathShape = z.strictObject({
  kind: z.literal("path"), movement, root: idSchema,
  nodes: z.array(nodeSchema).min(2).max(PATH_LIMITS.nodes),
  segments: z.array(segmentSchema).min(1).max(PATH_LIMITS.segments),
  options: z.array(optionSchema).min(1).max(PATH_LIMITS.options),
  appearance: appearanceSchema,
  sharedAppearance: appearanceOverrideSchema.optional(),
  segmentOverrides: z.array(z.strictObject({ segment: idSchema, appearance: appearanceOverrideSchema })).max(PATH_LIMITS.segments).optional(),
  layer: z.number().int().min(-PAINT_LIMITS.layers).max(PAINT_LIMITS.layers).optional(),
});

export type TacticalPath = z.infer<typeof pathShape>;
export type PathNode = TacticalPath["nodes"][number];
export type PathSegment = TacticalPath["segments"][number];
export type PathOption = TacticalPath["options"][number];
export type Point = z.infer<typeof pointSchema>;

export function pathIndex(path: Pick<TacticalPath, "nodes" | "segments">) {
  const nodes = new Map(path.nodes.map(node => [node.id, node]));
  const incoming = new Map(path.segments.map(segment => [segment.to, segment]));
  const outgoing = new Map(path.nodes.map(node => [node.id, [] as PathSegment[]]));
  for (const segment of path.segments) outgoing.get(segment.from)?.push(segment);
  return { nodes, incoming, outgoing };
}

function pointInsideLimit(point: Point) {
  return Math.abs(point.x) <= RENDER_LIMITS.coordinate && Math.abs(point.y) <= RENDER_LIMITS.coordinate;
}

export const pathSchema = pathShape.superRefine((path, ctx) => {
  const issue = (field: string, message: string) => ctx.addIssue({ code: "custom", path: [field], message });
  if (duplicateIds(path.nodes) || duplicateIds(path.segments) || duplicateIds(path.options)) {
    issue("nodes", "Node, segment and option IDs must be unique within their collections.");
    return;
  }
  const segmentIds = new Set(path.segments.map(segment => segment.id));
  const overrides = path.segmentOverrides ?? [];
  if (new Set(overrides.map(override => override.segment)).size !== overrides.length ||
      overrides.some(override => !segmentIds.has(override.segment)))
    issue("segmentOverrides", "Each explicit style must reference one unique existing segment.");
  const { nodes, incoming, outgoing } = pathIndex(path);
  if (!nodes.has(path.root) || incoming.has(path.root) || incoming.size !== path.nodes.length - 1 ||
      path.segments.length !== incoming.size || path.segments.some(edge => !nodes.has(edge.from) || !nodes.has(edge.to))) {
    issue("segments", "Require one parent per nonroot node and existing endpoints.");
    return;
  }
  const reached = new Set<string>();
  const pending = [path.root];
  while (pending.length) {
    const id = pending.pop()!;
    if (reached.has(id)) break;
    reached.add(id);
    for (const edge of outgoing.get(id)!) pending.push(edge.to);
  }
  if (reached.size !== nodes.size) issue("segments", "Every node must be reachable from the root without cycles.");
  const leaves = path.nodes.filter(node => outgoing.get(node.id)!.length === 0);
  const terminals = new Set(path.options.map(option => option.terminal));
  if (terminals.size !== path.options.length || leaves.length !== terminals.size || leaves.some(node => !terminals.has(node.id)) ||
      path.options.filter(option => option.role === "preferred").length > 1 ||
      path.options.some(option => option.label !== undefined && !option.label.trim())) {
    issue("options", "Require one option per leaf, valid labels and at most one preferred option.");
  }
  for (const node of path.nodes) {
    if (!pointInsideLimit(node.position)) issue("nodes", "Path coordinates exceed renderer limits.");
    if (node.point !== "smooth") continue;
    const before = incoming.get(node.id);
    const [after, sibling] = outgoing.get(node.id)!;
    if (before?.kind !== "cubic" || after?.kind !== "cubic" || sibling) {
      issue("nodes", "A smooth point must join two cubic segments without a fork.");
      continue;
    }
    const a = before.toControl, b = after.fromControl;
    const norm = Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y);
    // Zero guide handles can occur on an exact subdivision at a stationary point.
    if (norm > 1e-12 && (Math.abs(a.x * b.y - a.y * b.x) > norm * 1e-8 || a.x * b.x + a.y * b.y > 0))
      issue("nodes", "A smooth point requires aligned handles on opposite sides.");
  }
  for (const edge of path.segments) {
    const a = nodes.get(edge.from)!.position, b = nodes.get(edge.to)!.position;
    if (Math.hypot(b.x - a.x, b.y - a.y) <= 1e-6) issue("segments", "A segment needs distinct endpoints.");
    if (edge.kind === "cubic" && (!pointInsideLimit({ x: a.x + edge.fromControl.x, y: a.y + edge.fromControl.y }) ||
        !pointInsideLimit({ x: b.x + edge.toControl.x, y: b.y + edge.toControl.y }))) {
      issue("segments", "Cubic control points exceed renderer limits.");
    }
  }
});

const rawArray = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/** Bound walks and geometry before Zod clones the arrays. */
export function preflightScene(input: unknown): number {
  const scene = record(input), stages = rawArray(scene.stages);
  if (scene.schemaVersion === "1.0") {
    for (const stage of stages) for (const track of rawArray(record(stage).tracks)) {
      const raw = record(track);
      if (raw.kind === "annotation" && record(raw.annotation).kind === "path")
        throw new RangeError("Tactical paths require schemaVersion 1.1");
    }
    return 0;
  }
  if (scene.schemaVersion !== "1.1") return 0;
  if (stages.length > RENDER_LIMITS.stages || rawArray(scene.entities).length > RENDER_LIMITS.entities)
    throw new RangeError("Scene exceeds entity or stage budget.");
  let tracks = 0, paths = 0, nodes = 0, segments = 0, options = 0, keyframes = 0, work = 0;
  for (const stage of stages) {
    const rawStage = record(stage), list = rawArray(rawStage.tracks);
    if (rawArray(rawStage.hiddenEntityIds).length > RENDER_LIMITS.entities) throw new RangeError("Stage visibility exceeds renderer limits.");
    tracks += list.length;
    if (tracks > RENDER_LIMITS.tracks) throw new RangeError("Scene exceeds track budget.");
    for (const track of list) {
      const raw = record(track), geometry = record(raw.annotation);
      keyframes += rawArray(raw.keyframes).length;
      if (keyframes > RENDER_LIMITS.keyframes) throw new RangeError("Scene exceeds keyframe budget.");
      if (raw.kind !== "annotation" || geometry.kind !== "path") continue;
      const n = rawArray(geometry.nodes), s = rawArray(geometry.segments), o = rawArray(geometry.options);
      if (n.length > PATH_LIMITS.nodes || s.length > PATH_LIMITS.segments || o.length > PATH_LIMITS.options)
        throw new RangeError("Path exceeds its geometry budget.");
      paths++; nodes += n.length; segments += s.length; options += o.length;
      const overrides = rawArray(geometry.segmentOverrides);
      if (overrides.length > PATH_LIMITS.segments) throw new RangeError("Too many segment appearance overrides.");
      // Worst-case accounting is independent of reveal. One option or segment may request all effects.
      const styles = [geometry.appearance, geometry.sharedAppearance, ...o.map(item => record(item).appearance),
        ...overrides.map(item => record(item).appearance)].map(record);
      const rails = styles.some(style => style.pattern === "double-line");
      const shaped = styles.some(style => style.body != null);
      const shapedWork = shaped ? bodyLimits.samplesPerSegment * 2 + bodyLimits.gradientBands + bodyLimits.maxRepeats : 0;
      const layers = Number(styles.some(style => style.halo != null)) + Number(styles.some(style => style.outline != null)) +
        (styles.some(style => style.shadow != null) ? PAINT_LIMITS.shadowPasses : 0);
      work += n.length + (o.length + 1) * (4 + layers * 2) +
        s.reduce<number>((sum, edge) => sum + (record(edge).kind === "cubic" ? 12 : 1) +
          (rails ? PAINT_LIMITS.curveSamples + 2 : 0) + layers * (rails ? 2 : 1) + shapedWork * (1 + layers), 0);
      if (paths > PATH_LIMITS.pathsPerScene || nodes > PATH_LIMITS.nodesPerScene ||
          segments > PATH_LIMITS.segmentsPerScene || options > PATH_LIMITS.optionsPerScene || work > PATH_LIMITS.sceneWork)
        throw new RangeError("Scene exceeds its aggregate path budget.");
    }
  }
  return work;
}
