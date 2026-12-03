import { type TacticalScene, type TacticalEntity, type FieldContext, type TrainingArea } from "../domain/tactical-scene";
import { prepareScene, type AnnotationTrack, type Point } from "./evaluate";
import { translateScene } from "./translate";

export type History<T = TacticalScene> = { past: T[]; present: T; future: T[] };

/** Keep at most fifty immutable undo snapshots; a new edit invalidates redo. */
export function recordSnapshot<T>(history: History<T>, next: T, before = history.present): History<T> {
  if (JSON.stringify(next) === JSON.stringify(before)) return { ...history, present: next };
  return { past: [...history.past, structuredClone(before)].slice(-50), present: next, future: [] };
}
export function recordEdit(history: History, next: TacticalScene, before = history.present): History {
  return recordSnapshot(history, prepareScene(next), before);
}
/** Undo/redo swaps snapshots without allocating or publishing saved revisions. */
export function travel<T>(history: History<T>, direction: "undo" | "redo"): History<T> {
  if (direction === "undo") return history.past.length ? { past: history.past.slice(0, -1), present: history.past.at(-1)!, future: [history.present, ...history.future] } : history;
  return history.future.length ? { past: [...history.past, history.present].slice(-50), present: history.future[0], future: history.future.slice(1) } : history;
}
/** Translate selected anchors and every associated movement keyframe; static annotations retain their stage timing. */
export function moveObjects(source: TacticalScene, selected: string[], dx: number, dy: number, stageId?: string): TacticalScene {
  const scene = structuredClone(source), move = (p: Point) => ({ x: p.x + dx, y: p.y + dy });
  const entities = new Set(selected.filter((s) => s.startsWith("entity:")).map((s) => s.slice(7)));
  scene.entities.forEach((e) => { if (entities.has(e.id)) e.position = move(e.position); });
  scene.stages.forEach((s, index) => s.tracks.forEach((t) => {
    if (t.kind !== "annotation") { if (entities.has(t.entityId)) t.keyframes.forEach((f) => { f.position = move(f.position); }); }
    else if ((stageId ? s.id === stageId : index === 0) && selected.includes(`annotation:${t.id}`)) {
      const a = t.annotation;
      if (a.kind === "arrow") { a.from = move(a.from); a.to = move(a.to); }
      else if (a.kind === "area") a.area.origin = move(a.area.origin);
      else if (a.kind === "path") a.nodes.forEach(node => { node.position = move(node.position); });
      else a.position = move(a.position);
    }
  }));
  return prepareScene(scene);
}
/** Remove selected objects and their motion tracks while leaving unrelated stages and annotations unchanged. */
export function removeObjects(source: TacticalScene, selected: string[], stageId?: string): TacticalScene {
  const scene = structuredClone(source), ids = new Set(selected.filter((s) => s.startsWith("entity:")).map((s) => s.slice(7)));
  scene.entities = scene.entities.filter((e) => !ids.has(e.id));
  scene.stages.forEach((s, index) => { s.tracks = s.tracks.filter((t) => t.kind === "annotation" ? (stageId ? s.id !== stageId : index !== 0) || !selected.includes(`annotation:${t.id}`) : !ids.has(t.entityId)); if (s.hiddenEntityIds) s.hiddenEntityIds = s.hiddenEntityIds.filter((id) => !ids.has(id)); });
  return prepareScene(scene);
}
/** Snap in world metres, with optional nearest object anchors taking precedence within the supplied world tolerance. */
export function snapPoint(point: Point, scene: TacticalScene, selected: string[], grid: number | null, objects: boolean, tolerance: number): Point {
  if (objects) {
    const near = scene.entities.filter((e) => !selected.includes(`entity:${e.id}`)).map((e) => ({ point: e.position, distance: Math.hypot(e.position.x - point.x, e.position.y - point.y) })).sort((a, b) => a.distance - b.distance)[0];
    if (near && near.distance <= tolerance) return { ...near.point };
  }
  return grid ? { x: Math.round(point.x / grid) * grid, y: Math.round(point.y / grid) * grid } : { ...point };
}
/** Align or distribute selected entity centres in metres, preserving their movement paths by the same translation. */
export function arrangeObjects(source: TacticalScene, selected: string[], axis: "x" | "y", distribute = false, spacing?: number): TacticalScene {
  const items = source.entities.filter((e) => selected.includes(`entity:${e.id}`)).sort((a, b) => a.position[axis] - b.position[axis]);
  if (items.length < 2) return source;
  if (spacing !== undefined && (!Number.isFinite(spacing) || spacing <= 0 || spacing > 1000)) throw new Error("Spacing must be between 0 and 1000 metres");
  let result = source;
  const minimum = items[0].position[axis], maximum = items.at(-1)!.position[axis];
  items.forEach((e, i) => {
    const value = distribute ? minimum + i * (spacing ?? (maximum - minimum) / (items.length - 1)) : (minimum + maximum) / 2;
    result = moveObjects(result, [`entity:${e.id}`], axis === "x" ? value - e.position.x : 0, axis === "y" ? value - e.position.y : 0);
  });
  return result;
}
/** Convert spaces only after an explicit coach action; the inverse translation plus prior field/context restores the source. */
export function convertSpace(source: TacticalScene, origin: Point, field: TacticalScene["field"], context: FieldContext, toPitch: boolean): TacticalScene {
  if (!Number.isFinite(origin.x) || !Number.isFinite(origin.y)) throw new Error("Conversion anchor must be finite");
  const moved = translateScene(source, toPitch ? origin.x : -origin.x, toPitch ? origin.y : -origin.y);
  return prepareScene({ ...moved, field: { ...field }, context });
}
/** Add a compact numbered player, a ball or one of the existing equipment kinds at a world anchor. */
export function addEntity(source: TacticalScene, at: Point, kind: "player" | "ball" | TacticalEntityEquipment, team: "a" | "b" | "neutral", allocate = () => crypto.randomUUID()): TacticalScene {
  const scene = structuredClone(source), id = allocate(), base = { id, position: { ...at }, headingDegrees: team === "b" ? 180 : 0 };
  if (kind === "player") {
    const used = new Set(scene.entities.flatMap((e) => e.kind === "player" && e.team === team ? [e.number] : [])), number = Array.from({ length: 99 }, (_, i) => i + 1).find((n) => !used.has(n));
    if (!number) throw new Error("Team already has numbers 1–99");
    scene.entities.push({ ...base, kind, team, number, positionLabel: null });
  } else if (kind === "ball") scene.entities.push({ ...base, kind });
  else scene.entities.push({ ...base, kind: "equipment", equipment: kind });
  return prepareScene(scene);
}
export type TacticalEntityEquipment = Extract<TacticalEntity, { kind: "equipment" }>["equipment"];
export type ArrowAnnotation = Extract<AnnotationTrack["annotation"], { kind: "arrow" }>;

