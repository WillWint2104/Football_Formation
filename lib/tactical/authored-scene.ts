import { prepareScene } from "./evaluate";
import { arrowAppearanceDefaults, arrowAppearanceKey, asArrowPath, type ArrowAppearances } from "./arrow-appearance-preview";
import type { FlexGeometry, FlexPaths } from "./flex-geometry";
import type { TacticalScene } from "../domain/tactical-scene";

export type EditableSceneFrame = { scene: TacticalScene; appearances: ArrowAppearances; flexPaths: FlexPaths };

/** The editor displays a legacy anchor for existing tools, while the complete path stays in the same history frame. */
export function openEditableScene(saved: TacticalScene): EditableSceneFrame {
  const appearances: Record<string, ArrowAppearances[string]> = {};
  const flexPaths: Record<string, FlexGeometry> = {};
  const scene: TacticalScene = {
    ...saved,
    schemaVersion: "1.0",
    stages: saved.stages.map(stage => ({ ...stage, tracks: stage.tracks.map(track => {
      if (track.kind !== "annotation" || track.annotation.kind !== "path") return track;
      const { kind, movement, appearance, ...geometry } = track.annotation;
      void kind;
      const from = geometry.nodes.find(node => node.id === geometry.root)!.position;
      const to = geometry.nodes.find(node => node.id === geometry.options[0].terminal)!.position;
      const key = arrowAppearanceKey(stage.id, track.id);
      appearances[key] = appearance;
      flexPaths[key] = geometry;
      return { ...track, annotation: { kind: "arrow", movement, from, to } };
    }) })),
  };
  return { scene, appearances, flexPaths };
}

/** Save the authored graph only. Its stable IDs are the original track, stage, node and option IDs. */
export function authoredScene({ scene, appearances, flexPaths }: EditableSceneFrame, sourceVersion: TacticalScene["schemaVersion"]): TacticalScene {
  if (sourceVersion === "1.0" && !Object.keys(appearances).length && !Object.keys(flexPaths).length) return scene;
  let needsPaths = sourceVersion === "1.1";
  const stages = scene.stages.map(stage => ({ ...stage, tracks: stage.tracks.map(track => {
    if (track.kind !== "annotation" || track.annotation.kind !== "arrow") return track;
    const key = arrowAppearanceKey(stage.id, track.id);
    const path = flexPaths[key], appearance = appearances[key];
    if (!path && !appearance) return track;
    if (sourceVersion === "1.0" && path && !appearance && path.nodes.length === 2 && path.segments[0]?.kind === "line"
      && path.options.length === 1 && !path.options[0].appearance && !path.options[0].label && !path.options[0].role
      && !path.sharedAppearance && !path.segmentOverrides?.length && path.layer === undefined) {
      const from = path.nodes.find(node => node.id === path.root)!.position;
      const to = path.nodes.find(node => node.id === path.options[0].terminal)!.position;
      return { ...track, annotation: { ...track.annotation, from, to } };
    }
    needsPaths = true;
    return { ...track, annotation: asArrowPath(track.annotation, appearance ?? arrowAppearanceDefaults(track.annotation.movement), path) };
  }) }));
  return { ...scene, schemaVersion: needsPaths ? "1.1" : "1.0", stages };
}

/** Validate canonical JSON on the way into either isolated local store. */
export function validateAuthoredScene(frame: EditableSceneFrame, sourceVersion: TacticalScene["schemaVersion"]) {
  return prepareScene(JSON.parse(JSON.stringify(authoredScene(frame, sourceVersion))));
}
