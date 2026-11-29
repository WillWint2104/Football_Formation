import test from "node:test";
import assert from "node:assert/strict";
import { pathSchema, type Point } from "../../lib/domain/tactical-path";
import { arrowAppearanceDefaults, arrowAppearanceKey, asArrowPath } from "../../lib/tactical/arrow-appearance-preview";
import { drawScene, serializeDrawing } from "../../lib/tactical/drawing";
import { editorExamples } from "../../lib/tactical/editor-examples";
import { flexPointMode, insertFlexPoint, moveFlexHandle, nearestFlexSegment, removeFlexPoint, segmentControls,
  setFlexSegmentKind, straightFlexGeometry, translateFlexPath } from "../../lib/tactical/flex-geometry";
import { divide } from "../../lib/tactical/path-geometry";
import { worldToScreen } from "../../lib/tactical/viewport";

const arrow = { kind: "arrow", movement: "run", from: { x: 2, y: 8 }, to: { x: 10, y: 4 } } as const;
const ink = arrowAppearanceDefaults(arrow.movement);
const sample = (cubic: ReturnType<typeof segmentControls>, t: number) => divide(cubic, t)[0][3];
function near(a: Point, b: Point) { assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-8); }

test("line and cubic insertion retain shape and stable identities", () => {
  const base = straightFlexGeometry(arrow.from, arrow.to);
  const geometry = insertFlexPoint(base, "straight", .5, "first", "next");
  assert.equal(geometry.segments[0].id, "straight");
  assert.deepEqual(geometry.nodes[1].position, { x: 6, y: 6 });
  assert.equal(geometry.segments[1].kind, "line");
  const bent = moveFlexHandle(setFlexSegmentKind(geometry, "next", "cubic"),
    { kind: "control", side: "from", id: "next" }, { x: 8, y: 10 });
  const original = segmentControls(bent, bent.segments[1]), t = .37;
  const hit = nearestFlexSegment(bent, sample(original, t))!;
  assert.equal(hit.id, "next");
  assert.ok(Math.abs(hit.t - t) < .001);
  const result = insertFlexPoint(bent, "next", t, "inserted", "after");
  assert.ok(pathSchema.safeParse(asArrowPath(arrow, ink, result)).success);
  assert.equal(result.nodes[2].point, "smooth");
  assert.deepEqual(result.segments.map(s => s.id), ["straight", "next", "after"]);
  for (let i = 0; i <= 10; i++) {
    near(sample(original, (i / 10) * t), sample(segmentControls(result, result.segments[1]), i / 10));
    near(sample(original, t + (i / 10) * (1 - t)), sample(segmentControls(result, result.segments[2]), i / 10));
  }
});

test("smooth controls stay aligned while angular, translated and removed points remain contract valid", () => {
  let geometry = insertFlexPoint(straightFlexGeometry(arrow.from, arrow.to), "straight", .5, "middle", "next");
  geometry = moveFlexHandle(geometry, { kind: "node", id: "middle" }, { x: 7, y: 10 });
  geometry = flexPointMode(geometry, "middle", "smooth");
  geometry = moveFlexHandle(geometry, { kind: "control", id: "next", side: "from" }, { x: 8, y: 12 });
  const first = geometry.segments[0], next = geometry.segments[1];
  assert.ok(first.kind === "cubic" && next.kind === "cubic");
  assert.ok(first.toControl.x < 0 && first.toControl.y < 0);
  assert.ok(pathSchema.safeParse(asArrowPath(arrow, ink, geometry)).success);
  const translated = translateFlexPath(geometry, { x: 4, y: 3 });
  assert.deepEqual(translated.segments, geometry.segments);
  assert.deepEqual(translated.nodes[1].position, { x: 11, y: 13 });
  const corner = setFlexSegmentKind(geometry, "next", "line");
  assert.equal(corner.nodes[1].point, "corner");
  assert.equal(corner.segments[0].kind, "cubic");
  const removed = removeFlexPoint(corner, "middle");
  assert.equal(removed.nodes.length, 2);
  assert.equal(removed.segments[0].id, first.id);
  assert.ok(pathSchema.safeParse(asArrowPath(arrow, ink, removed)).success);
});

