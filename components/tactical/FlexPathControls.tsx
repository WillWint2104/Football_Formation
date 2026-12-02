"use client";

import type { CSSProperties, KeyboardEvent } from "react";
import { pathIndex, type PathNode, type PathSegment, type Point } from "@/lib/domain/tactical-path";
import { flexBranchAnchor, flexHandlePosition, flexOptionSegments, MAX_FLEX_NODES, type FlexGeometry, type FlexHandle } from "@/lib/tactical/flex-geometry";
import { worldToScreen, type Projection } from "@/lib/tactical/viewport";

export type FlexScope = "path" | "point" | "segment" | "shared" | `option:${string}`;

export function flexPointLabel(path: FlexGeometry, id: string) {
  if (id === path.root) return "Start";
  const option = path.options.findIndex(item => item.terminal === id);
  if (option >= 0) return path.options.length === 1 ? "End" : `Option ${option + 1} endpoint`;
  const { outgoing } = pathIndex(path);
  const fork = (outgoing.get(id)?.length ?? 0) > 1;
  const number = path.nodes.filter(n => n.id !== path.root && !path.options.some(o => o.terminal === n.id) &&
    ((outgoing.get(n.id)?.length ?? 0) > 1) === fork).findIndex(n => n.id === id) + 1;
  return fork ? `Junction ${number}` : `Flex point ${number}`;
}

type BranchControls = {
  scope: FlexScope; scopeLabel: string; sharedScope?: boolean; limitFeedback?: boolean; onScope: (scope: FlexScope) => void; onBranch: () => void; onDeleteOption: () => void;
};

export function FlexPathControls({ path, node, edge, onPoint, onSegment, onAdd, onMode, onRemove, onKind, branching }: {
  path: FlexGeometry; node: PathNode; edge: PathSegment;
  onPoint: (id: string) => void; onSegment: (id: string) => void;
  onAdd: () => void; onMode: (mode: PathNode["point"]) => void; onRemove: () => void;
  onKind: (kind: PathSegment["kind"]) => void;
  branching?: BranchControls;
}) {
  const { incoming, outgoing } = pathIndex(path);
  const intermediate = incoming.has(node.id) && outgoing.get(node.id)?.length === 1;
  const anchor = branching?.scope === "segment" ? { segment: edge.id, t: .5 } : flexBranchAnchor(path, node.id);
  const canBranch = anchor && path.nodes.length + ("segment" in anchor ? 2 : 1) <= MAX_FLEX_NODES;
  const choices = branching ? flexOptionSegments(path) : undefined;
  return <section className="flex-properties" aria-label="Path geometry">
    {branching && <label>Selection scope<select value={branching.scope} onChange={e => branching.onScope(e.currentTarget.value as FlexScope)}>
      <option value="path">Entire path</option>
      {branching.sharedScope && <option value="shared">Shared stem</option>}
      <option value="segment">Segment</option>
      <option value="point">Point</option>
      {path.options.map((o, i) => <option key={o.id} value={"option:" + o.id}>{o.label ?? `Option ${i + 1}`}</option>)}
    </select></label>}
    {branching && <p className="flex-scope-label" role="status">{branching.scopeLabel}</p>}
    <label>Point<select value={node.id} onChange={event => onPoint(event.currentTarget.value)}>
      {path.nodes.map(point => <option key={point.id} value={point.id}>{flexPointLabel(path, point.id)}</option>)}
    </select></label>
    <p className="flex-coordinates">{node.position.x.toFixed(2)} m X · {node.position.y.toFixed(2)} m Y</p>
    {intermediate && <div className="flex-button-row" role="group" aria-label="Point type">
      <button type="button" aria-pressed={node.point === "smooth"} onClick={() => onMode("smooth")}>Smooth</button>
      <button type="button" aria-pressed={node.point === "corner"} onClick={() => onMode("corner")}>Corner</button>
      <button type="button" onClick={onRemove}>Remove point</button>
    </div>}
    <label>Segment<select value={edge.id} onChange={event => onSegment(event.currentTarget.value)}>
      {path.segments.map((segment, i) => {
        const shared = choices && [...choices.values()].filter(ids => ids.has(segment.id)).length > 1;
        return <option key={segment.id} value={segment.id}>{i + 1} · {shared ? "Shared · " : ""}{segment.kind === "line" ? "Straight" : "Curved"}</option>;
      })}
    </select></label>
    <div className="flex-button-row">
      <button type="button" onClick={onAdd} disabled={path.nodes.length >= MAX_FLEX_NODES}>Add point</button>
      <button type="button" onClick={() => onKind(edge.kind === "line" ? "cubic" : "line")}>{edge.kind === "line" ? "Curve segment" : "Straighten segment"}</button>
    </div>
    {branching && <div className="flex-button-row">
      <button type="button" onClick={branching.onBranch} disabled={!canBranch}>Add branch</button>
      {path.options.length > 1 && branching.scope.startsWith("option:") &&
        <button type="button" onClick={branching.onDeleteOption}>Remove option</button>}
    </div>}
    {branching?.limitFeedback && <p className="calendar-muted" aria-label="Path complexity">
      {path.nodes.length} of {MAX_FLEX_NODES} points used across the path.
      {path.nodes.length >= MAX_FLEX_NODES ? " Remove a flex point or option to add more." :
        !canBranch && anchor ? " Select an existing junction or flex point to branch with one free point." : ""}
    </p>}
    <p className="calendar-muted">{branching && path.options.length > 1
      ? "Click a route to select it. Drag a destination or control to edit its branch. Double-click a segment to add a point."
      : "Double-click a route to add a point. Drag a handle to reshape it or drag the route to move it."}</p>
  </section>;
}

