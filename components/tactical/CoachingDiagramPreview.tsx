"use client";

import { ChevronLeft, ChevronRight, Layers2, RotateCcw } from "lucide-react";
import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { TacticalScene, TrainingArea } from "@/lib/domain/tactical-scene";
import { coachingScreenOptions, coachingAreaWarning, coachingOpeningFrame, coachingExerciseArea } from "@/lib/tactical/coaching-view";
import { diagramRotation, focusedFootballArea, measuredComposition, type FootballFocus, type PageComposition, type ViewOrientation } from "@/lib/tactical/diagram-first";
import { fitViewport, type Rotation } from "@/lib/tactical/viewport";
import { evaluateScene } from "@/lib/tactical/evaluate";
import { stageRanges } from "@/lib/tactical/animation";
import type { DiagramSize } from "@/lib/tactical/screen-presentation";
import { SceneDiagram } from "./SceneDiagram";
import { GroundLayoutPresentation } from "./GroundLayoutPresentation";
import { gridDepth, gridWidth, type InventoryItem } from "@/lib/tactical/grid-plan";
import { GroundLayoutBrief } from "./GroundLayoutBrief";
import type { GroundPlanView } from "./TrainingGridPlanner";
import { ViewSettings } from "./ViewSettings";
import "./coaching-preview.css";

type Frame = "exercise" | "all" | "pitch";
const frames: { value: Frame; label: string; short: string }[] = [
  { value: "exercise", label: "Fit exercise", short: "Exercise" },
  { value: "pitch", label: "Fit pitch", short: "Pitch" },
  { value: "all", label: "Fit all content", short: "All" },
];
type Props = {
  scene: TacticalScene; title: string; seconds: number; area?: TrainingArea | null;
  workspaceTurf?: boolean;
  fit?: Frame; screenMode: DiagramSize; onFitChange?: (fit: Frame) => void;
  designer?: { commands?: ReactNode; activityId: string; equipment?: readonly InventoryItem[] };
  presentation?: { action: ReactNode; attachments: ReactNode; activityId: string; diagramIndex: number;
    equipment?: readonly InventoryItem[]; groundBrief?: HTMLElement | null; singleDiagram?: boolean };
};

/** Accept only an already resolved owner snapshot; this adapter has no storage or save operation. */
export function CoachingDiagramPreview(props: Props) {
  let savedStage: string;
  try {
    coachingScreenOptions(props.scene, props.seconds, props.area);
    savedStage = evaluateScene(props.scene, props.seconds).stage?.id ?? "";
  }
  catch { return <p role="alert">The exact diagram or representative time is unavailable. No substitute was selected.</p>; }
  return <Preview key={JSON.stringify([props.scene.organizationId, props.scene.id, props.scene.revision, props.seconds, props.area])} {...props} savedStage={savedStage} />;
}

