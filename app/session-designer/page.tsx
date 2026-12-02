import type { Metadata } from "next";
import { SessionDesigner } from "@/components/designer/SessionDesigner";
import "../calendar/calendar.css";
import "../sessions/sessions.css";
import "./designer.css";
import "./refinement.css";
import "./package-import.css";
import "./activity-diagrams.css";
import "../tactical-editor/editor.css";
import "./local-authoring.css";
import "./light-foundation.css";
import "./tactical-workspace.css";
import "./diagram-print.css";
import "../calendar/programme.css";
import "../calendar/calendar-frame.css";
import "../authoring-frame.css";
import "../tactical-editor/light-workspace.css";
import "./workspace-consolidation.css";
import "./visual-recovery.css";
import "@/components/tactical/diagram-first.css";

import "../c7d-arrow-appearance/pilot.css";
import "../c7e-flexible-path/flex.css";
import "../c7f-branching-path/branch.css";
import "../c7g-decision-appearance/decision.css";

export const metadata: Metadata = { title: "Session Designer | Football Formation" };

/** Portable authoring has no authenticated API, organisation or hosted-service dependency. */
export default function SessionDesignerPage() { return <SessionDesigner localAdvanced={process.env.NODE_ENV === "development" && process.env.FOOTBALL_ENABLE_C7H_LOCAL === "1"} />; }