export function FlexPathHandles({ path, view, nodeId, edgeId, showControls, select, onKey, retainFocus }: {
  path: FlexGeometry; view: Projection; nodeId: string; edgeId: string; showControls: boolean;
  select: (handle: FlexHandle) => void;
  onKey: (event: KeyboardEvent<HTMLButtonElement>, handle: FlexHandle, at: Point) => void;
  retainFocus: (node: HTMLButtonElement | null) => void | (() => void);
}) {
  const { outgoing } = pathIndex(path);
  const handles = path.nodes.map(node => ({
    handle: { kind: "node", id: node.id } as FlexHandle,
    point: node.position, title: flexPointLabel(path, node.id),
    shape: node.id === path.root ? "start" : path.options.some(o => o.terminal === node.id) ? "end" :
      (outgoing.get(node.id)?.length ?? 0) > 1 ? "junction" : "flex",
    selected: node.id === nodeId,
  }));
  const guides: { key: string; anchor: Point; tip: Point }[] = [];
  if (showControls) for (const [index, edge] of path.segments.entries()) {
    if (edge.kind !== "cubic") continue;
    for (const side of ["from", "to"] as const) {
      const fork = (outgoing.get(nodeId)?.length ?? 0) > 1;
      if (edge.id !== edgeId && (edge[side] !== nodeId || fork)) continue;
      const handle = { kind: "control", id: edge.id, side } as const;
      const point = flexHandlePosition(path, handle)!;
      const anchor = path.nodes.find(node => node.id === edge[side])!.position;
      guides.push({ key: edge.id + side, anchor: worldToScreen(anchor, view), tip: worldToScreen(point, view) });
      handles.push({ handle, point, title: `Segment ${index + 1} ${side === "from" ? "start" : "end"} control`, selected: false, shape: "control" });
    }
  }
  return <>
    {!!guides.length && <svg className="flex-guide-lines" viewBox={`0 0 ${view.width} ${view.height}`} aria-hidden="true">
      {guides.map(({ key, anchor, tip }) => <line key={key} x1={anchor.x} y1={anchor.y} x2={tip.x} y2={tip.y} />)}
    </svg>}
    {handles.map(({ handle, point, title, selected, shape }) => {
      const at = worldToScreen(point, view);
      if (at.x < 0 || at.x > view.width || at.y < 0 || at.y > view.height) return null;
      const isEnd = title === "Start" || title === "End";
      return <button key={handle.kind + handle.id + (handle.kind === "control" ? handle.side : "")} ref={retainFocus} type="button"
        aria-label={isEnd ? title + " path endpoint" : title}
        aria-pressed={handle.kind === "node" ? selected : undefined}
        title={`${title} · ${point.x.toFixed(2)}, ${point.y.toFixed(2)} m`}
        className="arrow-endpoint-handle flex-handle" data-flex-handle={handle.kind} data-flex-id={handle.id} data-flex-shape={shape}
        data-flex-side={handle.kind === "control" ? handle.side : undefined}
        style={{ left: at.x, top: at.y, "--endpoint-hit-size": "26px" } as CSSProperties}
        onClick={() => select(handle)} onKeyDown={event => onKey(event, handle, point)} />;
    })}
  </>;
}
