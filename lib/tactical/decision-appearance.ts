import type { Appearance, AppearanceOverride } from "../domain/tactical-appearance";
import type { TacticalPath } from "../domain/tactical-path";
import { resolvePathPaint } from "./path-paint";

export type AppearanceScope = { kind: "path" } | { kind: "shared" } | { kind: "option"; id: string } | { kind: "segment"; id: string };

function strokeFields({ startHead, ...stroke }: Partial<Appearance>): AppearanceOverride {
  // A start head belongs to the entire route under the 1.1 contract.
  void startHead;
  return stroke;
}

export function scopeAppearance(path: TacticalPath, scope: AppearanceScope) {
  if (scope.kind === "path") return { resolved: path.appearance };
  if (scope.kind === "shared") {
    return { resolved: { ...path.appearance, ...path.sharedAppearance, startHead: null }, own: path.sharedAppearance };
  }
  if (scope.kind === "option") {
    const own = path.options.find(option => option.id === scope.id)?.appearance;
    return { resolved: { ...path.appearance, ...own, startHead: null }, own };
  }
  const edge = path.segments.find(segment => segment.id === scope.id)!;
  const own = path.segmentOverrides?.find(item => item.segment === edge.id)?.appearance;
  return { resolved: { ...resolvePathPaint(path).appearance(edge), startHead: null }, own };
}

/** Field edits preserve sparsity. A preset or paste supplies a complete resolved stroke style. */
export function scopeOverride(path: TacticalPath, scope: AppearanceScope, value: Appearance | undefined, fields?: Partial<Appearance>) {
  if (scope.kind === "path") return path;
  const own = value && (fields
    ? { ...scopeAppearance(path, scope).own, ...strokeFields(fields) }
    : strokeFields({ ...value, body: value.body ?? null }));
  if (scope.kind === "shared") return { ...path, sharedAppearance: own };
  if (scope.kind === "option") return { ...path, options: path.options.map(option => option.id === scope.id
    ? { ...option, appearance: own } : option) };
  const remaining = (path.segmentOverrides ?? []).filter(item => item.segment !== scope.id);
  if (own) remaining.push({ segment: scope.id, appearance: own });
  return { ...path, segmentOverrides: remaining.length ? remaining : undefined };
}

export function resetPathOverrides(path: TacticalPath) {
  return { ...path, sharedAppearance: undefined, segmentOverrides: undefined,
    options: path.options.map(option => option.appearance ? { ...option, appearance: undefined } : option) };
}

export function decisionMetadata(path: TacticalPath, id: string, patch: Pick<TacticalPath["options"][number], "label" | "role">) {
  return { ...path, options: path.options.map(option => {
    if (option.id === id) return { ...option, ...patch };
    return patch.role === "preferred" && option.role === "preferred" ? { ...option, role: "alternative" as const } : option;
  }) };
}
