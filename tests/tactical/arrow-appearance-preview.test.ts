import assert from "node:assert/strict";
import test from "node:test";
import { arrowAppearanceDefaults, arrowAppearanceKey } from "../../lib/tactical/arrow-appearance-preview";
import { drawScene, serializeDrawing, type DrawingOptions } from "../../lib/tactical/drawing";
import { editorExamples } from "../../lib/tactical/editor-examples";
import type { AnimationStage } from "../../lib/domain/tactical-scene";
import type { Appearance } from "../../lib/domain/tactical-appearance";
import { worldToScreen } from "../../lib/tactical/viewport";

test("local appearance affects only the authored stage and leaves legacy drawings and geometry intact", () => {
  const example = editorExamples.find(item => item.id === "rondo")!;
  const scene = structuredClone(example.scene);
  function stage(id: string): AnimationStage {
    return { id, title: id, durationSeconds: 1, tracks: [{
      id: "shared-arrow", kind: "annotation", visibleFrom: 0, visibleUntil: 1,
      annotation: { kind: "arrow", from: { x: 2, y: 3 }, to: { x: 10, y: 9 }, movement: "pass" },
    }] };
  }
  scene.stages = [stage("first"), stage("second")];
  const original = JSON.stringify(scene);
  const options = { width: 900, height: 650 } as const;
  const before = drawScene(scene, options);
  const appearances = { [arrowAppearanceKey("first", "shared-arrow")]: {
    ...arrowAppearanceDefaults("pass"), color: "#abcdef", body: {
      kind: "channel", profile: "uniform", widthPx: 14, wallPx: 1.5,
    } as const,
  } };
  const styled = drawScene(scene, { ...options, arrowAppearances: appearances });
  assert.match(serializeDrawing(styled), /data-channel="1"/);
  assert.match(serializeDrawing(styled), /fill="#abcdef"/);
  assert.deepEqual(styled.view, before.view);
  assert.deepEqual(styled.anchors, before.anchors);
  assert.equal(styled.revision, scene.revision);
  assert.equal(JSON.stringify(scene), original);
  const second = { ...options, seconds: 1.5 };
  assert.equal(serializeDrawing(drawScene(scene, { ...second, arrowAppearances: appearances })), serializeDrawing(drawScene(scene, second)));
  assert.equal(serializeDrawing(drawScene(scene, { ...options, arrowAppearances: {} })), serializeDrawing(before));
});

test("short and overlapping styled arrows keep their tips at every review scale", () => {
  for (const id of ["rondo", "full"]) {
    const scene = structuredClone(editorExamples.find(item => item.id === id)!.scene);
    const stage = scene.stages[0], x = id === "full" ? 45 : 6, y = id === "full" ? 30 : 5;
    const geometries = [
      ["short", { x, y }, { x: x + .5, y }],
      ["long", { x: x - 4, y: y - 2 }, { x: x + 5, y: y + 2 }],
      ["crossing", { x: x - 4, y: y + 2 }, { x: x + 5, y: y - 2 }],
    ] as const;
    stage.tracks = geometries.map(([id, from, to]) => ({
      id, kind: "annotation", visibleFrom: 0, visibleUntil: 1,
      annotation: { kind: "arrow", movement: "pass", from, to },
    }));
    const source = JSON.stringify(scene);
    const style = arrowAppearanceDefaults("pass");
    const endHead = { shape: "classic", lengthPx: 40, widthPx: 32 } as const;
    const ink: Appearance = { ...style, color: "#fff1a0", startHead: endHead, endHead,
      outline: { color: "#101820", widthPx: 2, opacity: 1 },
      shadow: { color: "#101820", opacity: .4, offsetX: 3, offsetY: 4, softnessPx: 4 },
      halo: { color: "#ffffff", widthPx: 3, opacity: .3 },
    };
    const ribbon = { kind: "ribbon", profile: "narrowing", widthPx: 14 } as const;
    const reviewScales = [
      { width: 1000, height: 620, screen: { mode: "expanded", id: "expanded" } },
      { width: 280, height: 160, screen: { mode: "compact", id: "compact" } },
      { width: 658, height: 414 },
    ] satisfies Partial<DrawingOptions>[];
    for (const [index, scale] of reviewScales.entries()) {
      const options = { ...scale, fit: "context" } as DrawingOptions;
      const baseline = drawScene(scene, options);
      const appearances = Object.fromEntries(geometries.map(([id]) => [
        arrowAppearanceKey(stage.id, id), id === "short" ? ink : { ...ink, body: ribbon },
      ]));
      const drawing = drawScene(scene, { ...options, arrowAppearances: appearances });
      assert.deepEqual(drawing.view, baseline.view, `${id} frame ${index}`);
      const svg = serializeDrawing(drawing);
      assert.doesNotMatch(svg, /\b(?:NaN|Infinity)\b/);
      assert.match(svg, /data-effect="outline"/);
      assert.match(svg, /data-path-effect="shadow"/);
      assert.match(svg, /data-path-effect="halo"/);
      for (const [route, , to] of geometries) {
        const expected = worldToScreen(to, drawing.view);
        const group = drawing.nodes.find(n => n.attrs["data-annotation-id"] === route);
        assert.ok(group);
        if (route === "short") {
          const tip = group.children?.find(node => node.attrs["data-head-at"] === "end")?.attrs;
          assert.equal(tip?.["data-tip-x"], expected.x);
          assert.equal(tip?.["data-tip-y"], expected.y);
          assert.ok(Number(tip?.["data-head-length"]) < endHead.lengthPx);
        } else {
          const paintedTip = group.children?.flatMap(node => node.children ?? []).find(node => node.attrs["data-path-tip"])?.attrs["data-path-tip"];
          const [x, y] = String(paintedTip).split(",").map(Number);
          assert.ok(Math.hypot(x - expected.x, y - expected.y) < .0001);
        }
      }
      assert.equal(JSON.stringify(scene), source);
    }
  }
});
