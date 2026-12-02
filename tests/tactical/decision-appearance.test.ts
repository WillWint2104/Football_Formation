import assert from "node:assert/strict";
import test from "node:test";
import type { TacticalScene } from "../../lib/domain/tactical-scene";
import { pathSchema } from "../../lib/domain/tactical-path";
import { arrowAppearanceDefaults, asArrowPath } from "../../lib/tactical/arrow-appearance-preview";
import { nestedBranchFixture } from "../../lib/tactical/branching-fixtures";
import { decisionMetadata, resetPathOverrides, scopeAppearance, scopeOverride } from "../../lib/tactical/decision-appearance";
import { drawScene, serializeDrawing, type SvgNode } from "../../lib/tactical/drawing";
import { addFlexBranch, insertFlexPoint, removeFlexOption, removeFlexPoint } from "../../lib/tactical/flex-geometry";
import { resolvePathPaint } from "../../lib/tactical/path-paint";

const option = (id: string) => ({ kind: "option", id } as const);
const segment = (id: string) => ({ kind: "segment", id } as const);
const shared = { kind: "shared" } as const;
const flatten = (nodes: SvgNode[]): SvgNode[] => nodes.flatMap(node => [node, ...flatten(node.children ?? [])]);

function setup() {
  const { scene, paths } = nestedBranchFixture();
  const [key, geometry] = Object.entries(paths)[0];
  const track = scene.stages[0].tracks[0];
  assert.ok(track.kind === "annotation" && track.annotation.kind === "arrow");
  const base = arrowAppearanceDefaults(track.annotation.movement);
  return { scene, key, geometry, track, arrow: track.annotation, base, path: pathSchema.parse(asArrowPath(track.annotation, base, geometry)) };
}

test("scoped changes inherit independently, and copy, paste and reset preserve geometry and siblings", () => {
  const { path, base } = setup();
  const a = scopeOverride(path, shared, { ...base, color: "#154b7a" }, { color: "#154b7a" });
  const wide = scopeAppearance(a, option("wide")).resolved;
  const b = scopeOverride(a, option("wide"), { ...wide, opacity: .5 }, { opacity: .5 });
  const c = scopeOverride(b, segment("release"), { ...wide, pattern: "dot" }, { pattern: "dot" });
  const resolved = scopeAppearance(c, segment("release"));
  assert.equal(resolved.resolved.opacity, .5);
  assert.deepEqual(resolved.own, { pattern: "dot" });
  assert.equal(scopeAppearance(c, segment("stem")).resolved.color, "#154b7a");
  assert.equal(scopeAppearance(c, option("end")).resolved.color, "#f5ffc7");
  const pasted = pathSchema.parse(scopeOverride(c, option("recycle"), resolved.resolved));
  const pastedStyle = scopeAppearance(pasted, option("recycle"));
  assert.equal(pastedStyle.resolved.pattern, "dot");
  assert.equal(pastedStyle.resolved.opacity, .5);
  assert.deepEqual(pastedStyle.resolved.body, wide.body);
  assert.deepEqual(pasted.nodes, path.nodes);
  assert.deepEqual(pasted.segments, path.segments);
  const inherited = scopeOverride(pasted, segment("release"), undefined);
  assert.equal(scopeAppearance(inherited, segment("release")).resolved.pattern, base.pattern);
  assert.equal(scopeAppearance(inherited, segment("release")).resolved.opacity, .5);
  const cleared = pathSchema.parse(resetPathOverrides(inherited));
  assert.deepEqual(cleared.nodes, path.nodes);
  assert.deepEqual(cleared.options.map(({ id, label, role }) => ({ id, label, role })),
    path.options.map(({ id, label, role }) => ({ id, label, role })));
  assert.equal(scopeAppearance(cleared, option("wide")).resolved.color, base.color);
});

test("splits copy explicit styles to both pieces, flex-point removal owns the merge, and option removal prunes only its styles", () => {
  const { base, path } = setup();
  const style = { color: "#ffc600" };
  const styled = scopeOverride(path, segment("inside"), { ...base, ...style }, style);
  const split = pathSchema.parse(insertFlexPoint(styled, "inside", .5, "inside-flex", "inside-tail"));
  assert.deepEqual(split.segmentOverrides, [{ segment: "inside", appearance: style }, { segment: "inside-tail", appearance: style }]);
  const merged = pathSchema.parse(removeFlexPoint(split, "inside-flex"));
  assert.deepEqual(merged.segmentOverrides, [{ segment: "inside", appearance: style }]);
  const branched = pathSchema.parse(addFlexBranch(styled, { segment: "inside", t: .5 }, { x: 65, y: 15 },
    { junction: "fork", continuation: "tail", terminal: "new-end", edge: "branch", option: "new-option" }));
  assert.deepEqual(branched.segmentOverrides?.map(item => item.segment), ["inside", "tail"]);
  assert.equal(scopeAppearance(branched, segment("inside")).resolved.color, style.color);
  assert.equal(scopeAppearance(branched, segment("tail")).resolved.color, style.color);
  const remaining = pathSchema.parse(removeFlexOption(branched, "end"));
  assert.deepEqual(remaining.segmentOverrides?.map(item => item.segment), ["inside"]);
  assert.ok(remaining.options.some(item => item.id === "new-option"));
});

test("one option can be preferred and removing a label does not invent presentation copy", () => {
  const { path } = setup();
  const labelled = pathSchema.parse(decisionMetadata(path, "wide", { label: "Switch play", role: "preferred" }));
  assert.equal(labelled.options.find(o => o.id === "end")?.role, "alternative");
  const unlabelled = pathSchema.parse(decisionMetadata(labelled, "wide", { label: undefined }));
  assert.equal(unlabelled.options.find(o => o.id === "wide")?.label, undefined);
  assert.equal(unlabelled.options.find(o => o.id === "wide")?.role, "preferred");
  assert.deepEqual(unlabelled.segments, path.segments);
});

