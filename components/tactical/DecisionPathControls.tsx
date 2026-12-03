"use client";

import type { Appearance } from "@/lib/domain/tactical-appearance";
import { PATH_LIMITS, type PathOption } from "@/lib/domain/tactical-path";
import type { FlexGeometry } from "@/lib/tactical/flex-geometry";
import { ArrowAppearanceControls } from "./ArrowAppearanceControls";
import { flexPointLabel, type FlexScope } from "./FlexPathControls";

const properties: Record<Exclude<keyof Appearance, "startHead">, string> = {
  color: "Colour", opacity: "Opacity", strokeWidthPx: "Thickness", pattern: "Pattern", cap: "Cap",
  join: "Join", endHead: "End head", body: "Body and profile", outline: "Outline", shadow: "Shadow", halo: "Halo",
};

const optionName = (option: PathOption, index: number) => option.label ?? `Option ${index + 1}`;
const roleName = (role: PathOption["role"]) => role === "preferred" ? "Preferred" : role === "alternative" ? "Alternative" : undefined;

export function DecisionStyleControls({ path, scope, scopeLabel, onScope, edgeId, onSegment, ownFields, overridden, hasShared,
  terminal, current, defaults, onChange, onCopy, onPaste, canPaste, canResetAll, onResetAll }: {
  path: FlexGeometry; scope: Exclude<FlexScope, "point">; scopeLabel: string; onScope: (scope: FlexScope) => void;
  edgeId: string; onSegment: (id: string) => void; ownFields: (keyof typeof properties)[]; overridden: boolean;
  hasShared: boolean; terminal: boolean; current: Appearance; defaults: Appearance;
  onChange: (value: Appearance | undefined, fields?: Partial<Appearance>) => void;
  onCopy: () => void; onPaste: () => void; canPaste: boolean; canResetAll: boolean; onResetAll: () => void;
}) {
  return <>
    <section className="decision-controls" aria-label="Appearance scope">
      <label htmlFor="decision-style-scope">Style scope</label>
      <select id="decision-style-scope" value={scope} onChange={e => onScope(e.currentTarget.value as FlexScope)}>
        <option value="path">Entire path</option>
        {hasShared && <option value="shared">Shared stem</option>}
        {path.options.length > 1 && path.options.map((option, i) => <option key={option.id} value={"option:" + option.id}>{optionName(option, i)}</option>)}
        <option value="segment">Segment</option>
      </select>
      {scope === "segment" && <label>Style segment<select aria-label="Style segment" value={edgeId} onChange={e => onSegment(e.currentTarget.value)}>
        {path.segments.map(edge => <option key={edge.id} value={edge.id}>{flexPointLabel(path, edge.from)} → {flexPointLabel(path, edge.to)}</option>)}
      </select></label>}
      <p className="flex-scope-label" role="status">{scopeLabel} · {scope === "path" ? "Default style" : overridden ? "Local overrides" : "Inherited style"}</p>
      {scope !== "path" && overridden && <p className="calendar-muted">Overrides {ownFields.map(field => properties[field]).join(", ")}.{ownFields.length < Object.keys(properties).length ? " Other properties inherit." : ""}</p>}
      <div className="flex-button-row">
        <button type="button" onClick={onCopy}>Copy appearance</button>
        <button type="button" disabled={!canPaste} onClick={onPaste}>Paste appearance</button>
      </div>
      {scope === "path" && canResetAll && <details className="recovery-board-option">
        <summary>Reset all path styles</summary>
        <div><p>Restore diagram defaults and remove every override on this path.</p>
          <button type="button" onClick={onResetAll}>Reset entire path</button>
        </div>
      </details>}
    </section>
    <ArrowAppearanceControls appearance={current} defaults={defaults} onChange={onChange}
      scoped={{ overridden, wholePath: scope === "path", terminal }} />
  </>;
}

export function DecisionPresentationControls({ options, option, visibleId, labels, onOption, onReveal, onLabels, onMetadata }: {
  options: FlexGeometry["options"]; option?: PathOption; visibleId?: string; labels: boolean;
  onOption: (id: string) => void; onReveal: (id?: string) => void; onLabels: (value: boolean) => void;
  onMetadata: (id: string, patch: Pick<PathOption, "label" | "role">) => void;
}) {
  const selected = option ?? options[0];
  const visible = options.findIndex(item => item.id === visibleId);
  const title = visible === -1 ? "all options" : optionName(options[visible], visible);
  return <section className="decision-controls" aria-label="Decision presentation">
    <h3>Reveal options</h3>
    <label htmlFor="decision-reveal">Show on diagram</label>
    <select id="decision-reveal" value={visibleId ?? ""} onChange={e => onReveal(e.currentTarget.value || undefined)}>
      <option value="">All options</option>
      {options.map((item, i) => <option key={item.id} value={item.id}>{[optionName(item, i), roleName(item.role)].filter(Boolean).join(" · ")}</option>)}
    </select>
    <div className="flex-button-row">
      <button type="button" disabled={visible === options.length - 1} onClick={() => onReveal(options[visible + 1]?.id)}>Next option</button>
      <button type="button" disabled={!visibleId} onClick={() => onReveal()}>Show all</button>
    </div>
    <p className="calendar-muted" role="status">Showing {title}</p>
    <label className="decision-checkbox"><input type="checkbox" checked={labels} onChange={e => onLabels(e.currentTarget.checked)} /> Show decision labels</label>
    <h3>Decision details</h3>
    <label htmlFor="decision-details">Edit option</label>
    <select id="decision-details" value={selected.id} onChange={e => onOption(e.currentTarget.value)}>
      {options.map((item, i) => <option key={item.id} value={item.id}>{optionName(item, i)}</option>)}
    </select>
    <label htmlFor="decision-label">Decision label</label>
    <input key={selected.id + ":" + (selected.label ?? "")} id="decision-label" defaultValue={selected.label ?? ""} maxLength={PATH_LIMITS.label}
      onBlur={e => {
        const label = e.currentTarget.value.trim() || undefined;
        e.currentTarget.value = label ?? "";
        if (label !== selected.label) onMetadata(selected.id, { label });
      }}
      onKeyDown={e => {
        if (e.key !== "Enter" && e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "Escape") e.currentTarget.value = selected.label ?? "";
        e.currentTarget.blur();
      }} />
    <label htmlFor="decision-role">Decision role</label>
    <select id="decision-role" value={selected.role ?? ""} onChange={e => onMetadata(selected.id,
      { role: (e.currentTarget.value as PathOption["role"]) || undefined })}>
      <option value="">Unassigned</option><option value="preferred">Preferred</option><option value="alternative">Alternative</option>
    </select>
    <p className="calendar-muted">Each path can have one preferred option.</p>
  </section>;
}
