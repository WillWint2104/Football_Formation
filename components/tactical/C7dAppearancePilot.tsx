"use client";

import { tacticalSceneSchema } from "@/lib/domain/tactical-scene";
import { editorExamples } from "@/lib/tactical/editor-examples";
import { TacticalEditor } from "./TacticalEditor";

const sample = editorExamples.find(example => example.id === "rondo")!.scene;
const scene = tacticalSceneSchema.parse({
  ...sample, id: "c7d-appearance-practice", field: { length: 28, width: 18 },
  entities: sample.entities.map(entity => ({
    ...entity, position: { x: entity.position.x * 28 / 12, y: entity.position.y * 18 / 12 },
  })),
  stages: [{ id: "practice", title: "Passing and support", durationSeconds: 1, tracks: [
    { id: "pass", kind: "annotation", visibleFrom: 0, visibleUntil: 1,
      annotation: { kind: "arrow", movement: "pass", from: { x: 6, y: 11 }, to: { x: 22, y: 7 } } },
    { id: "support", kind: "annotation", visibleFrom: 0, visibleUntil: 1,
      annotation: { kind: "arrow", movement: "run", from: { x: 7, y: 6 }, to: { x: 18, y: 3 } } },
    { id: "cover", kind: "annotation", visibleFrom: 0, visibleUntil: 1,
      annotation: { kind: "arrow", movement: "press", from: { x: 18, y: 11 }, to: { x: 24, y: 14 } } },
  ] }],
});

const ignoreDraftStatus = () => {};
const ignoreSave = async () => {};

export function C7dAppearancePilot({ flexible = false }: { flexible?: boolean }) {
  return <div className="calendar-workspace editor-workspace recovery-editor-workspace c7d-pilot">
    {!flexible && <div className="editor-heading">
      <div><h1>Arrow appearance</h1><p className="calendar-muted">Passing and support · 28 × 18 m</p></div>
      <p className="c7d-draft-status">Local draft · changes reset on reload</p>
    </div>}
    <TacticalEditor initial={scene} appearancePilot flexiblePilot={flexible} recoveryWorkspace readOnly={false}
      onDirty={ignoreDraftStatus} onSave={ignoreSave} saveLabel="Save diagram" canSave={false} />
  </div>;
}
