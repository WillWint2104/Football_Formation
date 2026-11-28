import type { TacticalPath } from "../../lib/domain/tactical-path";
import type { Appearance } from "../../lib/domain/tactical-appearance";
import { tacticalSceneSchema } from "../../lib/domain/tactical-scene";
import { domainBundleSchema } from "../../lib/domain/validation";
import { companionExample } from "./companion";
import { coachingPresentationBundle } from "./coaching-presentation";

export function pathAppearance(overrides: Partial<Appearance> = {}): Appearance {
  return { color: "#effffb", opacity: 1, strokeWidthPx: 2.3, pattern: "solid", cap: "round", join: "round",
    startHead: null, endHead: { shape: "broad", shoulder: "blended", lengthPx: 22, widthPx: 19 },
    outline: { color: "#203d35", opacity: .8, widthPx: 1.25 }, halo: null, shadow: null, ...overrides };
}

export function decisionPath(): TacticalPath {
  return {
    kind: "path", movement: "pass", root: "receive", layer: 1,
    appearance: pathAppearance({ body: { kind: "ribbon", profile: "widening", widthPx: 12 }, color: "#b0ffee" }),
    sharedAppearance: { color: "#fcffec", body: { kind: "ribbon", profile: "uniform", widthPx: 5.5 } },
    nodes: [
      { id: "receive", point: "corner", position: { x: 2, y: 11 } },
      { id: "read", point: "corner", position: { x: 5.5, y: 11 } },
      { id: "split", point: "corner", position: { x: 10.6, y: 11.5 } },
      { id: "wide", point: "corner", position: { x: 9, y: 17 } },
      { id: "recycle", point: "corner", position: { x: 2.8, y: 5.4 } },
    ],
    segments: [
      { id: "support", kind: "line", from: "receive", to: "read" },
      { id: "primary", kind: "cubic", from: "read", to: "split", fromControl: { x: 1.7, y: -1.8 }, toControl: { x: -1.6, y: -.45 } },
      { id: "outside", kind: "cubic", from: "read", to: "wide", fromControl: { x: 1.3, y: 2.5 }, toControl: { x: -.8, y: -1.5 } },
      { id: "return", kind: "cubic", from: "read", to: "recycle", fromControl: { x: -.4, y: -2.2 }, toControl: { x: 1.6, y: 1.4 } },
    ],
    options: [
      { id: "split", terminal: "split", label: "Split the line", role: "preferred" },
      { id: "wide", terminal: "wide", label: "Go wide", role: "alternative", appearance: {
        color: "#fff0aa", body: { kind: "channel", profile: "uniform", widthPx: 9, wallPx: 2.6 },
        endHead: { shape: "classic", shoulder: "swept", lengthPx: 19, widthPx: 16 },
      } },
      { id: "reset", terminal: "recycle", label: "Recycle", role: "alternative", appearance: {
        color: "#e5f5ff", body: null, pattern: "dot", opacity: .94, strokeWidthPx: 2.2,
        endHead: { shape: "open", lengthPx: 13, widthPx: 10 },
      } },
    ],
    segmentOverrides: [{ segment: "primary", appearance: {
      body: { kind: "ribbon", profile: "widening", widthPx: 13 },
      shadow: { color: "#17342e", opacity: .45, offsetX: 2, offsetY: 2, softnessPx: 2 },
    } }],
  };
}

export function pathReaderFixture() {
  const { bundle, session, scene: historical } = coachingPresentationBundle(3, 20);
  const scene = structuredClone(historical);
  scene.schemaVersion = "1.1"; scene.revision = historical.revision + 1;
  scene.stages[0].title = "Decide under pressure";
  scene.stages[0].tracks.push({ id: "decision-pass", kind: "annotation", visibleFrom: 0, visibleUntil: 2, annotation: decisionPath() });
  tacticalSceneSchema.parse(scene);
  bundle.scenes.push(scene);
  const activity = session.content.activities[1];
  activity.content.diagrams = [
    { scene: { id: scene.id, revision: scene.revision }, representativeSeconds: 1 },
    { scene: { id: historical.id, revision: historical.revision }, representativeSeconds: 1 },
  ];
  const exercise = bundle.exercises[0], template = bundle.templates[0];
  if (exercise) exercise.content.diagrams = [activity.content.diagrams[0]];
  if (template?.content.activities[0]) template.content.activities[0].content.diagrams = [activity.content.diagrams[0]];
  const { document } = companionExample();
  document.session.name = "Decision routes · reader fixture";
  document.session.activities[0].diagrams = structuredClone(activity.content.diagrams);
  const pkg = { format: "football-formation-session-package" as const, schemaVersion: "1.1" as const,
    sceneNamespace: scene.organizationId, document, scenes: [historical, scene] };
  return { bundle: domainBundleSchema.parse(bundle), scene, historical, session, activity, pkg,
    guide: { session: session.id, revision: session.revision },
    target: { kind: "session" as const, id: session.id, revision: session.revision, activity: activity.id, diagram: 0,
      event: "sample-4", booking: 1 } };
}
