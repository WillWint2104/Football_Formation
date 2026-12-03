"use client";

import { tacticalSceneSchema } from "@/lib/domain/tactical-scene";
import { editorExamples } from "@/lib/tactical/editor-examples";
import Link from "next/link";
import { nestedBranchFixture } from "@/lib/tactical/branching-fixtures";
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

export function C7dAppearancePilot({ flexible = false, branching = false, decisions = false, independentStyles = false }: {
  flexible?: boolean; branching?: boolean; decisions?: boolean; independentStyles?: boolean;
}) {
  const fixture = independentStyles
    ? nestedBranchFixture(decisions ? undefined : scene, ["Inside pass", "Release wide", "Recycle possession"])
    : branching && decisions ? nestedBranchFixture() : undefined;
  const route = independentStyles ? "/c7g-decision-appearance" : "/c7f-branching-path";
  return <div className={`calendar-workspace editor-workspace recovery-editor-workspace c7d-pilot${branching ? " branch-pilot" : ""}${independentStyles ? " decision-pilot" : ""}`}>
    {!flexible && <div className="editor-heading">
      <div><h1>Arrow appearance</h1><p className="calendar-muted">Passing and support · 28 × 18 m</p></div>
      <p className="c7d-draft-status">Local draft · changes reset on reload</p>
    </div>}
    {branching && <nav className="branch-fixture-nav" aria-label="Branching examples">
      <Link href={route} aria-current={decisions ? undefined : "page"}>{independentStyles ? "Neutral practice" : "Practice · add a branch"}</Link>
      <Link href={route + "?fixture=decisions"} aria-current={decisions ? "page" : undefined}>Full pitch · three options</Link>
    </nav>}
    <TacticalEditor key={String(decisions)} initial={fixture?.scene ?? scene} initialFlexPaths={fixture?.paths} appearancePilot flexiblePilot={flexible} branchingPilot={branching} decisionPilot={independentStyles} recoveryWorkspace readOnly={false}
      onDirty={ignoreDraftStatus} onSave={ignoreSave} saveLabel="Save diagram" canSave={false} />
  </div>;
}