function Preview({ scene, title, seconds: savedSeconds, savedStage, area, fit = "exercise", screenMode, onFitChange, presentation, workspaceTurf, designer }: Props & { savedStage: string }) {
  const isViewer = !!presentation;
  const diagramFirst = !!(presentation || designer);
  const continuousTurf = workspaceTurf || isViewer && scene.context?.kind === "neutral";
  const opening = useMemo(() => isViewer ? coachingOpeningFrame(scene, savedSeconds, area) : undefined, [isViewer, scene, savedSeconds, area]);
  const [seconds, setSeconds] = useState(savedSeconds), [selected, setSelected] = useState(savedStage);
  const [manualFrame, setManualFrame] = useState<Frame>();
  const [layout, setLayout] = useState<PageComposition>("auto");
  const [orientation, setOrientation] = useState<ViewOrientation>("auto");
  const [rotation, setRotation] = useState<Rotation>(0);
  const [focus, setFocus] = useState<FootballFocus>("authored");
  const [visibility, setVisibility] = useState({ equipment:true, labels:true });
  const focusedArea = useMemo(() => diagramFirst ? focusedFootballArea(scene, focus) : undefined, [diagramFirst, scene, focus]);
  const frame = onFitChange ? fit : manualFrame ?? (focusedArea ? "exercise" : opening?.fit) ?? fit;
  const chooseFrame = onFitChange ?? setManualFrame;
  const ranges = stageRanges(scene), index = ranges.findIndex(r => r.stage.id === selected), range = ranges[index];
  const stageSelect = useRef<HTMLSelectElement>(null);
  const atSavedMoment = seconds === savedSeconds && selected === savedStage;
  const choose = (next: number) => { const r = ranges[next]; if (r) { setSelected(r.stage.id); setSeconds(r.start); } };
  const options = { ...coachingScreenOptions(scene, seconds, area, frame), poseStageId: selected || undefined };
  const timed = ranges.length > 1 || scene.stages.some(stage => stage.durationSeconds !== 1 || stage.hiddenEntityIds?.length
    || stage.tracks.some(track => track.kind !== "annotation" || track.visibleFrom > 0 || track.visibleUntil < stage.durationSeconds));
  if (opening && frame === "all") {
    options.rotation = opening.allRotation ?? options.rotation;
    if (opening.omitArea) {
      options.exerciseArea = undefined;
      options.authoredArea = undefined;
    }
  }
  if (screenMode === "expanded") options.padding = 26;
  if (diagramFirst) {
    const areaInView = frame === "exercise" ? focusedArea ?? coachingExerciseArea(scene, area)
      : { origin: { x: 0, y: 0 }, ...scene.field };
    const baseRotation = diagramRotation(scene, areaInView, frame === "pitch" ? "authored" : focus,
      frame === "pitch" && orientation === "auto" ? "landscape" : orientation, rotation);
    options.rotation = frame === "all" && orientation === "auto" && opening?.allRotation !== undefined && scene.context?.kind !== "pitch"
      ? ((opening.allRotation + rotation) % 360) as Rotation : baseRotation;
    options.padding = frame === "all" ? 26 : 15;
    options.labels = visibility.labels;
    if (focusedArea && frame === "exercise") {
      options.fit = "custom";
      options.customArea = focusedArea;
    }
  }
  const stageNavigation = range ? <>
    <button type="button" aria-label="Previous scene stage" disabled={index <= 0} onClick={() => choose(index - 1)}>‹</button>
    <label>Scene stage <select ref={stageSelect} aria-label="Scene stage" value={selected} onChange={e => choose(ranges.findIndex(r => r.stage.id === e.target.value))}>{ranges.map((r, i) => <option key={r.stage.id} value={r.stage.id}>{i + 1} / {ranges.length} · {r.stage.title}</option>)}</select></label>
    <button type="button" aria-label="Next scene stage" disabled={index === ranges.length - 1} onClick={() => choose(index + 1)}>›</button>
  </> : <strong>Static diagram</strong>;
  const fitControls = <div className="coaching-fit-controls" role="group" aria-label="Fit diagram">
    {frames.map(({ value, label, short }) => <button key={value} type="button" aria-pressed={frame === value}
      aria-label={workspaceTurf && value === "pitch" && scene.context?.kind === "neutral" ? "Fit boundary" : presentation ? value === "all" ? "Fit all" : label : undefined}
      onClick={() => chooseFrame(value)}>{workspaceTurf && value === "pitch" && scene.context?.kind === "neutral" ? "Fit boundary" : presentation ? short : label}</button>)}
  </div>;
  const reset = (!atSavedMoment || diagramFirst && timed) && <button className={diagramFirst ? "diagram-first-reset" : undefined} type="button" disabled={atSavedMoment} onClick={() => {
    stageSelect.current?.focus();
    setSeconds(savedSeconds);
    setSelected(savedStage);
  }} aria-label={diagramFirst ? "Saved view" : undefined} title={diagramFirst ? "Return to saved view" : undefined}>
    {diagramFirst ? <RotateCcw size={15} aria-hidden="true" /> : `Saved moment · ${savedSeconds} s`}
  </button>;
  const pose = range && (!workspaceTurf || timed) && <label className="coaching-stage-time">Pose <input aria-label="Scene stage pose seconds" type="range" min={0} max={range.stage.durationSeconds} step={0.01} value={Math.max(0, seconds - range.start)} onChange={e => setSeconds(range.start + Number(e.target.value))} /><span>{(seconds - range.start).toFixed(1)} s</span></label>;
  const drawing = (overlay?: ReactNode, coachingFrame?: string) => <div className={`coaching-preview-surface${continuousTurf ? " recovery-turf" : ""}`} data-practice-context={continuousTurf ? scene.context?.kind : undefined}><SceneDiagram scene={scene} title={title} screenMode={screenMode} sizingSeconds={savedSeconds}
    hideEquipment={diagramFirst && !visibility.equipment} options={continuousTurf ? { ...options, surface: "transparent", padding: diagramFirst ? options.padding : 16 } : options}
    viewer={diagramFirst ? { overlay, coachingFrame, contextualDetails: isViewer, onShowAll: frame !== "all" ? () => chooseFrame("all") : undefined,
      frameNote: frame === "all" && opening?.fit === "all"
        ? opening.omitArea ? "Fit all · This attachment sits outside the activity area." : "Fit all · Includes content beyond the exercise boundary."
        : undefined } : undefined} /></div>;
  const warning = coachingAreaWarning(scene, area);
  const recovered = (overlay?: ReactNode, caption?: string, planSettings?: ReactNode, ground?: GroundPlanView) => {
    const target = fitViewport(scene, { ...options, width:1000, height:640, fit:options.fit ?? frame }).target;
    const turned = options.rotation === 90 || options.rotation === 270;
    const length = target.maxX - target.minX, width = target.maxY - target.minY;
    const physicalRatio = turned ? width / length : length / width;
    const groundBounds = ground && !ground.overview && (ground.focused?.station.extent ?? ground.plan.extent);
    const groundAspect = groundBounds ? gridWidth(groundBounds) / gridDepth(groundBounds) : undefined;
    const ratio = Math.min(4, Math.max(.32, physicalRatio));
    const half = focus !== "authored" || (scene.context?.kind === "pitch" && scene.context.region.endsWith("-half"));
    let recommended = measuredComposition(groundAspect ?? physicalRatio);
    if (ground?.overview) recommended = "wide";
    if (!ground && frame !== "pitch" && half) recommended = "vertical";
    const composition = layout === "auto" ? recommended : layout;
    const hasGroundBrief = ground && presentation?.groundBrief;
    const heading = ground?.focused ? title + " — " + ground.focused.label : title;
    return <div className="coaching-diagram-preview diagram-first-preview" data-saved-time={savedSeconds} data-composition={composition}
      data-recommended-composition={recommended} data-repeated-stations={ground && !ground.plan.authored && ground.plan.stations.length > 1 || undefined}>
      <div className="diagram-first-toolbar" aria-label="Diagram controls">
        {presentation && <div className="viewer-board-title">
          <h2>{heading}</h2>
          <p>{presentation.singleDiagram && "Diagram 1 of 1 · "}{range ? `Stage ${index + 1} of ${ranges.length}` : "Static diagram"}</p>
        </div>}
        {designer?.commands || presentation?.attachments}
        <div className="diagram-first-stage-nav" role="group" aria-label="Authored stage navigation">
          {range && ranges.length > 1 ? <>
            <button type="button" aria-label="Previous scene stage" aria-disabled={index <= 0} onClick={() => choose(index - 1)}><ChevronLeft size={16} aria-hidden="true" /></button>
            <select ref={stageSelect} aria-label="Scene stage" value={selected} title={range.stage.title}
              onChange={event => choose(ranges.findIndex(item => item.stage.id === event.target.value))}>
              {ranges.map((item, i) => <option key={item.stage.id} value={item.stage.id}>
                {!isViewer && `Stage ${i + 1} · `}
                {item.stage.title}
              </option>)}
            </select>
            <button type="button" aria-label="Next scene stage" aria-disabled={index === ranges.length - 1} onClick={() => choose(index + 1)}><ChevronRight size={16} aria-hidden="true" /></button>
          </> : !isViewer && <span><Layers2 size={14} aria-hidden="true" />Static diagram</span>}
          {reset}
        </div>
        <div className="diagram-first-toolbar-end">
          {!hasGroundBrief && (isViewer || ground?.focused) && ground?.picker}
          <ViewSettings compact={isViewer}>
            <div className="diagram-first-fields">
              <label>Page layout<select data-view-focus value={layout} onChange={event => setLayout(event.target.value as PageComposition)}>
                <option value="auto">Auto</option><option value="wide">Wide tactical</option><option value="balanced">Balanced practice</option><option value="vertical">Vertical tactical</option>
              </select></label>
              <label>Orientation<select value={orientation} onChange={event => setOrientation(event.target.value as ViewOrientation)}>
                <option value="auto">Auto</option><option value="landscape">Landscape</option><option value="portrait">Portrait</option>
              </select></label>
              {scene.context?.kind === "pitch" && <label>Football view<select value={focus} onChange={event => { setFocus(event.target.value as FootballFocus); chooseFrame("exercise"); }}>
                <option value="authored">Authored context</option><option value="attacking-half">Attacking half</option><option value="defensive-half">Defensive half</option>
              </select></label>}
              <button type="button" onClick={() => setRotation(((rotation + 90) % 360) as Rotation)} aria-label="Rotate diagram clockwise">Rotate · {rotation}°</button>
            </div>
            <div className="diagram-first-popover-fit">{fitControls}{pose}</div>
            <div className="diagram-first-visibility">
              <label><input type="checkbox" checked={visibility.equipment} onChange={event => setVisibility({ ...visibility, equipment:event.target.checked })} />Equipment</label>
              <label><input type="checkbox" checked={visibility.labels} onChange={event => setVisibility({ ...visibility, labels:event.target.checked })} />Labels</label>
            </div>
            {planSettings}
          </ViewSettings>
          {presentation?.action}
        </div>
      </div>
      {warning && <p className="coaching-area-warning" role="status">{warning}</p>}
      <div className="diagram-first-frame" data-ground-layout={groundBounds ? "true" : undefined} data-ground-overview={ground?.overview || undefined}
        style={{ "--diagram-first-ratio":ratio, "--ground-aspect":groundAspect } as CSSProperties}>{drawing(overlay, caption)}</div>
      {ground && hasGroundBrief && createPortal(<GroundLayoutBrief view={ground} />, hasGroundBrief)}
    </div>;
  };
  if (diagramFirst) return presentation || designer && scene.context?.kind === "neutral" ? <GroundLayoutPresentation scene={scene}
    identity={JSON.stringify([presentation?.activityId ?? designer?.activityId,presentation?.diagramIndex,scene.organizationId,scene.id,scene.revision,savedSeconds,area])}
    seconds={seconds} savedSeconds={savedSeconds} stage={selected} options={options}
    equipment={presentation?.equipment ?? designer?.equipment ?? []} visibility={visibility} recommendArrangement={isViewer}>{recovered}</GroundLayoutPresentation> : recovered();
  return <div className="coaching-diagram-preview" data-saved-time={savedSeconds}>
    <div className="coaching-scene-controls">{workspaceTurf && !timed ? <strong>Static diagram</strong> : stageNavigation}{pose}{fitControls}{reset}</div>
    {warning && <p className="coaching-area-warning" role="status">{warning}</p>}
    {drawing()}
    {workspaceTurf && <details className="coaching-preview-provenance coaching-pin-disclosure">
      <summary>Saved diagram details</summary>
      <p>Revision {scene.revision} · Saved moment {savedSeconds} s · Viewing {seconds.toFixed(1)} s{!atSavedMoment ? " · view only; saved pin unchanged" : ""}</p>
    </details>}
    {!workspaceTurf && !presentation && <span className="coaching-preview-provenance">r{scene.revision} · Saved moment {savedSeconds} s · Viewing {seconds.toFixed(1)} s{!atSavedMoment ? " · view only; saved pin unchanged" : ""}</span>}
  </div>;
}
