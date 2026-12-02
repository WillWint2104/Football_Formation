import type { TacticalScene } from "../domain/tactical-scene";
import type { FlexGeometry } from "./flex-geometry";
import { arrowAppearanceKey } from "./arrow-appearance-preview";
import { editorExamples } from "./editor-examples";

export function nestedBranchFixture(practice?: TacticalScene, labels?: readonly [string, string, string]) {
  const scene: TacticalScene = structuredClone(practice ?? editorExamples.find(example => example.id === "full")!.scene);
  const shape: FlexGeometry = {
    root: "start",
    nodes: [
      { id: "start", point: "corner", position: { x: 25, y: 34 } },
      { id: "pivot", point: "corner", position: { x: 46, y: 34 } },
      { id: "switch", point: "corner", position: { x: 62, y: 47 } },
      { id: "end", point: "corner", position: { x: 78, y: 19 } },
      { id: "wide", point: "corner", position: { x: 89, y: 56 } },
      { id: "recycle", point: "corner", position: { x: 48, y: 58 } },
    ],
    segments: [
      { id: "stem", kind: "line", from: "start", to: "pivot" },
      { id: "inside", kind: "cubic", from: "pivot", to: "end", fromControl: { x: 10, y: -2 }, toControl: { x: -11, y: 5 } },
      { id: "lower", kind: "cubic", from: "pivot", to: "switch", fromControl: { x: 7, y: 0 }, toControl: { x: -4, y: -3 } },
      { id: "release", kind: "line", from: "switch", to: "wide" },
      { id: "return", kind: "cubic", from: "switch", to: "recycle", fromControl: { x: 3, y: 7 }, toControl: { x: 6, y: -2 } },
    ],
    options: [
      { id: "end", terminal: "end", role: "preferred", label: labels?.[0] ?? "Option 1 · Inside pass",
        appearance: { color: "#f5ffc7", body: { kind: "ribbon", profile: "widening", widthPx: 11 },
          endHead: { shape: "broad", lengthPx: 17, widthPx: 16 }, outline: { color: "#193e31", widthPx: 1.2, opacity: 1 } } },
      { id: "wide", terminal: "wide", label: labels?.[1] ?? "Option 2 · Release wide",
        appearance: { color: "#dcf7ff", body: { kind: "channel", profile: "uniform", widthPx: 11, wallPx: 1.7 },
          endHead: { shape: "classic", lengthPx: 15, widthPx: 13 }, outline: { color: "#193e31", widthPx: 1.2, opacity: 1 } } },
      { id: "recycle", terminal: "recycle", label: labels?.[2] ?? "Option 3 · Recycle",
        appearance: { color: "#ffe9a7", pattern: "dash", strokeWidthPx: 3,
          endHead: { shape: "open", lengthPx: 12, widthPx: 12 } } },
    ],
  };
  if (practice) {
    const local = ({ x, y }: { x: number; y: number }) => ({ x: x * scene.field.length / 105, y: y * scene.field.width / 68 });
    shape.nodes = shape.nodes.map(node => ({ ...node, position: local(node.position) }));
    shape.segments = shape.segments.map(edge => edge.kind === "line" ? edge
      : { ...edge, fromControl: local(edge.fromControl), toControl: local(edge.toControl) });
  }
  const stage = scene.stages[0];
  stage.tracks = [{ id: "decision-route", kind: "annotation", visibleFrom: 0, visibleUntil: stage.durationSeconds,
    annotation: { kind: "arrow", movement: "run", from: shape.nodes[0].position, to: shape.nodes[3].position } },
    ...stage.tracks.filter(track => track.kind === "annotation" && track.annotation.kind === "area")];
  return { scene, paths: { [arrowAppearanceKey(stage.id, stage.tracks[0].id)]: shape } };
}
