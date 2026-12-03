"use client";

import { appearanceSchema, headShapeSchema, PAINT_LIMITS, type Appearance, type Head, type HeadShape } from "@/lib/domain/tactical-appearance";
import { profileSchema, type Profile } from "@/lib/domain/tactical-body";
import { arrowAppearanceDefaults, paintArrowAppearance } from "@/lib/tactical/arrow-appearance-preview";
import type { Projection } from "@/lib/tactical/viewport";
import { renderDrawingNode } from "./DrawingNodes";

const headDefaults: Head = { shape: "classic", lengthPx: 13, widthPx: 12 };
const outline = { color: "#18342a", opacity: 1, widthPx: 1 };
const shadow = { color: "#0b2216", opacity: .35, offsetX: 2, offsetY: 3, softnessPx: 3 };
const halo = { color: "#f7edc4", opacity: .3, widthPx: 2 };
const patterns: Record<Appearance["pattern"], string> = {
  solid: "Solid", dash: "Dashed", dot: "Dotted", "dash-dot": "Dash–dot", "double-line": "Double line",
};
const heads: Record<HeadShape, string> = {
  classic: "Classic", open: "Open", stealth: "Stealth", broad: "Broad", chevron: "Chevron", "double-chevron": "Double chevron",
};

const presets = [
  { name: "Direct pass", style: { color: "#e9fdff", strokeWidthPx: 3, outline, endHead: headDefaults } },
  { name: "Supporting run", style: { color: "#f8fff5", pattern: "dash", strokeWidthPx: 3, endHead: { ...headDefaults, shape: "open" }, outline } },
  { name: "Primary run", style: { color: "#e8ffdc", body: { kind: "ribbon", profile: "widening", widthPx: 18 }, endHead: { shape: "broad", lengthPx: 26, widthPx: 26 }, outline } },
  { name: "Precise arrival", style: { color: "#f9edaa", body: { kind: "ribbon", profile: "narrowing", widthPx: 12 }, endHead: { shape: "classic", lengthPx: 17, widthPx: 15 }, outline } },
  { name: "Secondary run", style: { color: "#edf6ff", body: { kind: "channel", profile: "uniform", widthPx: 11, wallPx: 1.5 }, endHead: { shape: "classic", lengthPx: 19, widthPx: 17 }, outline: { ...outline, widthPx: 1.5 } } },
] satisfies { name: string; style: Partial<Appearance> }[];

const presetBounds = { minX: 0, maxX: 92, minY: 0, maxY: 36 };
const presetView: Projection = {
  width: 92, height: 36, scale: 1, center: { x: 46, y: 18 },
  bounds: presetBounds, target: presetBounds, padding: 8, rotation: 0,
};
const presetArrow = { kind: "arrow", movement: "pass", from: { x: 9, y: 22 }, to: { x: 83, y: 14 } } as const;
const visualPresets = presets.map(({ name, style }) => {
  const appearance = appearanceSchema.parse({ ...arrowAppearanceDefaults("pass"), ...style });
  return { name, appearance, preview: paintArrowAppearance(presetArrow, appearance, presetView, false) };
});
const bodyChoices = [
  ["stroke", "Stroke"], ["ribbon", "Ribbon"], ["channel", "Hollow"],
] as const;

function Range({ label, value, min = 0, max = 100, step = 1, unit = "px", change }: {
  label: string; value: number; min?: number; max?: number; step?: number; unit?: string; change: (value: number) => void;
}) {
  return <label className="arrow-appearance-range">
    <span>{label}<span aria-hidden="true">{value}{unit === "%" ? "%" : " px"}</span></span>
    <input aria-label={label} type="range" min={min} max={max} step={step} value={value} onChange={e => change(e.currentTarget.valueAsNumber)} />
  </label>;
}

function Colour({ label, value, change }: { label: string; value: string; change: (value: string) => void }) {
  return <label className="arrow-appearance-colour">{label}<span>
    <input aria-label={label} type="color" value={value} onChange={e => change(e.currentTarget.value)} />
    <code>{value.toUpperCase()}</code>
  </span></label>;
}

type HeadControlProps = { label: "Start" | "End"; head: Head | null; change: (value: Head | null) => void };

