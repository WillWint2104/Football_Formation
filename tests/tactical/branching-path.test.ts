import assert from "node:assert/strict";
import test from "node:test";
import { pathSchema } from "../../lib/domain/tactical-path";
import { arrowAppearanceDefaults, asArrowPath, paintArrowAppearance } from "../../lib/tactical/arrow-appearance-preview";
import { nestedBranchFixture } from "../../lib/tactical/branching-fixtures";
import { addFlexBranch, flexBranchAnchor, flexOptionSegments, flexPointMode, insertFlexPoint, moveFlexHandle,
  removeFlexOption, removeFlexPoint, segmentControls, setFlexSegmentKind, straightFlexGeometry, translateFlexOption } from "../../lib/tactical/flex-geometry";
import { divide } from "../../lib/tactical/path-geometry";
import { drawScene, serializeDrawing, type SvgNode } from "../../lib/tactical/drawing";

const arrow = { kind: "arrow", movement: "pass", from: { x: 4, y: 8 }, to: { x: 24, y: 8 } } as const;
const style = arrowAppearanceDefaults("pass");
const ids = (i: number) => ({ junction: "junction" + i, continuation: "continued" + i,
  terminal: "terminal" + i, edge: "edge" + i, option: "option" + i });
const validate = (geometry: Parameters<typeof asArrowPath>[2]) => pathSchema.parse(asArrowPath(arrow, style, geometry));

test("a branch from a terminal splits its curved approach without replacing its destination", () => {
  let original = setFlexSegmentKind(straightFlexGeometry(arrow.from, arrow.to), "straight", "cubic");
  original = moveFlexHandle(original, { kind: "control", id: "straight", side: "from" }, { x: 8, y: 4 });
  const anchor = flexBranchAnchor(original, "end")!;
  assert.deepEqual(anchor, { segment: "straight", t: .66 });
  const fork = addFlexBranch(original, anchor, { x: 20, y: 15 }, ids(2));
  validate(fork);
  assert.deepEqual(fork.options[0], original.options[0]);
  assert.deepEqual(fork.nodes.find(n => n.id === "end"), original.nodes.find(n => n.id === "end"));
  const [a, b] = divide(segmentControls(original, original.segments[0]), .66);
  for (const [edge, expected] of [["straight", a], ["continued2", b]] as const)
    assert.deepEqual(segmentControls(fork, fork.segments.find(s => s.id === edge)!), expected);
  assert.equal(removeFlexPoint(fork, "junction2"), fork);
  assert.equal(flexPointMode(fork, "junction2", "smooth"), fork);
});

test("shuffled topology isolates sibling handles, branch translation and pruning in nested decisions", () => {
  const base = addFlexBranch(straightFlexGeometry(arrow.from, arrow.to), { segment: "straight", t: .5 }, { x: 20, y: 14 }, ids(2));
  const inner = insertFlexPoint(base, "edge2", .5, "inside", "inside-tail");
  const fork = addFlexBranch(inner, { node: "inside" }, { x: 25, y: 15 }, ids(3));
  const shuffled = { ...fork, nodes: fork.nodes.slice().reverse(), segments: fork.segments.slice().reverse() };
  validate(shuffled);
  assert.deepEqual([...flexOptionSegments(shuffled).get("option3")!], ["edge3", "edge2", "straight"]);
  assert.deepEqual([...flexOptionSegments(shuffled).get("end")!], ["continued2", "straight"]);
  const shifted = moveFlexHandle(shuffled, { kind: "node", id: "junction2" }, { x: 15, y: 10 });
  validate(shifted);
  assert.deepEqual(shifted.options, shuffled.options);
  assert.deepEqual(segmentControls(shifted, shifted.segments.find(e => e.id === "straight")!)[3], { x: 15, y: 10 });
  for (const edge of shifted.segments.filter(item => item.from === "junction2")) {
    assert.deepEqual(segmentControls(shifted, edge)[0], { x: 15, y: 10 });
  }
  const cubics = setFlexSegmentKind(setFlexSegmentKind(shuffled, "inside-tail", "cubic"), "edge3", "cubic");
  const before = cubics.segments.find(edge => edge.id === "inside-tail");
  const edited = moveFlexHandle(cubics, { kind: "control", id: "edge3", side: "from" }, { x: 24, y: 11 });
  assert.deepEqual(edited.segments.find(edge => edge.id === "inside-tail"), before);
  const translated = translateFlexOption(edited, "option3", { x: 2, y: 1 });
  assert.deepEqual(translated.nodes.find(n => n.id === "inside"), edited.nodes.find(n => n.id === "inside"));
  assert.deepEqual(translated.nodes.find(n => n.id === "terminal3")?.position, { x: 27, y: 16 });
  assert.deepEqual(translated.nodes.find(n => n.id === "terminal2"), edited.nodes.find(n => n.id === "terminal2"));
  const removed = removeFlexOption(translated, "option3");
  validate(removed);
  assert.deepEqual(removed.options.map(o => o.id), ["end", "option2"]);
  const smoothed = flexPointMode(removed, "inside", "smooth");
  validate(smoothed);
  assert.equal(smoothed.nodes.find(n => n.id === "inside")?.point, "smooth");
  const joined = removeFlexPoint(smoothed, "inside");
  validate(joined);
  assert.deepEqual(joined.options, removed.options);
  assert.equal(joined.segments.find(e => e.id === "edge2")?.to, "terminal2");
});

