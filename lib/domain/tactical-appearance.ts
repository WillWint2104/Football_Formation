import { z } from "zod";
import { bodySchema } from "./tactical-body";

export const PAINT_LIMITS = Object.freeze({
  strokePx: [0.5, 12], headLengthPx: [3, 40], headWidthPx: [3, 32],
  outlinePx: 6, haloPx: 10, shadowOffsetPx: 12, shadowSoftnessPx: 8,
  shadowPasses: 4, curveSamples: 24, layers: 8,
} as const);

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const opacity = z.number().min(0).max(1);
export const headShapeSchema = z.enum(["classic", "open", "stealth", "broad", "chevron", "double-chevron"]);
const markerSchema = z.strictObject({
  shape: headShapeSchema,
  shoulder: z.enum(["defined", "blended", "swept"]).optional(),
  lengthPx: z.number().min(PAINT_LIMITS.headLengthPx[0]).max(PAINT_LIMITS.headLengthPx[1]),
  widthPx: z.number().min(PAINT_LIMITS.headWidthPx[0]).max(PAINT_LIMITS.headWidthPx[1]),
});
const border = { color, opacity };
const outlineSchema = z.strictObject({ ...border, widthPx: z.number().min(0.25).max(PAINT_LIMITS.outlinePx) });
const haloSchema = z.strictObject({ ...border, widthPx: z.number().min(0.5).max(PAINT_LIMITS.haloPx) });
const offset = z.number().min(-PAINT_LIMITS.shadowOffsetPx).max(PAINT_LIMITS.shadowOffsetPx);
const shadowSchema = z.strictObject({
  ...border, offsetX: offset, offsetY: offset, softnessPx: z.number().min(0).max(PAINT_LIMITS.shadowSoftnessPx),
});

const stroke = z.strictObject({
  color, opacity,
  strokeWidthPx: z.number().min(PAINT_LIMITS.strokePx[0]).max(PAINT_LIMITS.strokePx[1]),
  pattern: z.enum(["solid", "dash", "dot", "dash-dot", "double-line"]),
  cap: z.enum(["butt", "round", "square"]),
  join: z.enum(["miter", "round", "bevel"]),
  endHead: markerSchema.nullable(),
  body: bodySchema.nullable().optional(),
  outline: outlineSchema.nullable(),
  shadow: shadowSchema.nullable(),
  halo: haloSchema.nullable(),
});
export const appearanceOverrideSchema = stroke.partial();
export const appearanceSchema = stroke.extend({ startHead: markerSchema.nullable() });

export type Appearance = z.infer<typeof appearanceSchema>;
export type StrokeAppearance = z.infer<typeof stroke>;
export type AppearanceOverride = z.infer<typeof appearanceOverrideSchema>;
export type Head = z.infer<typeof markerSchema>;
export type HeadShape = z.infer<typeof headShapeSchema>;
