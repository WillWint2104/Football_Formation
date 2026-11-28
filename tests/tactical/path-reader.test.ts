import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { containsReadOnlyScenes, tacticalSceneSchema } from "../../lib/domain/tactical-scene";
import { domainBundleSchema } from "../../lib/domain/validation";
import { PATH_LIMITS, pathSchema } from "../../lib/domain/tactical-path";
import { drawScene, serializeDrawing, type SvgNode } from "../../lib/tactical/drawing";
import { pathBounds } from "../../lib/tactical/path-geometry";
import { contentBounds, worldToScreen } from "../../lib/tactical/viewport";
import { evaluateScene } from "../../lib/tactical/evaluate";
import { gridPlan } from "../../lib/tactical/grid-plan";
import { resolveDiagramTarget, saveDiagram } from "../../lib/tactical/persistence";
import { decodeSavedSnapshot, type CoachingStore } from "../../lib/server/repositories/coaching";
import { handlePersistence } from "../../lib/server/persistence-http";
import { createGuidePdf, guideDiagramDrawing } from "../../lib/server/guide-pdf";
import { resolveSource } from "../../lib/presentations/contracts";
import { CompanionRepository, type CompanionRecord, type CompanionStorage } from "../../lib/designer/companion";
import { parseSessionPackageJson, serializeSessionPackageJson } from "../../lib/designer/package";
import { decisionPath, pathReaderFixture } from "../fixtures/path-reader";

const family = (nodes: SvgNode[]): SvgNode[] => nodes.flatMap(node => [node, ...family(node.children ?? [])]);
const frame = { width: 1120, height: 660, fit: "all" as const, seconds: 1, paint: "coaching-light" as const };
const render = (input: unknown) => drawScene(input, frame);
const one = (list: SvgNode[], key: string, value: string | number) => family(list).find(n => n.attrs[key] === value);

test("strict mixed readers preserve complete histories and refuse incompatible or disguised payloads", () => {
  const f = pathReaderFixture(), raw = { version: 4, bundle: f.bundle };
  assert.deepEqual(decodeSavedSnapshot(raw, f.bundle.organizationId), raw);
  assert.ok(containsReadOnlyScenes(f.bundle.scenes));
  const found = resolveDiagramTarget(f.bundle, f.target);
  assert.deepEqual(found.scene, f.scene);
  assert.ok(found.readOnly);
  const prior = resolveDiagramTarget(f.bundle, { ...f.target, diagram: 1 });
  assert.deepEqual(prior.scene, f.historical);
  assert.deepEqual(resolveSource(f.bundle, { kind: "scene", ref: { id: f.scene.id, revision: f.scene.revision }, seconds: 1 }).scene, f.scene);
  assert.throws(() => resolveSource(f.bundle, { kind: "scene", ref: { id: f.scene.id, revision: 30 }, seconds: 1 }), /Pinned scene/);
  assert.throws(() => resolveSource(f.bundle, { kind: "scene", ref: { id: f.scene.id, revision: f.scene.revision }, seconds: 6.1 }), /duration/);
  assert.throws(() => tacticalSceneSchema.parse({ ...f.scene, schemaVersion: "1.0" }), /require schemaVersion 1.1/);
  const disguised = structuredClone(f.scene);
  const lastTrack = disguised.stages[0].tracks.at(-1)!;
  if (lastTrack.kind === "annotation" && lastTrack.annotation.kind === "path") lastTrack.annotation.nodes = [];
  assert.throws(() => tacticalSceneSchema.parse({ ...disguised, schemaVersion: "1.0" }), /require schemaVersion 1.1/);
  const future = structuredClone(raw);
  Object.assign(future.bundle.scenes.at(-1)!, { schemaVersion: "1.2" });
  assert.throws(() => decodeSavedSnapshot(future, f.bundle.organizationId), /unsupported TacticalScene/);
  assert.throws(() => decodeSavedSnapshot(future, "other-club"), /Invalid saved organization/);
  const invalid = decisionPath();
  Object.assign(invalid.options[0].appearance ?? (invalid.options[0].appearance = {}), { body: { kind: "ribbon", profile: "widening", widthPx: 123 } });
  assert.throws(() => pathSchema.parse(invalid));
  assert.throws(() => pathSchema.parse({ ...decisionPath(), css: "url(https://example.invalid)" }));
  const overloaded = structuredClone(f.scene);
  const path = overloaded.stages[0].tracks.at(-1)!;
  overloaded.stages[0].tracks = Array.from({ length: 150 }, (_, index) => ({ ...path, id: "oversized-" + index }));
  assert.throws(() => tacticalSceneSchema.parse(overloaded), /aggregate path budget/);
});

