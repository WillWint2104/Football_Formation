import { notFound } from "next/navigation";
import { connection } from "next/server";
import { C7dAppearancePilot } from "@/components/tactical/C7dAppearancePilot";
import "../calendar/calendar.css";
import "../sessions/sessions.css";
import "../tactical-editor/editor.css";
import "../calendar/programme.css";
import "../calendar/calendar-frame.css";
import "../authoring-frame.css";
import "../tactical-editor/light-workspace.css";
import "@/components/tactical/flat-ground.css";
import "../tactical-editor/visual-recovery.css";
import "../c7d-arrow-appearance/pilot.css";
import "../c7e-flexible-path/flex.css";
import "../c7f-branching-path/branch.css";
import "./decision.css";

export const metadata = { title: "Decision Appearance Pilot | Football Formation" };

export default async function DecisionAppearancePilotPage({ searchParams }: { searchParams: Promise<{ fixture?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  await connection();
  if (process.env.FOOTBALL_ENABLE_C7G_PILOT !== "1") notFound();
  return <C7dAppearancePilot flexible branching independentStyles decisions={(await searchParams).fixture === "decisions"} />;
}
