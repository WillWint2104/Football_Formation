import assert from "node:assert/strict";
import test from "node:test";
import type { TacticalScene } from "../../lib/domain/tactical-scene";
import { diagramRotation, focusedFootballArea } from "../../lib/tactical/diagram-first";
import { areaBounds, fitViewport, worldToScreen } from "../../lib/tactical/viewport";
import { diagramFirstFixture } from "../fixtures/diagram-first";

const corner = diagramFirstFixture().pkg.scenes.find(scene => scene.id === "set-piece")!;

test("attacking and defending half views include the correct goal and keep uniform metre scale", () => {
  for (const attack of ["positive-x", "negative-x"] as const) {
    const scene: TacticalScene = { ...corner, context: { kind:"pitch", region:"full", attack } };
    for (const focus of ["attacking-half", "defensive-half"] as const) {
      const area = focusedFootballArea(scene, focus)!;
      assert.equal(area.length, 54.5);
      assert.equal(area.width, 68);
      const rotation = diagramRotation(scene, area, focus, "auto", 0);
      const view = fitViewport(scene, { width:1080, height:760, fit:"custom", customArea:area, rotation });
      const goalRight = (focus === "attacking-half") === (attack === "positive-x");
      const goalLine = worldToScreen({ x:goalRight ? 105 : 0, y:34 }, view);
      const net = worldToScreen({ x:goalRight ? 107 : -2, y:34 }, view);
      assert.ok(net.y > 0 && net.y < view.height);
      assert.equal(net.y < goalLine.y, focus === "attacking-half");
      assert.ok(Math.abs(Math.abs(net.y - goalLine.y) - 2 * view.scale) < 1e-8);
      assert.equal(diagramRotation(scene, area, "authored", "auto", 0), 0);
    }
  }
});

test("defensive set-piece framing includes a delivery away from the players and the penalty area", () => {
  const scene: TacticalScene = { ...corner, stages:[], entities:[{ ...corner.entities[0], position:{ x:5, y:34 } }],
    context:{ kind:"pitch", region:"set-piece", attack:"positive-x",
      setPiece:{ type:"wide-free-kick", side:"left", phase:"defending", location:{ x:32, y:8 } } } };
  const original = structuredClone(scene);
  const area = focusedFootballArea(scene, "authored")!;
  const bounds = areaBounds(area);
  assert.ok(bounds.minX <= -2 && bounds.maxX >= 32);
  assert.ok(bounds.minY <= 8 && bounds.maxY >= 34 + 20.16);
  const view = fitViewport(scene, { width:1080, height:760, fit:"custom", customArea:area,
    rotation:diagramRotation(scene, area, "authored", "auto", 0) });
  assert.ok(worldToScreen({ x:0, y:34 }, view).y > view.height / 2);
  assert.deepEqual(scene, original);
});
