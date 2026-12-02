import Link from "next/link";
import { z } from "zod";
import { idSchema, revisionSchema } from "@/lib/domain/common";
import { EditorWorkspace } from "@/components/tactical/EditorWorkspace";
import "../calendar/calendar.css";
import "../sessions/sessions.css";
import "./editor.css";
import "../sessions/calendar-editing.css";
import "../calendar/planning.css";
import "../calendar/programme.css";
import "../calendar/calendar-frame.css";
import "../authoring-frame.css";
import "./light-workspace.css";
import "@/components/tactical/flat-ground.css";
import "./visual-recovery.css";
import "../c7d-arrow-appearance/pilot.css";
import "../c7e-flexible-path/flex.css";
import "../c7f-branching-path/branch.css";
import "../c7g-decision-appearance/decision.css";
import { parseCalendarReturn } from "@/lib/coaching/calendar-return";

export const metadata = { title: "2D Tactical Editor | Football Formation" };
const targetQuery = z.strictObject({ kind: z.enum(["session", "exercise", "template"]), id: idSchema, revision: z.coerce.number().pipe(revisionSchema), activity: idSchema.optional(), event: idSchema.optional(), booking: z.coerce.number().pipe(revisionSchema).optional(), diagram: z.union([z.literal("new"), z.coerce.number().int().nonnegative()]) })
  .refine((t) => t.kind === "exercise" || !!t.activity, "Activity required")
  .refine((t) => (!t.event && !t.booking) || t.kind === "session" && !!t.event && !!t.booking, "Exact booking required");
/** Resolve explicit immutable owner pins; unbound entry opens a clearly labelled practice canvas. */
export default async function TacticalEditorPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  if (!Object.keys(query).length) return <EditorWorkspace />;
  const { calendar: rawCalendar, ...targetParams } = query;
  const calendar = rawCalendar === undefined ? undefined : parseCalendarReturn(rawCalendar);
  const parsed = targetQuery.safeParse(targetParams);
  if (!parsed.success || rawCalendar !== undefined && (!calendar || parsed.data.kind !== "session")) return <div className="calendar-workspace"><h1>Invalid diagram reference</h1><p>No missing revision was substituted.</p><Link href="/sessions">Open sessions</Link></div>;
  const target = { ...parsed.data, diagram: parsed.data.diagram === "new" ? null : parsed.data.diagram };
  return <EditorWorkspace key={JSON.stringify([target,calendar])} target={target} calendar={calendar ?? undefined} />;
}
