import type { TacticalScene, TrainingArea } from "../domain/tactical-scene";
import { contextArea, deliveryLocation } from "./context";
import { contentBounds, type Rotation } from "./viewport";

export type PageComposition = "auto" | "wide" | "balanced" | "vertical";
export type ViewOrientation = "auto" | "landscape" | "portrait";
export type FootballFocus = "authored" | "attacking-half" | "defensive-half";

export function measuredComposition(ratio: number): Exclude<PageComposition, "auto"> {
  if (ratio > 1.3) return "wide";
  if (ratio < 1 / 1.3) return "vertical";
  return "balanced";
}

function isGoalOriented(scene: TacticalScene) {
  return scene.context?.kind === "pitch" && (scene.context.region.endsWith("-half") || scene.context.region === "set-piece");
}

export function focusedFootballArea(scene: TacticalScene, focus: FootballFocus): TrainingArea | undefined {
  if (scene.context?.kind !== "pitch") return;
  const { length, width } = scene.field;
  const attackRight = scene.context.attack === "positive-x";
  if (focus !== "authored") {
    const goalRight = (focus === "attacking-half") === attackRight;
    return { origin: { x: goalRight ? length / 2 : -2, y: 0 }, length: length / 2 + 2, width };
  }
  if (scene.context.region !== "set-piece") return;
  const goalRight = (scene.context.setPiece?.phase === "attacking") === attackRight;
  const delivery = contextArea(scene);
  const location = deliveryLocation(scene);
  // Include the complete penalty area, its arc and the net. All authored poses and
  // path extrema also participate, even when they extend beyond the expected play.
  const content = contentBounds(scene);
  const minX = Math.min(content.minX - 1.5, location.x - 1.5, goalRight ? length - 23 : -2);
  const maxX = Math.max(content.maxX + 1.5, location.x + 1.5, goalRight ? length + 2 : 23);
  const minY = Math.min(content.minY - 1.5, location.y, width / 2 - 21.5, delivery.origin.y);
  const maxY = Math.max(content.maxY + 1.5, location.y, width / 2 + 21.5, delivery.origin.y + delivery.width);
  return { origin: { x: minX, y: minY }, length: maxX - minX, width: maxY - minY };
}

export function diagramRotation(scene: TacticalScene, area: TrainingArea, focus: FootballFocus, orientation: ViewOrientation, turn: Rotation) {
  const context = scene.context;
  let base: Rotation = 0;
  if (orientation === "auto" && context?.kind === "pitch" && (isGoalOriented(scene) || focus !== "authored")) {
    base = context.attack === "positive-x" ? 270 : 90;
  } else if ((orientation === "portrait" && area.length > area.width) || (orientation === "landscape" && area.width > area.length)) {
    base = 270;
  }
  return ((base + turn) % 360) as Rotation;
}
