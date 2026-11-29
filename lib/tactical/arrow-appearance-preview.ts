import type { Appearance } from "../domain/tactical-appearance";
import type { TacticalPath } from "../domain/tactical-path";
import type { ArrowAnnotation } from "./authoring";
import { paintBodies } from "./path-bodies";
import { paintPath } from "./path-paint";
import { screenCoachingPalette } from "./screen-presentation";
import type { Projection } from "./viewport";
import { straightFlexGeometry, type FlexGeometry } from "./flex-geometry";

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
export function asArrowPath(arrow: ArrowAnnotation, appearance: Appearance, geometry = straightFlexGeometry(arrow.from, arrow.to)): TacticalPath {
  return { kind: "path", movement: arrow.movement, appearance, ...geometry };
}

export function paintArrowAppearance(arrow: ArrowAnnotation, appearance: Appearance, view: Projection, compact: boolean, geometry?: FlexGeometry) {
  const path = asArrowPath(arrow, appearance, geometry);
  const scale = compact ? .54 : 1;
  return (appearance.body || geometry && geometry.options.length > 1) ? paintBodies(path, view, scale, compact, undefined, !!geometry) : paintPath(path, view, undefined, false, scale, compact);
}
