import type { Appearance } from "../domain/tactical-appearance";
import type { TacticalPath } from "../domain/tactical-path";
import type { ArrowAnnotation } from "./authoring";
import { paintBodies } from "./path-bodies";
import { paintPath } from "./path-paint";
import { screenCoachingPalette } from "./screen-presentation";
import type { Projection } from "./viewport";

/** Styles belong to the local editor frame, outside the saved scene and its revisions. */
export type ArrowAppearances = Readonly<Record<string, Appearance>>;

export function arrowAppearanceKey(stageId: string, trackId: string) {
  return JSON.stringify([stageId, trackId]);
}

const patterns = { pass: "solid", run: "dash", press: "dash", rotation: "dash-dot" } as const;

export function arrowAppearanceDefaults(movement: ArrowAnnotation["movement"]): Appearance {
  return {
    color: screenCoachingPalette[movement], opacity: 1, strokeWidthPx: 2, pattern: patterns[movement],
    cap: "round", join: "round", startHead: null, endHead: { shape: "classic", lengthPx: 8, widthPx: 8 },
    outline: null, shadow: null, halo: null,
  };
}

/** Adapt the authored endpoints to the existing painter for this render only. */
export function paintArrowAppearance(arrow: ArrowAnnotation, appearance: Appearance, view: Projection, compact: boolean) {
  const path: TacticalPath = {
    kind: "path", movement: arrow.movement, root: "start", appearance,
    nodes: [
      { id: "start", point: "corner", position: arrow.from },
      { id: "end", point: "corner", position: arrow.to },
    ],
    segments: [{ id: "straight", kind: "line", from: "start", to: "end" }],
    options: [{ id: "end", terminal: "end" }],
  };
  const scale = compact ? .54 : 1;
  return appearance.body ? paintBodies(path, view, scale, compact) : paintPath(path, view, undefined, false, scale, compact);
}