test("mixed snapshots check encoded UTF-8 size before deep scene validation", () => {
  const f = pathReaderFixture();
  const extra = "é".repeat(PATH_LIMITS.snapshotBytes / 2);
  const oversized = { ...f.scene, extra };
  const bundle = { ...f.bundle, scenes: [...f.bundle.scenes, oversized] };
  const parsed = domainBundleSchema.safeParse(bundle);
  assert.equal(parsed.success, false);
  if (!parsed.success) assert.match(parsed.error.message, /encoded scene byte limit/);
  assert.throws(() => decodeSavedSnapshot({ version: 4, bundle }, bundle.organizationId), /Invalid saved organization/);
});

test("body styling keeps shared ink and framing invariant under reveal and applies to compact projection only", () => {
  const f = pathReaderFixture(), before = JSON.stringify(f.scene);
  const all = render(f.scene);
  const wide = drawScene(f.scene, { ...frame, pathReveal: { stageId: f.scene.stages[0].id,
    trackId: "decision-pass", optionIds: ["wide"] } });
  assert.deepEqual(wide.view, all.view);
  assert.deepEqual(one(all.nodes, "data-path-segments", "support"), one(wide.nodes, "data-path-segments", "support"));
  assert.ok(one(wide.nodes, "data-path-option", "wide"));
  assert.equal(one(wide.nodes, "data-path-option", "split"), undefined);
  assert.equal(one(wide.nodes, "data-path-option", "reset"), undefined);
  assert.ok(one(wide.nodes, "data-channel", 1));
  const compact = drawScene(f.scene, { ...frame, width: 240, height: 148, screen: { mode: "compact", id: "compact" } });
  const alternate = one(compact.nodes, "data-path-option", "reset")!;
  assert.ok(family([alternate]).some(n => Number(n.attrs.strokeWidth) >= 1.35));
  assert.ok(one(compact.nodes, "data-channel", 1));
  assert.equal(one(compact.nodes, "data-path-option-label", "wide"), undefined);
  assert.equal(all.croppedDetails, 0);
  assert.equal(compact.croppedDetails, 0);
  assert.equal(JSON.stringify(f.scene), before);
  assert.equal(serializeDrawing(render(f.scene)), serializeDrawing(all));
  assert.equal(one(all.nodes, "data-path-effect", "shadow")?.attrs.pointerEvents, "none");
  assert.throws(() => drawScene(f.scene, { ...frame, pathReveal: { stageId: "unknown", trackId: "decision-pass", optionIds: ["wide"] } }), /exact visible stage/);
});