function HeadShapeControl({ label, head, change }: HeadControlProps) {
  return <label>{label} arrowhead<select aria-label={label + " head shape"} value={head?.shape ?? ""} onChange={e => {
    const shape = e.currentTarget.value;
    change(shape ? { ...headDefaults, ...head, shape: headShapeSchema.parse(shape) } : null);
  }}>
    <option value="">None</option>
    {headShapeSchema.options.map(shape => <option key={shape} value={shape}>{heads[shape]}</option>)}
  </select></label>;
}

function HeadDimensions({ label, head, change }: HeadControlProps) {
  if (!head) return null;
  return <div className="arrow-appearance-pair">
    <Range label={label + " head length"} value={head.lengthPx} min={PAINT_LIMITS.headLengthPx[0]} max={PAINT_LIMITS.headLengthPx[1]} change={lengthPx => change({ ...head, lengthPx })} />
    <Range label={label + " head width"} value={head.widthPx} min={PAINT_LIMITS.headWidthPx[0]} max={PAINT_LIMITS.headWidthPx[1]} change={widthPx => change({ ...head, widthPx })} />
  </div>;
}

export function ArrowAppearanceControls({ appearance, defaults, onChange, scoped }: {
  appearance?: Appearance; defaults: Appearance; onChange: (value: Appearance | undefined, fields?: Partial<Appearance>) => void;
  scoped?: { overridden: boolean; wholePath: boolean; terminal: boolean };
}) {
  const style = appearance ?? defaults;
  const body = style.body?.kind === "ribbon" || style.body?.kind === "channel" ? style.body : null;
  function update(fields: Partial<Appearance>) {
    const validated = appearanceSchema.safeParse({ ...style, ...fields });
    if (validated.success) onChange(validated.data, fields);
  }
  const styleKey = appearance && JSON.stringify(appearance);
  const start = { label: "Start", head: style.startHead, change: (startHead: Head | null) => update({ startHead }) } as const;
  const end = { label: "End", head: style.endHead, change: (endHead: Head | null) => update({ endHead }) } as const;
  const effectCount = [style.outline, style.shadow, style.halo].filter(Boolean).length;
  return <section className="arrow-appearance" aria-label="Arrow appearance">
    <header><h3>Arrow appearance</h3><button type="button" aria-label={scoped && !scoped.wholePath ? "Reset to inherited" : "Reset appearance"}
      disabled={scoped ? !scoped.overridden : !appearance} onClick={() => onChange(undefined)}>{scoped && !scoped.wholePath ? "Reset to inherited" : "Reset"}</button></header>
    <fieldset className="arrow-preset-gallery">
      <legend>Presets</legend>
      <div className="arrow-preset-grid">
        {visualPresets.map(preset => <button key={preset.name} type="button"
          aria-pressed={styleKey === JSON.stringify(preset.appearance)} onClick={() => onChange(preset.appearance)}>
          <svg viewBox="0 0 92 36" aria-hidden="true" focusable="false">{preset.preview.map(renderDrawingNode)}</svg>
          <span>{preset.name}</span>
        </button>)}
      </div>
    </fieldset>
    <fieldset className="arrow-body-selector">
      <legend>Arrow body</legend>
      <div>
        {bodyChoices.map(([kind, label]) => <label key={kind}>
          <input type="radio" name="arrow-body-treatment" checked={(body?.kind ?? "stroke") === kind} onChange={() => {
            const profile = body?.profile ?? "uniform", widthPx = body?.widthPx ?? 12;
            update({ body: kind === "channel" ? { kind, profile, widthPx, wallPx: 1.5 } : kind === "ribbon" ? { kind, profile, widthPx } : null });
          }} />
          <span>{label}</span>
        </label>)}
      </div>
    </fieldset>
    <div className="arrow-appearance-pair">
      <Colour label="Arrow colour" value={style.color} change={color => update({ color })} />
      {body
        ? <Range label="Body thickness" value={body.widthPx} min={1} max={24} step={.5} change={widthPx => update({ body: { ...body, widthPx } })} />
        : <Range label="Stroke thickness" value={style.strokeWidthPx} min={PAINT_LIMITS.strokePx[0]} max={PAINT_LIMITS.strokePx[1]} step={.5} change={strokeWidthPx => update({ strokeWidthPx })} />}
    </div>
    <div className="arrow-appearance-pair">
      {body ? <label>Width profile<select value={body.profile} onChange={e => update({ body: { ...body, profile: e.currentTarget.value as Profile } })}>
        {profileSchema.options.map(profile => <option key={profile} value={profile}>{profile[0].toUpperCase() + profile.slice(1)}</option>)}
      </select></label> : <label>Line pattern<select value={style.pattern} onChange={e => update({ pattern: e.currentTarget.value as Appearance["pattern"] })}>
        {Object.entries(patterns).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>}
      <Range label="Arrow opacity" value={Math.round(style.opacity * 100)} unit="%" change={value => update({ opacity: value / 100 })} />
    </div>
    <div className="arrow-appearance-pair">
      {(!scoped || scoped.wholePath) && <HeadShapeControl {...start} />}
      {(!scoped || scoped.terminal) && <HeadShapeControl {...end} />}
    </div>
    {(style.startHead || style.endHead || body?.kind === "channel") && <details className="arrow-appearance-section">
      <summary>Arrow dimensions</summary>
      {(!scoped || scoped.wholePath) && <HeadDimensions {...start} />}
      {(!scoped || scoped.terminal) && <HeadDimensions {...end} />}
      {body?.kind === "channel" && <Range label="Channel wall thickness" value={body.wallPx} min={.75} max={4} step={.25} change={wallPx => update({ body: { ...body, wallPx } })} />}
    </details>}
    <details className="arrow-appearance-section">
      <summary>Advanced effects <span>{effectCount} active</span></summary>
      <label className="editor-check"><input type="checkbox" checked={!!style.outline} onChange={e => update({ outline: e.currentTarget.checked ? outline : null })} />Contrast outline</label>
      {style.outline && <>
        <Colour label="Outline colour" value={style.outline.color} change={color => update({ outline: { ...style.outline!, color } })} />
        <Range label="Outline width" value={style.outline.widthPx} min={.25} max={PAINT_LIMITS.outlinePx} step={.25} change={widthPx => update({ outline: { ...style.outline!, widthPx } })} />
      </>}
      <label className="editor-check"><input type="checkbox" checked={!!style.shadow} onChange={e => update({ shadow: e.currentTarget.checked ? shadow : null })} />Shadow</label>
      {style.shadow && <>
        <Colour label="Shadow colour" value={style.shadow.color} change={color => update({ shadow: { ...style.shadow!, color } })} />
        <Range label="Shadow opacity" value={Math.round(style.shadow.opacity * 100)} unit="%" change={value => update({ shadow: { ...style.shadow!, opacity: value / 100 } })} />
        <Range label="Shadow horizontal offset" value={style.shadow.offsetX} min={-PAINT_LIMITS.shadowOffsetPx} max={PAINT_LIMITS.shadowOffsetPx} change={offsetX => update({ shadow: { ...style.shadow!, offsetX } })} />
        <Range label="Shadow vertical offset" value={style.shadow.offsetY} min={-PAINT_LIMITS.shadowOffsetPx} max={PAINT_LIMITS.shadowOffsetPx} change={offsetY => update({ shadow: { ...style.shadow!, offsetY } })} />
        <Range label="Shadow softness" value={style.shadow.softnessPx} max={PAINT_LIMITS.shadowSoftnessPx} change={softnessPx => update({ shadow: { ...style.shadow!, softnessPx } })} />
      </>}
      <label className="editor-check"><input type="checkbox" checked={!!style.halo} onChange={e => update({ halo: e.currentTarget.checked ? halo : null })} />Highlight halo</label>
      {style.halo && <>
        <Colour label="Highlight colour" value={style.halo.color} change={color => update({ halo: { ...style.halo!, color } })} />
        <Range label="Highlight width" value={style.halo.widthPx} min={.5} max={PAINT_LIMITS.haloPx} step={.5} change={widthPx => update({ halo: { ...style.halo!, widthPx } })} />
        <Range label="Highlight opacity" value={Math.round(style.halo.opacity * 100)} unit="%" change={value => update({ halo: { ...style.halo!, opacity: value / 100 } })} />
      </>}
    </details>
  </section>;
}