function flatten(nodes: SvgNode[]): SvgNode[] { return nodes.flatMap(n => [n, ...flatten(n.children ?? [])]); }

test("the nested fixture composites the shared stem once and paints only terminal heads", () => {
  const { scene, paths } = nestedBranchFixture();
  const [key, geometry] = Object.entries(paths)[0];
  const original = JSON.stringify(scene);
  const appearance = { ...style, opacity: .8, halo: { color: "#ffffff", widthPx: 2, opacity: .25 },
    shadow: { color: "#122123", opacity: .5, offsetX: 2, offsetY: 2, softnessPx: 2 } };
  pathSchema.parse(asArrowPath(arrow, appearance, geometry));
  const frame = drawScene(scene, { width: 1150, height: 750, arrowPaths: paths, arrowAppearances: { [key]: appearance } });
  const painted = flatten(frame.nodes);
  for (const edge of geometry.segments) assert.equal(painted.filter(n => String(n.attrs["data-path-segments"] ?? "").split(" ").includes(edge.id)).length, 1);
  assert.equal(painted.filter(n => n.attrs["data-branch-junction"]).length, 2);
  assert.equal(painted.filter(n => n.attrs["data-path-tip"]).length, 3);
  assert.equal(painted.filter(n => n.attrs["data-path-effect"] === "halo").length, 1);
  assert.equal(painted.filter(n => n.attrs["data-path-effect"] === "shadow").length, 4);
  const stroke = painted.find(n => n.attrs["data-branch-composite"]);
  assert.equal(stroke?.attrs.opacity, .8);
  const svg = serializeDrawing(frame);
  for (const color of ["#f5ffc7", "#dcf7ff", "#ffe9a7"]) assert.ok(svg.includes(color));
  assert.doesNotMatch(svg, /NaN|Infinity/);
  assert.equal(JSON.stringify(scene), original);
  const pathView = paintArrowAppearance(arrow, style, frame.view, true, geometry);
  assert.equal(flatten(pathView).filter(n => n.attrs["data-branch-junction"]).length, 2);
});

test("the branching edit stays local to its exact stage and leaves timed movement tracks intact", () => {
  const { scene, paths } = nestedBranchFixture();
  const first = scene.stages[0], player = scene.entities.find(entity => entity.kind === "player")!;
  first.tracks.push({ kind: "player", id: "timed-run", entityId: player.id, movement: "run", keyframes: [
    { seconds: 0, position: player.position }, { seconds: 1, position: { x: player.position.x + 4, y: player.position.y } },
  ] });
  scene.stages.push({ ...structuredClone(first), id: "second" });
  const before = JSON.stringify(scene);
  const size = { width: 1150, height: 750 }, at = first.durationSeconds + .25;
  const active = drawScene(scene, { ...size, seconds: .5, arrowPaths: paths });
  assert.ok(flatten(active.nodes).some(n => n.attrs["data-branch-junction"]));
  assert.deepEqual(active.anchors, drawScene(scene, { ...size, seconds: .5 }).anchors);
  assert.equal(serializeDrawing(drawScene(scene, { ...size, seconds: at, arrowPaths: paths })),
    serializeDrawing(drawScene(scene, { ...size, seconds: at })));
  assert.equal(JSON.stringify(scene), before);
});
