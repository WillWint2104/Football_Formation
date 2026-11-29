"use client";

import type { CSSProperties, KeyboardEvent } from "react";
import type { PathNode, PathSegment, Point } from "@/lib/domain/tactical-path";
import { flexHandlePosition, MAX_FLEX_NODES, type FlexGeometry, type FlexHandle } from "@/lib/tactical/flex-geometry";
import { worldToScreen, type Projection } from "@/lib/tactical/viewport";

export function FlexPathControls({ path, node, edge, onPoint, onSegment, onAdd, onMode, onRemove, onKind }: {
  path: FlexGeometry; node: PathNode; edge: PathSegment;
  onPoint: (id: string) => void; onSegment: (id: string) => void;
  onAdd: () => void; onMode: (mode: PathNode["point"]) => void; onRemove: () => void;
  onKind: (kind: PathSegment["kind"]) => void;
}) {
  const index = path.nodes.findIndex(n => n.id === node.id);
  const intermediate = index > 0 && index < path.nodes.length - 1;
  return <section className="flex-properties" aria-label="Path geometry">
    <label>Point<select value={node.id} onChange={event => onPoint(event.currentTarget.value)}>
      {path.nodes.map((point, i) => <option key={point.id} value={point.id}>{pointName(i, path.nodes.length)}</option>)}
    </select></label>
    <p className="flex-coordinates">{node.position.x.toFixed(2)} m X · {node.position.y.toFixed(2)} m Y</p>
    {intermediate && <div className="flex-button-row" role="group" aria-label="Point type">
      <button type="button" aria-pressed={node.point === "smooth"} onClick={() => onMode("smooth")}>Smooth</button>
      <button type="button" aria-pressed={node.point === "corner"} onClick={() => onMode("corner")}>Corner</button>
      <button type="button" onClick={onRemove}>Remove point</button>
    </div>}
    <label>Segment<select value={edge.id} onChange={event => onSegment(event.currentTarget.value)}>
      {path.segments.map((segment, i) => <option key={segment.id} value={segment.id}>{i + 1} · {segment.kind === "line" ? "Straight" : "Curved"}</option>)}
    </select></label>
    <div className="flex-button-row">
      <button type="button" onClick={onAdd} disabled={path.nodes.length >= MAX_FLEX_NODES}>Add point</button>
      <button type="button" onClick={() => onKind(edge.kind === "line" ? "cubic" : "line")}>{edge.kind === "line" ? "Curve segment" : "Straighten segment"}</button>
    </div>
    <p className="calendar-muted">Double-click a route to add a point. Drag a handle to reshape it or drag the route to move it.</p>
  </section>;
}

function pointName(index: number, count: number) {
  return index === 0 ? "Start" : index === count - 1 ? "End" : `Flex point ${index}`;
}

export function FlexPathHandles({ path, view, nodeId, edgeId, showControls, select, onKey, retainFocus }: {
  path: FlexGeometry; view: Projection; nodeId: string; edgeId: string; showControls: boolean;
  select: (handle: FlexHandle) => void;
  onKey: (event: KeyboardEvent<HTMLButtonElement>, handle: FlexHandle, at: Point) => void;
  retainFocus: (node: HTMLButtonElement | null) => void | (() => void);
}) {
  const handles = path.nodes.map((node, index) => ({
    handle: { kind: "node", id: node.id } as FlexHandle,
    point: node.position, title: pointName(index, path.nodes.length),
    selected: node.id === nodeId,
  }));
  const guides: { key: string; anchor: Point; tip: Point }[] = [];
  if (showControls) for (const [index, edge] of path.segments.entries()) {
    if (edge.kind !== "cubic") continue;
    for (const side of ["from", "to"] as const) {
      if (edge[side] !== nodeId && edge.id !== edgeId) continue;
      const handle = { kind: "control", id: edge.id, side } as const;
      const point = flexHandlePosition(path, handle)!;
      const anchor = path.nodes.find(node => node.id === edge[side])!.position;
      guides.push({ key: edge.id + side, anchor: worldToScreen(anchor, view), tip: worldToScreen(point, view) });
      handles.push({ handle, point, title: `Segment ${index + 1} ${side === "from" ? "start" : "end"} control`, selected: false });
    }
  }
  return <>
    {!!guides.length && <svg className="flex-guide-lines" viewBox={`0 0 ${view.width} ${view.height}`} aria-hidden="true">
      {guides.map(({ key, anchor, tip }) => <line key={key} x1={anchor.x} y1={anchor.y} x2={tip.x} y2={tip.y} />)}
    </svg>}
    {handles.map(({ handle, point, title, selected }) => {
      const at = worldToScreen(point, view);
      if (at.x < 0 || at.x > view.width || at.y < 0 || at.y > view.height) return null;
      const isEnd = title === "Start" || title === "End";
      return <button key={title + handle.id} ref={retainFocus} type="button"
        aria-label={isEnd ? title + " path endpoint" : title}
        aria-pressed={handle.kind === "node" ? selected : undefined}
        title={`${title} · ${point.x.toFixed(2)}, ${point.y.toFixed(2)} m`}
        className="arrow-endpoint-handle flex-handle" data-flex-handle={handle.kind} data-flex-id={handle.id}
        data-flex-side={handle.kind === "control" ? handle.side : undefined}
        style={{ left: at.x, top: at.y, "--endpoint-hit-size": "26px" } as CSSProperties}
        onClick={() => select(handle)} onKeyDown={event => onKey(event, handle, point)} />;
    })}
  </>;
}
