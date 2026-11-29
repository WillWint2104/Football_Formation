import { z } from "zod";

export const bodyLimits = {
  samplesPerSegment: 32, maxRepeats: 18, gradientBands: 18, miterRatio: 1.5,
} as const;

export const profileSchema = z.enum(["uniform", "widening", "narrowing"]);
const px = z.number().min(1).max(24);
const profile = { profile: profileSchema, widthPx: px };
const fraction = z.number().min(0).max(1);
const rgb = z.string().regex(/^#[a-f0-9]{6}$/i);

export const bodySchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("ribbon"), ...profile }),
  z.strictObject({ kind: z.literal("channel"), ...profile, wallPx: z.number().min(0.75).max(4) }),
  z.strictObject({ kind: z.literal("trail"), ...profile, tailColor: rgb, tailOpacity: fraction }),
  z.strictObject({ kind: z.literal("bevel"), ...profile, depth: z.number().min(0.07).max(0.28) }),
  z.strictObject({ kind: z.literal("chevrons"), widthPx: px, spacingPx: z.number().min(16).max(64) }),
  z.strictObject({ kind: z.literal("wave"), widthPx: z.number().min(1).max(6), amplitudePx: z.number().min(1).max(8),
    wavelengthPx: z.number().min(18).max(56) }),
  z.strictObject({ kind: z.literal("block"), widthPx: z.number().min(1).max(8),
    barPx: z.number().min(4).max(20), ends: z.enum(["end", "both"]) }),
  z.strictObject({ kind: z.literal("corridor"), widthMetres: z.number().min(1).max(8), fillOpacity: z.number().min(0.08).max(0.36) }),
  z.strictObject({ kind: z.literal("loft"), widthPx: z.number().min(1).max(6), liftPx: z.number().min(8).max(52) }),
]);
export type Body = z.infer<typeof bodySchema>;
export type Profile = z.infer<typeof profileSchema>;

/** Profile uses normalised distance in a maximal paint run, in forward order. */
export function profileWidth(profile: Profile, max: number, position: number) {
  const t = Math.max(0, Math.min(1, position));
  return max * (profile === "uniform" ? 1 : profile === "widening" ? 0.22 + 0.78 * t : 1 - 0.78 * t);
}