test("shoulders share an exact tip and severe or short curves preserve bounded rendering", () => {
  const f = pathReaderFixture();
  const track = f.scene.stages[0].tracks.at(-1)!;
  assert.ok(track.kind === "annotation" && track.annotation.kind === "path");
  const path = track.annotation, endpoint = path.nodes.find(node => node.id === "split")!.position;
  const tipStrings = new Set<string>(), bodies = new Set<string>();
  for (const shoulder of ["defined", "blended", "swept"] as const) {
    path.appearance.endHead!.shoulder = shoulder;
    const drawing = render(f.scene);
    const branch = one(drawing.nodes, "data-path-option", "split")!;
    const tip = family([branch]).find(n => "data-path-tip" in n.attrs)!;
    const screen = worldToScreen(endpoint, drawing.view);
    const [x, y] = String(tip.attrs["data-path-tip"]).split(",").map(Number);
    assert.ok(Math.hypot(x - screen.x, y - screen.y) < 0.001);
    tipStrings.add(String(tip.attrs["data-path-tip"]));
    bodies.add(String(tip.attrs.points));
  }
  assert.equal(tipStrings.size, 1);
  assert.equal(bodies.size, 3);
  const primary = path.segments.find(segment => segment.id === "primary")!;
  assert.equal(primary.kind, "cubic");
  if (primary.kind === "cubic") {
    // A collinear reversal makes the offset unsafe before the true tangent points forward again.
    primary.fromControl = { x: 6, y: 0.4 };
    primary.toControl = { x: -8, y: -0.5 };
  }
  const hairpin = render(f.scene);
  const branch = one(hairpin.nodes, "data-path-option", "split")!;
  assert.ok(family([branch]).some(node => node.tag === "polyline"));
  assert.doesNotMatch(serializeDrawing(hairpin), /NaN|Infinity|<filter|<script/);
  const at = path.nodes.find(node => node.id === "read")!.position;
  endpoint.x = at.x + .015; endpoint.y = at.y;
  if (primary.kind === "cubic") {
    primary.fromControl = { x: .005, y: 0 }; primary.toControl = { x: -.005, y: 0 };
  }
  assert.doesNotMatch(serializeDrawing(render(f.scene)), /NaN|Infinity/);
});

test("true cubic extrema feed visual framing and repeated metric stations without paint inflation", () => {
  const f = pathReaderFixture();
  const track = f.scene.stages[0].tracks.at(-1)!;
  assert.ok(track.kind === "annotation" && track.annotation.kind === "path");
  const path = track.annotation, main = path.segments[1];
  assert.equal(main.kind, "cubic");
  if (main.kind === "cubic") { main.fromControl.y = -40; main.toControl.y = -38; }
  const extremes = pathBounds(path);
  assert.ok(extremes.minY < 0 && extremes.minY > -30);
  assert.equal(contentBounds(f.scene).minY, extremes.minY);
  const pose = evaluateScene(f.scene, 1), grid = gridPlan(f.scene, pose, f.activity.content.area ?? undefined, 4, "grid", 3);
  assert.equal(grid.stations.length, 4);
  const altered = structuredClone(f.scene);
  const selected = altered.stages[0].tracks.at(-1)!;
  assert.ok(selected.kind === "annotation" && selected.annotation.kind === "path");
  selected.annotation.appearance.halo = { color: "#dcfaed", opacity: .6, widthPx: 10 };
  assert.deepEqual(gridPlan(altered, evaluateScene(altered, 1), f.activity.content.area ?? undefined, 4, "grid", 3), grid);
  assert.equal(render(altered).croppedDetails, 0);
});

test("server readback accepts the mixed graph while stale and current writers acquire no write capability", async () => {
  const f = pathReaderFixture(), origin = "http://localhost";
  let writes = 0;
  const store: CoachingStore = { load: async () => ({ version: 4, bundle: f.bundle }), save: async () => { writes++; return 5; } };
  const auth = async () => ({ actor: "01975db0-2436-7f21-9c72-4d7860d3ed55", store });
  const org = f.bundle.organizationId;
  const response = await handlePersistence(new Request(origin + "/snapshot"), org, origin, auth);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).bundle, f.bundle);
  const olderClient = structuredClone(f.bundle);
  for (const owner of [...olderClient.sessions, ...olderClient.templates])
    for (const activity of owner.content.activities) activity.content.diagrams = activity.content.diagrams.filter(pin => pin.scene.revision !== f.scene.revision || pin.scene.id !== f.scene.id);
  for (const exercise of olderClient.exercises) exercise.content.diagrams = exercise.content.diagrams.filter(pin => pin.scene.revision !== f.scene.revision || pin.scene.id !== f.scene.id);
  olderClient.scenes = olderClient.scenes.filter(s => s.schemaVersion === "1.0");
  domainBundleSchema.parse(olderClient);
  for (const bundle of [f.bundle, olderClient]) {
    const request = new Request(origin + "/snapshot", { method: "POST",
      headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ expectedVersion: 4, bundle }) });
    assert.equal((await handlePersistence(request, org, origin, auth)).status, 409);
  }
  assert.equal(writes, 0);
  assert.throws(() => saveDiagram(f.bundle, f.target, f.scene), /compatible writer/);
});

