import { areaBounds } from "@/lib/tactical/viewport";
import { groundDimensions, stationType, type GroundPlanView } from "./TrainingGridPlanner";

export function GroundLayoutBrief({ view }: { view: GroundPlanView }) {
  const { plan, focused, picker } = view;
  const practiceSizes = [...new Set(plan.stations.map(station =>
    groundDimensions(station.area ? areaBounds(station.area) : station.extent)))];
  const repeats = plan.stations.filter(station => station.kind === "repeat").length;
  let provenance = "Saved setup";
  if (plan.authored) provenance = "Authored station positions";
  else if (repeats) provenance = `1 saved setup · ${repeats} illustrative ${repeats === 1 ? "copy" : "copies"}`;
  if (focused) provenance = focused.label + " · " + stationType[focused.station.kind];
  return <section className="viewer-guide-section viewer-ground-summary">
    <header><h3>Ground layout</h3>{picker}</header>
    <dl>
      <div><dt>{plan.authored ? "Areas" : "Stations"}</dt><dd>{plan.stations.length}</dd></div>
      <div><dt>Overall footprint</dt><dd>{groundDimensions(plan.extent)}</dd></div>
      <div><dt>Clear gap</dt><dd>{plan.clearance === null ? (plan.authored ? "As authored" : "—") : `${plan.clearance} m`}</dd></div>
      <div><dt>Practice area</dt><dd>{practiceSizes.length === 1 ? practiceSizes[0] : "Varies by station"}</dd></div>
    </dl>
    <p>{provenance}</p>
  </section>;
}
