"use client";

import { useId, useRef, type CSSProperties, type ReactNode } from "react";
import { SlidersHorizontal, X } from "lucide-react";

/** The browser's top layer keeps the controls outside the board's layout and restores focus on dismiss. */
export function ViewSettings({ children, compact }: { children: ReactNode; compact?: boolean }) {
  const id = "view-settings-" + useId().replace(/[^a-z0-9-]/gi, "");
  const panel = useRef<HTMLDivElement>(null);
  const position = { "--diagram-settings-anchor": "--" + id } as CSSProperties;
  return <>
    <button type="button" className="diagram-first-settings" popoverTarget={id} style={position} aria-label="View settings" title="View settings">
      <SlidersHorizontal size={16} aria-hidden="true" />{!compact && "View settings"}
    </button>
    <div ref={panel} id={id} popover="auto" className="diagram-first-popover" role="dialog" aria-labelledby={id + "-title"}
      style={position} onToggle={event => {
        if (event.newState === "open") panel.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus();
      }}>
      <header><h3 id={id + "-title"}>View settings</h3>
        <button type="button" popoverTarget={id} popoverTargetAction="hide" aria-label="Close view settings"><X size={18} aria-hidden="true" /></button>
      </header>
      {children}
    </div>
  </>;
}