test("mixed portable bytes round-trip and recovery preserves both versions without a put", async () => {
  const f = pathReaderFixture(), serialized = serializeSessionPackageJson(f.pkg);
  assert.ok(serialized.ok);
  const parsed = parseSessionPackageJson(serialized.value);
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.value.scenes, f.pkg.scenes);
  const old = structuredClone(f.pkg);
  const legacy = { ...old, schemaVersion: "1.0" as const, scenes: [f.historical] };
  legacy.document.session.activities[0].diagrams = [legacy.document.session.activities[0].diagrams[1]];
  const legacyBytes = serializeSessionPackageJson(legacy);
  assert.ok(legacyBytes.ok);
  const snapshot = (ownerVersion: number, packageJson: string) => ({
    ownerVersion, savedAt: "2026-11-03T12:00:00.000Z", packageJson,
    sha256: createHash("sha256").update(packageJson).digest("hex"),
  });
  const state: CompanionRecord = { version: 1, ownerVersion: 2, documentId: "immutable", snapshots: [
    snapshot(2, legacyBytes.value), snapshot(1, serialized.value),
  ] };
  let puts = 0;
  const storage: CompanionStorage = { async transact(_mode, work) { const result = work([state]); if (result.put) puts++; return result.value; } };
  const repo = new CompanionRepository(storage);
  const original = JSON.stringify(state);
  const read = await repo.read("immutable");
  assert.ok(read.ok && read.value.status === "ready");
  assert.equal(read.value.snapshot.packageJson, legacyBytes.value);
  const stale = await repo.save("immutable", 2, legacy);
  assert.ok(!stale.ok && stale.error.code === "read_only");
  const attempt = await repo.create(f.pkg);
  assert.ok(!attempt.ok && attempt.error.code === "read_only");
  assert.equal(puts, 0);
  assert.equal(JSON.stringify(state), original);
  state.snapshots[0] = snapshot(2, JSON.stringify({ ...JSON.parse(serialized.value), schemaVersion: "9.0" }));
  const future = await repo.read("immutable");
  assert.ok(future.ok && future.value.status === "invalid");
  assert.match(future.value.messages.join(" "), /unsupported tactical scene version/);
  assert.equal(future.value.recoverable?.packageJson, serialized.value);
});

test("the production guide composer reads exact mixed pins, with deterministic advanced print provenance", async () => {
  const f = pathReaderFixture();
  const a = guideDiagramDrawing(f.scene, f.activity, 1, 400, 260);
  assert.equal(a.croppedDetails, 0);
  assert.match(serializeDrawing(a), /data-path-id="decision-pass"/);
  const first = await createGuidePdf(f.bundle, f.guide), second = await createGuidePdf(f.bundle, f.guide);
  assert.deepEqual(first.manifest, second.manifest);
  assert.match(first.manifest.rendererVersion, /paths-1.1/);
  assert.deepEqual(first.manifest.diagrams.slice(-2).map(d => [d.scene.id, d.scene.revision, d.seconds]),
    [[f.scene.id, f.scene.revision, 1], [f.historical.id, f.historical.revision, 1]]);
  async function stable(bytes: Uint8Array) {
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
    for (const page of pdf.getPages()) assert.deepEqual(page.getSize(), { width: 595.28, height: 841.89 });
    pdf.setCreationDate(new Date(0)); pdf.setModificationDate(new Date(0));
    return pdf.save();
  }
  assert.deepEqual(await stable(first.bytes), await stable(second.bytes));
});
