"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useCoaching } from "@/components/coaching/CoachingProvider";
import { WorkspaceStatus } from "@/components/coaching/WorkspaceStatus";
import { useUnsavedChanges } from "@/components/coaching/useUnsavedChanges";
import { editorExamples } from "@/lib/tactical/editor-examples";
import { diagramHref, resolveDiagramTarget, saveDiagram, type DiagramTarget } from "@/lib/tactical/persistence";
import { guideHref } from "@/lib/documents/contracts";
import type { TacticalScene } from "@/lib/domain/tactical-scene";
import { TacticalEditor } from "./TacticalEditor";
import { sceneDuration } from "@/lib/tactical/evaluate";
import { calendarHref } from "@/lib/calendar/navigation";
import { calendarReturnProblem, savedCalendarHref, withCalendar, type CalendarReturn } from "@/lib/coaching/calendar-return";

/** Shared authenticated workspace, exact pins and optimistic commit guard also govern scene editing. */
export function EditorWorkspace({ target, calendar }: { target?: DiagramTarget; calendar?: CalendarReturn }) {
  const { snapshot, scope, loading, mode, blocked, localTactical } = useCoaching();
  let resolved: ReturnType<typeof resolveDiagramTarget> | undefined, failure = "";
  try { if (target && !loading) resolved = resolveDiagramTarget(snapshot.bundle, target, localTactical); } catch (error) { failure = error instanceof Error ? error.message : "Diagram unavailable"; }
  if (calendar && !loading) failure ||= calendarReturnProblem(snapshot.bundle, calendar, target?.event, target?.booking) ?? "";
  const storage = <details className="editor-storage" open={blocked || undefined}>
    <summary>Connection &amp; storage details</summary>
    <div className="editor-storage-content">
      <p>{mode === "sample" ? "Illustrative sample data · memory only" : mode === "local" ? `Local workspace · snapshot v${snapshot.version}` : `Organisation storage · snapshot v${snapshot.version}`}</p>
      <WorkspaceStatus />
    </div>
  </details>;
  return <div className={`calendar-workspace editor-workspace${calendar ? " coaching-from-calendar calendar-integrated" : " recovery-editor-workspace"}${localTactical ? " c7d-pilot branch-pilot decision-pilot" : ""}`}>
    {loading ? <>{storage}<p>Loading validated coaching records…</p></> : failure ? <>{storage}<div role="alert"><h1>Requested diagram is unavailable</h1><p>{failure}</p><Link href="/sessions">Open sessions</Link></div></> :
      <BoundEditor key={`${scope}:${snapshot.version}:${JSON.stringify(target)}`} target={target} resolved={resolved} calendar={calendar} storage={storage} />}
  </div>;
}