test("opted-in geometry renders each body at the correct stage and terminal tangent", () => {
  const scene = structuredClone(editorExamples.find(x => x.id === "rondo")!.scene);
  const stage = { ...scene.stages[0], tracks: [{ id: "run", kind: "annotation", visibleFrom: 0, visibleUntil: 1, annotation: arrow }] } as const;
  scene.stages = [{ ...stage, id: "first", tracks: [...stage.tracks] }, { ...stage, id: "second", tracks: [...stage.tracks] }];
  const frozen = JSON.stringify(scene);
  let geometry = setFlexSegmentKind(straightFlexGeometry(arrow.from, arrow.to), "straight", "cubic");
  geometry = moveFlexHandle(geometry, { kind: "control", id: "straight", side: "to" }, { x: 10, y: 2 });
  const key = arrowAppearanceKey("first", "run");
  const box = { width: 1000, height: 700, arrowPaths: { [key]: geometry } };
  const stroke = drawScene(scene, box);
  const group = stroke.nodes.find(n => n.attrs["data-flex-path"]);
  const head = group?.children?.find(n => n.attrs["data-head-at"] === "end");
  assert.ok(head);
  const tip = worldToScreen(arrow.to, stroke.view);
  assert.equal(head.attrs["data-tip-x"], tip.x);
  assert.equal(head.attrs["data-tip-y"], tip.y);
  // The base of the classic head lies above its tip, following the downward terminal tangent.
  const [, a, b] = String(head.attrs.points).split(" ").map(point => point.split(",").map(Number));
  assert.ok(a[1] < tip.y && b[1] < tip.y);
  for (const kind of ["ribbon", "channel"] as const) {
    const body = kind === "ribbon" ? { kind, profile: "widening" as const, widthPx: 12 }
      : { kind, profile: "uniform" as const, widthPx: 12, wallPx: 1.5 };
    const svg = serializeDrawing(drawScene(scene, { ...box, arrowAppearances: { [key]: { ...ink, color: "#eeee88", body } } }));
    assert.ok(svg.includes("#eeee88"));
    assert.ok(svg.includes("data-path-body=\"" + kind + "\""));
    assert.doesNotMatch(svg, /NaN|Infinity/);
  }
  assert.equal(JSON.stringify(scene), frozen);
  assert.equal(serializeDrawing(drawScene(scene, { ...box, seconds: 1.2 })),
    serializeDrawing(drawScene(scene, { width: box.width, height: box.height, seconds: 1.2 })));
});

test("unsafe filled outlines fall back to a stroke without dropping the chosen appearance", () => {
  const scene = structuredClone(editorExamples.find(x => x.id === "rondo")!.scene);
  const stage = scene.stages[0];
  stage.tracks = [{ id: "route", kind: "annotation", visibleFrom: 0, visibleUntil: 1, annotation: arrow }];
  const key = arrowAppearanceKey(stage.id, "route");
  const style = { ...ink, color: "#ffeeaa", body: { kind: "ribbon", profile: "uniform", widthPx: 9 } } as const;
  for (const [kind, points] of [
    ["tight-turn", [[1, 1], [8, 6], [1.2, 1.1]]],
    ["crossing-outline", [[1, 1], [9, 9], [12, 10], [14, 8], [12, 4], [9, 2], [3, 7]]],
  ] as const) {
    const nodes = points.map(([x, y], i) => ({ id: "p" + i, point: "corner" as const, position: { x, y } }));
    const path = {
      root: nodes[0].id, nodes,
      segments: nodes.slice(1).map((n, i) => ({ id: "s" + i, kind: "line" as const, from: nodes[i].id, to: n.id })),
      options: [{ id: "target", terminal: nodes.at(-1)!.id }],
    };
    const options = { width: 1000, height: 700, arrowPaths: { [key]: path }, arrowAppearances: { [key]: style } };
    const before = JSON.stringify(options.arrowAppearances);
    const svg = serializeDrawing(drawScene(scene, options));
    assert.ok(svg.includes('data-flex-fallback="' + kind + '"'), kind);
    assert.match(svg, /stroke="#ffeeaa"/);
    assert.equal(JSON.stringify(options.arrowAppearances), before);
  }
});
