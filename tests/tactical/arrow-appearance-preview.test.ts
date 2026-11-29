import assert from "node:assert/strict";
import test from "node:test";
import { arrowAppearanceDefaults, arrowAppearanceKey } from "../../lib/tactical/arrow-appearance-preview";
import { drawScene, serializeDrawing } from "../../lib/tactical/drawing";
import { editorExamples } from "../../lib/tactical/editor-examples";
import type { AnimationStage } from "../../lib/domain/tactical-scene";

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