test("branches render the same joins in draft and saved diagrams, at full and compact sizes, while reveal retains incoming paint", () => {
  const { scene, key, track, path, base } = setup();
  const common = { ...base, color: "#ffffff", opacity: .74, strokeWidthPx: 4, pattern: "solid" as const };
  const sharedPath = scopeOverride(path, shared, common, common);
  const styled = pathSchema.parse(scopeOverride(sharedPath, option("wide"),
    { ...scopeAppearance(sharedPath, option("wide")).resolved, opacity: .48,
      shadow: { color: "#17382a", opacity: .4, offsetX: 2, offsetY: 2, softnessPx: 2 } }));
  const saved: TacticalScene = { ...scene, schemaVersion: "1.1", stages: scene.stages.map(stage => ({
    ...stage, tracks: stage.tracks.map(item => item.id === track.id ? { ...track, annotation: styled } : item),
  })) };
  const raw = JSON.stringify(saved);
  const pathReveal = { stageId: scene.stages[0].id, trackId: track.id, optionIds: ["wide"] };
  for (const compact of [false, true]) {
    const frame = compact ? { width: 280, height: 160, screen: { mode: "compact" as const, id: "preview" } }
      : { width: 1220, height: 760, screen: { mode: "expanded" as const, id: "review" } };
    const all = drawScene(saved, frame);
    const reveal = drawScene(saved, { ...frame, pathReveal });
    const preset = { ...frame, arrowPaths: { [key]: styled }, arrowAppearances: { [key]: base } };
    const draft = drawScene(scene, { ...preset, decisionPreview: { key, labels: true } }, all.view);
    const draftReveal = drawScene(scene, { ...preset, decisionPreview: { key, optionId: "wide", labels: true } }, all.view);
    const join = (nodes: SvgNode[], id: string) => flatten(nodes).find(node => node.attrs["data-branch-junction"] === id);
    const shaft = (nodes: SvgNode[]) => flatten(nodes).find(node => node.attrs["data-path-segments"] === "stem");
    for (const drawing of [reveal, draft, draftReveal]) {
      assert.deepEqual(shaft(drawing.nodes), shaft(all.nodes));
      assert.deepEqual(drawing.view, all.view);
      assert.deepEqual(join(drawing.nodes, "pivot"), join(all.nodes, "pivot"));
      assert.deepEqual(join(drawing.nodes, "switch"), join(all.nodes, "switch"));
    }
    assert.ok(join(all.nodes, "pivot"));
    assert.ok(!flatten(reveal.nodes).some(node => node.attrs["data-path-option"] === "end"));
    assert.ok(!flatten(draftReveal.nodes).some(node => node.attrs["data-path-option-label"] === "end"));
    if (!compact) {
      assert.equal(flatten(draft.nodes).filter(node => node.attrs["data-path-option-label"]).length, 3);
      assert.equal(flatten(draftReveal.nodes).find(node => node.attrs["data-path-option-label"])?.attrs["data-path-option-label"], "wide");
    }
    assert.doesNotMatch(serializeDrawing(all), /NaN|Infinity/);
  }
  const print = drawScene(saved, { width: 1000, height: 590, labels: true });
  assert.equal(flatten(print.nodes).filter(node => node.attrs["data-branch-junction"]).length, 2);
  assert.match(serializeDrawing(print), /data-branch-junction="pivot"/);
  assert.equal(JSON.stringify(saved), raw);
  assert.equal(resolvePathPaint(styled, ["wide"]).appearance(styled.segments[0]).color, common.color);
});

test("an intersecting branch outline falls back to the same stroke in editor, Viewer and print", () => {
  const { scene, key, track, arrow, base } = setup();
  const points = [[1, 1], [9, 9], [12, 10], [14, 8], [12, 4], [9, 2], [3, 7], [1, 12]];
  const nodes = points.map(([x, y], i) => ({ id: "p" + i, point: "corner" as const, position: { x, y } }));
  const geometry = {
    root: "p0", nodes,
    segments: nodes.slice(1).map((node, i) => ({ id: "s" + i, kind: "line" as const,
      from: i === 6 ? "p0" : nodes[i].id, to: node.id })),
    options: [{ id: "overlap", terminal: "p6" }, { id: "wide", terminal: "p7" }],
  };
  const style = { ...base, color: "#ffeeaa", body: { kind: "ribbon", profile: "uniform", widthPx: 9 } } as const;
  const path = pathSchema.parse(asArrowPath(arrow, style, geometry));
  const saved: TacticalScene = { ...scene, schemaVersion: "1.1", stages: scene.stages.map(stage => ({
    ...stage, tracks: stage.tracks.map(item => item.id === track.id ? { ...track, annotation: path } : item),
  })) };
  // The shared fixture is 105×68 m. A custom frame lets the crossing remain
  // broad enough to exercise the outline check separately from a tight turn.
  const frame = { width: 1000, height: 700, fit: "custom" as const,
    customArea: { origin: { x: 0, y: 0 }, length: 16, width: 13 }, padding: 16 };
  const viewer = drawScene(saved, { ...frame, screen: { id: "cross-over", mode: "expanded" } });
  const print = drawScene(saved, frame);
  const draft = drawScene(scene, { ...frame, arrowPaths: { [key]: geometry }, arrowAppearances: { [key]: style } }, viewer.view);
  for (const drawing of [viewer, print, draft]) {
    const stroke = flatten(drawing.nodes).find(node => node.attrs["data-flex-fallback"] === "crossing-outline");
    assert.equal(stroke?.attrs.stroke, "#ffeeaa");
  }
});
