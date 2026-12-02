import assert from "node:assert/strict";
import test from "node:test";
import { localTacticalWorkspace, nextLocalSnapshot, checkedLocalSnapshot } from "../../lib/coaching/local-tactical-workspace";
import { savedSessionPackage } from "../../lib/designer/saved-session-package";
import { resolvePackageDiagram, serializeSessionPackageJson, parseSessionPackageJson } from "../../lib/designer/package";
import { openEditableScene, validateAuthoredScene } from "../../lib/tactical/authored-scene";
import { arrowAppearanceKey } from "../../lib/tactical/arrow-appearance-preview";
import { straightFlexGeometry } from "../../lib/tactical/flex-geometry";
import { nestedBranchFixture } from "../../lib/tactical/branching-fixtures";
import { resolveDiagramTarget, saveDiagram } from "../../lib/tactical/persistence";
import { createGuidePdf } from "../../lib/server/guide-pdf";
import { newActivity, newSession, reviseSession, reviseExercise, reviseTemplate } from "../../lib/coaching/sessions";
import type { TacticalScene } from "../../lib/domain/tactical-scene";

function fixture() {
  const local = localTacticalWorkspace(), { scene: initial, paths } = nestedBranchFixture();
  const scene = { ...initial, id: "local-path", organizationId: local.bundle.organizationId };
  const event = local.bundle.events.find(booking => booking.title === "Rondos & Positional Play")!;
  const ref = { kind: "session", id: event.session!.id, revision: event.session!.revision, activity: "activity-1", event: event.id, booking: event.revision, diagram: null } as const;
  const [key, route] = Object.entries(paths)[0];
  const flexPaths = { [key]: { ...route, layer: -2, sharedAppearance: { color: "#054eaa" }, segmentOverrides: [{ segment: "return", appearance: { opacity: .7 } }] } };
  const authored = validateAuthoredScene({ scene, flexPaths, appearances: {} }, "1.0");
  return { local, ref, scene, authored };
}

test("C7h round-trips the authored graph and keeps ordinary endpoint edits in 1.0", () => {
  const { scene, authored } = fixture();
  assert.equal(authored.schemaVersion, "1.1");
  const reopened = openEditableScene(authored);
  assert.deepEqual(validateAuthoredScene(reopened, "1.1"), authored);
  const arrow = scene.stages[0].tracks[0];
  assert.ok(arrow.kind === "annotation" && arrow.annotation.kind === "arrow");
  arrow.annotation.to.x += 2;
  assert.deepEqual(validateAuthoredScene(openEditableScene(scene), "1.0"), scene);
  const frame = openEditableScene(scene);
  const key = arrowAppearanceKey(scene.stages[0].id, arrow.id);
  const restored = { ...frame, flexPaths: { [key]: straightFlexGeometry(arrow.annotation.from, arrow.annotation.to) } };
  assert.deepEqual(validateAuthoredScene(restored, "1.0"), scene);
  assert.ok(!JSON.stringify(authored).includes("reveals"));
});

test("C7h create, convert, revise, and reopen immutable owner pins without weakening default writers", () => {
  const { local, ref, scene, authored } = fixture();
  assert.throws(() => saveDiagram(local.bundle, ref, authored), /require a compatible writer/);
  const legacy = saveDiagram(local.bundle, ref, scene, 0, true);
  const advanced = saveDiagram(legacy.bundle, legacy.target, { ...authored, revision: legacy.scene.revision }, 0, true);
  const revised = saveDiagram(advanced.bundle, advanced.target, advanced.scene, 0, true);
  assert.deepEqual(advanced.bundle.scenes, revised.bundle.scenes.slice(0, 2));
  assert.equal(resolveDiagramTarget(revised.bundle, legacy.target, true).scene?.schemaVersion, "1.0");
  assert.equal(resolveDiagramTarget(revised.bundle, advanced.target, true).scene?.revision, 2);
  assert.ok(resolveDiagramTarget(revised.bundle, advanced.target, true).readOnly);
  assert.equal(revised.scene.revision, 3);
  assert.throws(() => saveDiagram(revised.bundle, revised.target, { ...scene, revision: 3 }, 0, true), /cannot be saved as a legacy scene/);
  const before = nextLocalSnapshot(local, local, legacy.bundle);
  const after = nextLocalSnapshot(before, before, revised.bundle);
  assert.throws(() => nextLocalSnapshot(after, before, revised.bundle), /Another tab/);
  const changed = structuredClone(revised.bundle);
  changed.scenes[0].stages[0].title = "Substituted historical stage";
  assert.throws(() => nextLocalSnapshot(after, after, changed), /immutable/);
  assert.throws(() => checkedLocalSnapshot({ ...after, bundle: { ...after.bundle, organizationId: "foreign" } }));
});

test("C7h local reuse and portable packages resolve both versions and the real guide composer respects the exact pin", async () => {
  const { local, ref, scene, authored } = fixture();
  const legacy = saveDiagram(local.bundle, ref, scene, 0, true);
  const source = legacy.bundle.sessions.find(session => session.id === ref.id && session.revision === legacy.target.revision)!;
  const exercise = { ...legacy.bundle.exercises[0], content: source.content.activities[1].content };
  const updated = reviseExercise(legacy.bundle, exercise);
  const reusable = updated.exercises.find(item => item.id === exercise.id && item.revision === 2)!;
  const template = { ...updated.templates[0], content: { ...source.content, activities: [newActivity(reusable, () => "exercise-local")] } };
  const library = reviseTemplate(updated, template);
  const savedTemplate = library.templates.find(item => item.id === template.id && item.revision === 2)!;
  const copy = newSession(library, source.teamId!, savedTemplate, () => "independent-local");
  const extra = structuredClone(copy.content.activities[0]); extra.id = "advanced-copy";
  copy.content.activities.push(extra);
  const savedCopy = reviseSession(library, copy);
  const target = { kind: "session", id: copy.id, revision: savedCopy.session.revision, activity: extra.id, diagram: 0 } as const;
  const result = saveDiagram(savedCopy.bundle, target, { ...authored, revision: 1 } as TacticalScene, 0, true);
  const exact = result.bundle.sessions.find(session => session.id === copy.id && session.revision === result.target.revision)!;
  const pkg = savedSessionPackage(result.bundle, exact);
  assert.deepEqual(pkg.scenes.map(item => item.schemaVersion), ["1.0", "1.1"]);
  const json = serializeSessionPackageJson(pkg);
  assert.ok(json.ok);
  const reopened = parseSessionPackageJson(json.value);
  assert.ok(reopened.ok);
  const diagram = resolvePackageDiagram(reopened.value, extra.id, 0);
  assert.ok(diagram.ok);
  assert.deepEqual(diagram.value.scene, result.scene);
  const guide = await createGuidePdf(result.bundle, { session: copy.id, revision: exact.revision });
  assert.deepEqual(guide.manifest.diagrams.map(item => item.scene.revision), [1, 2]);
  assert.equal(Buffer.from(guide.bytes.subarray(0, 5)).toString(), "%PDF-");
});