/** Change only the chosen arrow in its own stage. Coordinates remain in world metres. */
export function reviseArrow(source: TacticalScene, stageId: string, id: string, change: Partial<Omit<ArrowAnnotation, "kind">>): TacticalScene {
  const scene = structuredClone(source);
  const track = scene.stages.find(stage => stage.id === stageId)?.tracks.find(item => item.id === id);
  if (track?.kind !== "annotation" || track.annotation.kind !== "arrow") throw new Error("Select an arrow in its authored stage.");
  const arrow = { ...track.annotation, ...change };
  if (Math.hypot(arrow.to.x - arrow.from.x, arrow.to.y - arrow.from.y) <= .000001) throw new Error("Arrow endpoints must be separate.");
  track.annotation = arrow;
  return prepareScene(scene);
}

/** Author static overlays in the first stage without flattening existing animation stages or changing durations. */
export function addAnnotation(source: TacticalScene, annotation: { kind: "arrow"; from: Point; to: Point; movement: "pass" | "run" | "press" | "rotation" } | { kind: "area"; area: TrainingArea; label: string } | { kind: "note"; position: Point; text: string }, allocate = () => crypto.randomUUID(), stageId?: string): TacticalScene {
  const scene = structuredClone(source);
  if (!scene.stages.length) scene.stages.push({ id: allocate(), title: "Static diagram", durationSeconds: 1, tracks: [] });
  const stage = stageId ? scene.stages.find((s) => s.id === stageId) : scene.stages[0];
  if (!stage) throw new Error("Select an existing stage");
  stage.tracks.push({ id: allocate(), kind: "annotation", visibleFrom: 0, visibleUntil: stage.durationSeconds, annotation: structuredClone(annotation) });
  return prepareScene(scene);
}
