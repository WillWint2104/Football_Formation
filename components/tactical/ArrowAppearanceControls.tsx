"use client";

import { appearanceSchema, headShapeSchema, PAINT_LIMITS, type Appearance, type Head, type HeadShape } from "@/lib/domain/tactical-appearance";
import { profileSchema, type Profile } from "@/lib/domain/tactical-body";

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
  { name: "Secondary run", style: { color: "#edf6ff", body: { kind: "channel", profile: "uniform", widthPx: 11, wallPx: 1.5 }, endHead: { shape: "classic", lengthPx: 19, widthPx: 17 }, outline } },
] satisfies { name: string; style: Partial<Appearance> }[];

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

function HeadControls({ label, head, change }: { label: string; head: Head | null; change: (value: Head | null) => void }) {
  return <details className="arrow-appearance-section">
    <summary>{label} arrowhead <span>{head ? heads[head.shape] : "None"}</span></summary>
    <label>Shape<select aria-label={label + " head shape"} value={head?.shape ?? ""} onChange={e => {
      const shape = e.currentTarget.value;
      change(shape ? { ...headDefaults, ...head, shape: headShapeSchema.parse(shape) } : null);
    }}>
      <option value="">None</option>
      {headShapeSchema.options.map(shape => <option key={shape} value={shape}>{heads[shape]}</option>)}
    </select></label>
    {head && <>
      <Range label={label + " head length"} value={head.lengthPx} min={PAINT_LIMITS.headLengthPx[0]} max={PAINT_LIMITS.headLengthPx[1]} change={lengthPx => change({ ...head, lengthPx })} />
      <Range label={label + " head width"} value={head.widthPx} min={PAINT_LIMITS.headWidthPx[0]} max={PAINT_LIMITS.headWidthPx[1]} change={widthPx => change({ ...head, widthPx })} />
    </>}
  </details>;
}

export function ArrowAppearanceControls({ appearance, defaults, onChange }: {
  appearance?: Appearance; defaults: Appearance; onChange: (value: Appearance | undefined) => void;
}) {
  const style = appearance ?? defaults;
  const body = style.body?.kind === "ribbon" || style.body?.kind === "channel" ? style.body : null;
  function update(fields: Partial<Appearance>) {
    const validated = appearanceSchema.safeParse({ ...style, ...fields });
    if (validated.success) onChange(validated.data);
  }
  const activePreset = presets.findIndex(preset => JSON.stringify(appearanceSchema.parse({ ...defaults, ...preset.style })) === JSON.stringify(style));
  return <section className="arrow-appearance" aria-label="Arrow appearance">
    <header><h3>Arrow appearance</h3><button type="button" disabled={!appearance} onClick={() => onChange(undefined)}>Reset appearance</button></header>
    <label>Preset<select value={appearance && activePreset >= 0 ? String(activePreset) : ""} onChange={e => {
      if (e.currentTarget.value === "") return;
      const preset = presets[Number(e.currentTarget.value)];
      if (preset) onChange(appearanceSchema.parse({ ...defaults, ...preset.style }));
    }}>
      <option value="" disabled>{appearance ? "Custom appearance" : "Diagram default"}</option>
      {presets.map((preset, index) => <option key={preset.name} value={index}>{preset.name}</option>)}
    </select></label>
    <Colour label="Arrow colour" value={style.color} change={color => update({ color })} />
    <label>Body<select aria-label="Arrow body" value={body?.kind ?? "stroke"} onChange={e => {
      const kind = e.currentTarget.value;
      const profile = body?.profile ?? "uniform", widthPx = body?.widthPx ?? 12;
      update({ body: kind === "channel" ? { kind, profile, widthPx, wallPx: 1.5 } : kind === "ribbon" ? { kind, profile, widthPx } : null });
    }}>
      <option value="stroke">Stroke</option><option value="ribbon">Filled ribbon</option><option value="channel">Hollow channel</option>
    </select></label>
    {body ? <>
      <label>Width profile<select value={body.profile} onChange={e => update({ body: { ...body, profile: e.currentTarget.value as Profile } })}>
        {profileSchema.options.map(profile => <option key={profile} value={profile}>{profile[0].toUpperCase() + profile.slice(1)}</option>)}
      </select></label>
      <Range label="Body thickness" value={body.widthPx} min={1} max={24} step={.5} change={widthPx => update({ body: { ...body, widthPx } })} />
      {body.kind === "channel" && <Range label="Channel wall thickness" value={body.wallPx} min={.75} max={4} step={.25} change={wallPx => update({ body: { ...body, wallPx } })} />}
    </> : <>
      <label>Line pattern<select value={style.pattern} onChange={e => update({ pattern: e.currentTarget.value as Appearance["pattern"] })}>
        {Object.entries(patterns).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <Range label="Stroke thickness" value={style.strokeWidthPx} min={PAINT_LIMITS.strokePx[0]} max={PAINT_LIMITS.strokePx[1]} step={.5} change={strokeWidthPx => update({ strokeWidthPx })} />
    </>}
    <Range label="Arrow opacity" value={Math.round(style.opacity * 100)} unit="%" change={value => update({ opacity: value / 100 })} />
    <HeadControls label="Start" head={style.startHead} change={startHead => update({ startHead })} />
    <HeadControls label="End" head={style.endHead} change={endHead => update({ endHead })} />
    <details className="arrow-appearance-section">
      <summary>Effects <span>{[style.outline, style.shadow, style.halo].filter(Boolean).length} active</span></summary>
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
