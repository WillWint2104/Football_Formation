import { closeViewSettings, openViewSettings } from "../fixtures/diagram-view-controls";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { diagramHref } from "../../lib/tactical/persistence";
import { COMPANION_DATABASE, COMPANION_STORE } from "../../lib/designer/companion-indexeddb";
import { decisionPath, pathReaderFixture } from "../fixtures/path-reader";
import { domainBundleSchema } from "../../lib/domain/validation";

async function capture(page: Page, info: TestInfo, name: string) {
  const directory = process.env.C7C_READER_EVIDENCE;
  if (directory) await page.screenshot({ path: join(directory, info.project.name + "-" + name + ".png") });
}
async function mockSnapshot(page: Page, complex = false) {
  const f = pathReaderFixture();
  if (complex) {
    const copy = f.bundle.scenes.find(scene => scene.id === f.scene.id && scene.revision === f.scene.revision)!;
    const positions = [[2.5, 3], [9.5, 10], [2.5, 17], [9.5, 3], [9.5, 17], [2.5, 10], [6, 6.5]];
    copy.entities.filter(entity => entity.kind === "player").forEach((entity, index) => {
      const [x, y] = positions[index];
      entity.position = { x, y };
    });
    const movement = copy.stages[0].tracks.find(track => track.kind === "player");
    if (movement?.kind === "player") movement.keyframes.forEach((keyframe, index) => { keyframe.position = { x: 2.5 + index * .25, y: 3 }; });
    copy.stages[0].tracks.push(...Array.from({ length: 9 }, (_, index) => {
      const path = decisionPath();
      path.layer = -2;
      path.appearance.opacity = 0.36;
      delete path.segmentOverrides;
      for (const node of path.nodes) { node.position.x = node.position.x * 0.8 + 0.12 * index; node.position.y += 0.18 * index - 0.75; }
      return { id: "complex-" + index, kind: "annotation" as const, visibleFrom: 0, visibleUntil: 2, annotation: path };
    }));
  }
  const snapshot = domainBundleSchema.parse(f.bundle);
  let writes = 0;
  await page.context().route("**/*", route => ["127.0.0.1", "localhost"].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort());
  await page.route("**/api/**", route => { if (route.request().method() !== "GET") writes++; return route.abort(); });
  await page.route("**/api/organizations", route => route.fulfill({ json: {
    organizations: [{ id: snapshot.organizationId, name: "Synthetic reader review club", version: 4 }],
  } }));
  await page.route("**/api/organizations/*/snapshot", route => route.request().method() === "GET"
    ? route.fulfill({ json: { version: 4, bundle: snapshot } })
    : (writes++, route.abort()));
  const presentation = {
    schemaVersion: "1.0", organizationId: snapshot.organizationId, id: "advanced-reader", revision: 1, title: "Read-only route review",
    originSession: null,
    blocks: [{ id: "decision-board", kind: "diagram", title: "Decide under pressure", notes: "",
      source: { kind: "scene", ref: { id: f.scene.id, revision: f.scene.revision }, seconds: 1 }, views: [] }],
  };
  await page.route("**/api/organizations/*/presentations*", route => route.request().method() === "GET"
    ? route.fulfill({ json: { presentations: [presentation] } })
    : (writes++, route.abort()));
  const url = "/sessions/view?" + new URLSearchParams({ session: f.session.id, revision: String(f.session.revision),
    organization: snapshot.organizationId, booking: "sample-4", bookingRevision: "1", activity: f.activity.id, diagram: "1" });
  return { ...f, snapshot, url, writes: () => writes };
}
const path = "[data-path-id=decision-pass]";

test("Saved Session Viewer explains an unsupported saved scene version without showing a substitute", async ({ page }) => {
  const f = await mockSnapshot(page);
  await page.route("**/api/organizations/*/snapshot", route => route.request().method() === "GET"
    ? route.fulfill({ status: 422, json: {} }) : route.fallback());
  await page.goto(f.url);
  await expect(page.getByRole("heading", { name: "Saved session unavailable" })).toBeVisible();
  await expect(page.getByText(/uses an unsupported tactical scene version/)).toBeVisible();
  await expect(page.locator(".scene-diagram")).toHaveCount(0);
  expect(f.writes()).toBe(0);
});