/** Keep the opened graph as the save base; a later graph can never silently replace an unsaved draft. */
function BoundEditor({ target, resolved, calendar, storage }: { target?: DiagramTarget; resolved?: ReturnType<typeof resolveDiagramTarget>; calendar?: CalendarReturn; storage: ReactNode }) {
  const { snapshot, mode, busy, blocked, commit, markDirty, localTactical } = useCoaching(), router = useRouter();
  const [base] = useState(snapshot), [dirty, setDirty] = useState(false), [error, setError] = useState("");
  const [scene] = useState<TacticalScene>(() => resolved?.scene ? structuredClone(resolved.scene) : {
    schemaVersion: "1.0", id: crypto.randomUUID(), organizationId: snapshot.bundle.organizationId, revision: 1, units: "metres",
    field: { length: 105, width: 68 }, context: { kind: "pitch", region: "full", attack: "positive-x" }, entities: [], stages: [],
  });
  const previousTime = target?.diagram !== null && target?.diagram !== undefined ? resolved?.content.diagrams[target.diagram]?.representativeSeconds ?? 0 : 0;
  const [representative, setRepresentative] = useState(String(previousTime)), [duration, setDuration] = useState(sceneDuration(scene));
  const timeDirty = representative.trim() === "" || Number(representative) !== previousTime;
  useUnsavedChanges(dirty || timeDirty);
  const back = target?.kind === "session" ? target.event ? `/sessions?event=${encodeURIComponent(target.event)}&revision=${target.booking}` : `/sessions?session=${encodeURIComponent(target.id)}&revision=${target.revision}`
    : target ? `/${target.kind === "exercise" ? "exercises" : "templates"}?item=${encodeURIComponent(target.id)}&revision=${target.revision}` : "/sessions";
  const authorAdvanced = localTactical && !resolved?.readOnly;
  const context = scene.context?.kind === "neutral" ? "Independent practice" : "Football pitch";
  const representativeField = target && <label className="representative-time">Representative preview time (seconds)<input aria-label="Representative preview time (seconds)" type="number" min="0" step="any" value={representative} disabled={!!resolved?.readOnly || busy || blocked} onChange={e => setRepresentative(e.target.value)} /><span>Previous moment: {previousTime}s. Valid range for the last checked scene: 0–{duration}s. Save validates the edited timeline; no moment is silently reset.</span></label>;
  return <><div className="editor-heading"><div><p className="calendar-eyebrow">{target ? `${target.kind} · immutable owner v${target.revision}` : "Practice canvas · examples never uploaded"}</p>
    <h1>{resolved?.title ?? "2D Tactical Editor"}</h1><p className="calendar-muted">{scene.schemaVersion === "1.1" && !localTactical ? "TacticalScene 1.1 · read only" : resolved?.readOnly ? "Historical snapshot · read only" : dirty ? "Unsaved diagram changes" : !calendar && target ? `${context} · ${scene.field.length} × ${scene.field.width} m · Diagram r${scene.revision}` : "World geometry in metres · camera changes do not move objects"}</p></div>
    <div className="editor-actions"><Link href={withCalendar(back, calendar)}>← {target ? "Return to plan" : "Choose a saved activity"}</Link>
      {calendar && <Link href={calendarHref(calendar)}>Cancel / Return to Calendar</Link>}
      {target?.kind === "session" && <Link href={withCalendar(guideHref({ session: target.id, revision: target.revision, ...(target.event ? { event: target.event, bookingRevision: target.booking } : {}) }), calendar)}>Open exact guide →</Link>}
      {!calendar && target && <details className="editor-storage"><summary>Saved moment</summary><div className="editor-storage-content">{representativeField}</div></details>}
      <details className="editor-workspace-links"><summary>Tactics workspaces</summary><nav aria-label="Tactics workspaces"><Link href="/lineup">Lineups</Link><Link href="/tactical-renderer">Renderer preview</Link><Link href="/presentations">2D Presentation</Link></nav></details>
      {storage}
    </div></div>
    {calendar && representativeField}
    {error && <p role="alert" className="coaching-notice">{error}</p>}
    <TacticalEditor initial={target ? scene : { ...structuredClone(editorExamples[0].scene), organizationId: scene.organizationId, id: scene.id }} readOnly={!!resolved?.readOnly || busy || blocked}
      localAdvanced={authorAdvanced} appearancePilot={authorAdvanced} flexiblePilot={authorAdvanced} branchingPilot={authorAdvanced} decisionPilot={authorAdvanced}
      presentation={calendar ? "coaching" : undefined} recoveryWorkspace={!calendar} initialSeconds={calendar && scene.schemaVersion === "1.0" ? 0 : previousTime} onDirty={setDirty} saveLabel={calendar ? "Save Diagram & Return" : mode === "sample" ? "Save sample diagram" : mode === "local" ? "Save local diagram" : "Save diagram"} canSave={!!target && (dirty || timeDirty) && !resolved?.readOnly && !busy && !blocked}
      onSave={async (draft) => {
        if (!target) return;
        try {
          setDuration(sceneDuration(draft));
          if (representative.trim() === "") throw new Error("Choose an explicit representative time before saving.");
          const saved = saveDiagram(base.bundle, target, draft, Number(representative), localTactical); await commit(base, saved.bundle); markDirty(false); setDirty(false);
          const event = saved.bundle.events.find(e => e.id === saved.target.event && e.revision === saved.target.booking);
          router.replace(calendar && event ? savedCalendarHref(calendar, event, "diagram-saved") : diagramHref(saved.target));
        }
        catch (failure) { setError(failure instanceof Error ? failure.message : "Diagram save could not be confirmed. Reload before retrying."); }
      }} />
  </>;
}