test("exact saved scene renders across viewer, existing editor and four station plans", async ({ page }, info) => {
  const f = await mockSnapshot(page);
  await page.goto(f.url);
  const tactical = page.getByRole("region", { name: "Tactical workspace" });
  const board = tactical.locator(".scene-diagram");
  await expect(board).toHaveAttribute("data-revision", String(f.scene.revision));
  await expect(board).toHaveAttribute("data-time", "1");
  await expect(board.locator(path)).toBeVisible();
  await expect(board.locator("[data-channel]")).toHaveCount(1);
  await capture(page, info, "viewer");
  const settings = await openViewSettings(tactical);
  await settings.getByRole("button", { name: "Grid plan", exact: true }).click();
  await settings.getByRole("combobox", { name: "Station count" }).selectOption("4");
  await settings.getByRole("combobox", { name: "Station arrangement" }).selectOption("grid");
  await closeViewSettings(settings);
  const grid = tactical.locator(".p6c-grid-board[data-ready=true]");
  await expect(grid.locator("defs " + path)).toHaveCount(1);
  await expect(grid.locator("[data-station-drawing]")).toHaveCount(4);
  await expect(grid).toHaveAttribute("data-plan-metrics", /"revision":4,"seconds":1/);
  await capture(page, info, "ground-layout");
  await page.goto(diagramHref(f.target));
  await expect(page.getByText("TacticalScene 1.1 · read only", { exact: true })).toBeVisible();
  await expect(page.locator(".scene-diagram").locator(path)).toBeVisible();
  await expect(page.getByRole("button", { name: "Save diagram", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();
  await capture(page, info, "tactical-editor");
  expect(f.writes()).toBe(0);
});

test("Session Designer previews exact mixed-package revisions without saving them", async ({ page }, info) => {
  const f = await mockSnapshot(page);
  await page.goto("/session-designer");
  await page.getByRole("button", { name: "Import Session & Diagrams", exact: true }).click();
  await page.getByLabel("Choose session and diagrams package").setInputFiles({ name: "reader-fixture.json",
    mimeType: "application/json", buffer: Buffer.from(JSON.stringify(f.pkg)) });
  const preview = page.getByRole("region", { name: "Package import preview" });
  await expect(preview.locator(path)).toBeVisible();
  await expect(preview.getByRole("button", { name: "Confirm & store locally" })).toHaveCount(0);
  await capture(page, info, "session-designer");
  await preview.getByRole("combobox", { name: "Read-only diagram" }).selectOption("1");
  await expect(preview.locator(".scene-diagram")).toHaveAttribute("data-revision", String(f.historical.revision));
  await expect(preview.locator(path)).toHaveCount(0);
  const packageJson = JSON.stringify(f.pkg);
  const stored = { version: 1, documentId: "advanced-reader", ownerVersion: 1, snapshots: [{
    ownerVersion: 1, savedAt: "2026-11-03T07:00:00.000Z", packageJson,
    sha256: createHash("sha256").update(packageJson).digest("hex"),
  }] };
  await page.evaluate(({ dbName, store, stored }) => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(dbName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(store, { keyPath: "documentId" });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction(store, "readwrite");
      transaction.objectStore(store).put(stored);
      transaction.onerror = () => reject(transaction.error);
      transaction.oncomplete = () => { db.close(); resolve(); };
    };
  }), { dbName: COMPANION_DATABASE, store: COMPANION_STORE, stored });
  await page.reload();
  await page.getByRole("button", { name: "Import Session & Diagrams", exact: true }).click();
  await page.getByRole("button", { name: /Inspect local package advanced-reader/ }).click();
  await expect(page.locator(path)).toBeVisible();
  await capture(page, info, "local-recovery");
  expect(f.writes()).toBe(0);
});

test("existing presentation and guide readers use the pinned version", async ({ page }, info) => {
  const f = await mockSnapshot(page);
  await page.goto("/presentations");
  await page.locator(".presentation-record").filter({ hasText: "Read-only route review" }).click();
  await page.getByRole("button", { name: "Present this section", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Coaching presentation" }).locator(path)).toBeVisible();
  await capture(page, info, "presentation");
  await page.goto("/guides?" + new URLSearchParams({ session: f.guide.session, revision: String(f.guide.revision) }));
  await expect(page.locator(path).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Generate illustrated PDF" })).toBeDisabled();
  await capture(page, info, "guide");
  expect(f.writes()).toBe(0);
});

test("Calendar exposes both exact revisions and keeps booking actions locked", async ({ page }, info) => {
  const f = await mockSnapshot(page);
  const booking = f.snapshot.events.find(event => event.id === "sample-4" && event.revision === 1)!;
  await page.goto("/calendar?" + new URLSearchParams({
    date: booking.localDate, view: "month", organization: f.snapshot.organizationId, team: booking.teamId,
  }));
  await page.getByRole("button", { name: new RegExp(booking.localDate) }).filter({ hasText: booking.title }).click();
  const preview = page.getByRole("complementary", { name: "Session preview" });
  const advancedActivity = preview.getByRole("combobox", { name: "Diagram activity" });
  if (await advancedActivity.count()) await advancedActivity.selectOption(f.activity.id);
  await expect(preview.locator(path)).toBeVisible();
  await preview.getByText("Booking & reuse", { exact: true }).click();
  await expect(preview.getByRole("button", { name: "Edit Booking" })).toBeDisabled();
  await preview.getByText("Booking & reuse", { exact: true }).click();
  await preview.getByRole("region", { name: "Session coaching information" }).evaluate(section => { section.scrollTop = 0; });
  await capture(page, info, "calendar");
  await preview.getByRole("button", { name: "Diagram 2 · r3" }).click();
  await expect(preview.locator(".scene-diagram")).toHaveAttribute("data-revision", "3");
  await expect(preview.locator(path)).toHaveCount(0);
  expect(f.writes()).toBe(0);
});

test("measures actual browser settling with complex diagrams, four stations and repeated previews", async ({ page }, info) => {
  const f = await mockSnapshot(page, true);
  const metrics = { project: info.project.name, viewport: page.viewportSize(), routeAndPaintMs: 0, fourStationMs: 0,
    repeatedPreviewMs: [] as number[], compactThumbnailMs: [] as number[] };
  const settled = () => page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  let start = performance.now();
  await page.goto(f.url);
  const tactical = page.getByRole("region", { name: "Tactical workspace" });
  await expect(tactical.locator(".scene-diagram [data-path-id]")).toHaveCount(10);
  await settled();
  metrics.routeAndPaintMs = performance.now() - start;
  const settings = await openViewSettings(tactical);
  await settings.getByRole("button", { name: "Grid plan", exact: true }).click();
  start = performance.now();
  await settings.getByRole("combobox", { name: "Station count" }).selectOption("4");
  await settings.getByRole("combobox", { name: "Station arrangement" }).selectOption("grid");
  await closeViewSettings(settings);
  await expect(tactical.locator(".p6c-grid-board defs [data-path-id]")).toHaveCount(10);
  await expect(tactical.locator(".p6c-grid-board [data-station-drawing]")).toHaveCount(4);
  await settled();
  metrics.fourStationMs = performance.now() - start;
  await capture(page, info, "complex-four-stations");
  await page.goto("/sessions?" + new URLSearchParams({ session: f.session.id, revision: String(f.session.revision),
    organization: f.snapshot.organizationId, view: "preview", activity: f.activity.id, diagram: "1",
    booking: "sample-4", bookingRevision: "1" }));
  const preview = page.getByRole("region", { name: "Saved session preview" });
  await expect(preview.getByRole("button", { name: "Diagram 1 · r4" })).toBeVisible();
  for (let i = 0; i < 6; i++) {
    await preview.getByRole("button", { name: "Diagram 2 · r3" }).click();
    start = performance.now();
    await preview.getByRole("button", { name: "Diagram 1 · r4" }).click();
    await expect(preview.locator(path)).toBeVisible();
    await settled();
    metrics.repeatedPreviewMs.push(performance.now() - start);
  }
  await capture(page, info, "session-library");
  await page.goto("/sessions");
  const search = page.getByRole("searchbox", { name: "Find sessions" });
  const cover = page.locator(".explorer-card-cover").locator(path).first();
  for (let i = 0; i < 6; i++) {
    await search.fill("No matching synthetic session");
    await expect(cover).toHaveCount(0);
    start = performance.now();
    await search.fill(f.session.content.title);
    await expect(cover).toBeVisible();
    await settled();
    metrics.compactThumbnailMs.push(performance.now() - start);
  }
  await capture(page, info, "thumbnail");
  expect(f.writes()).toBe(0);
  const directory = process.env.C7C_READER_EVIDENCE;
  if (directory) await writeFile(join(directory, info.project.name + "-performance.json"), JSON.stringify(metrics, null, 2));
});
