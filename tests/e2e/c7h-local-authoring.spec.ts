import { expect, test, type Page } from "@playwright/test";
import { localTacticalWorkspace, nextLocalSnapshot } from "../../lib/coaching/local-tactical-workspace";
import { fromSession } from "../../lib/presentations/contracts";
import { validateAuthoredScene } from "../../lib/tactical/authored-scene";
import { nestedBranchFixture } from "../../lib/tactical/branching-fixtures";
import { diagramHref, saveDiagram } from "../../lib/tactical/persistence";

const optedIn = process.env.FOOTBALL_ENABLE_C7H_LOCAL === "1";

type RecoveryWindow = Window & { releasePresentationSave?: () => void };

function recoveryRecords(page: Page, changes: Record<string, unknown> = {}) {
  return page.evaluate(changes => new Promise<Record<string, unknown>>((resolve, reject) => {
    const request = indexedDB.open("football-formation.c7h.isolated", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("workspace");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const tx = database.transaction("workspace", Object.keys(changes).length ? "readwrite" : "readonly");
      const store = tx.objectStore("workspace");
      for (const [key, value] of Object.entries(changes)) store.put(value, key);
      const keys = store.getAllKeys(), values = store.getAll();
      tx.oncomplete = () => {
        database.close();
        resolve(Object.fromEntries(keys.result.map((key, index) => [key, values.result[index]])));
      };
      tx.onabort = () => { database.close(); reject(tx.error); };
    };
  }), changes);
}

test("C7h recovery seals stale and in-flight presentation saves and preserves exact playable revisions", async ({ page, context }) => {
  test.skip(!optedIn, "Uses the loopback development workspace.");
  const base = localTacticalWorkspace();
  const booking = base.bundle.events.find(event => event.title === "Rondos & Positional Play")!;
  const target = { kind: "session", id: booking.session!.id, revision: 1, activity: "activity-1", event: booking.id, booking: 1, diagram: null } as const;
  const fixture = nestedBranchFixture();
  const scene = validateAuthoredScene({ scene: { ...fixture.scene, id: "recovery-test-diagram",
    organizationId: base.bundle.organizationId }, flexPaths: fixture.paths, appearances: {} }, "1.0");
  const first = saveDiagram(base.bundle, target, scene, 0, true);
  const previous = nextLocalSnapshot(base, base, first.bundle);
  const second = saveDiagram(previous.bundle, first.target, first.scene, 0, true);
  const current = nextLocalSnapshot(previous, previous, second.bundle);
  const deck = (revision: number) => fromSession(current.bundle, { id: target.id, revision }, ["activity-1"], false, false);
  const available = { ...deck(2), id: "recovery-test-deck", title: "Recovered rondo" };
  const unavailable = { ...deck(3), id: available.id, revision: 2, title: "Missing latest rondo" };
  const separate = { ...deck(2), title: "Independent valid deck" };
  const journal = [available, unavailable, separate];
  await page.goto("/");
  await recoveryRecords(page, { coaching: { current, previous }, presentations: journal });

  const stale = await context.newPage(), recovery = await context.newPage();
  for (const tab of [page, stale]) {
    await tab.goto(`/presentations?session=${target.id}&revision=3`);
    await tab.getByRole("button", { name: "Create selected content", exact: true }).click();
    await expect(tab.getByRole("button", { name: "Save presentation", exact: true })).toBeEnabled();
  }
  await page.evaluate(() => {
    // Pause one save after it starts and before its transaction begins.
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name, version) {
      const request = open.call(this, name, version);
      IDBFactory.prototype.open = open;
      Object.defineProperty(request, "onsuccess", {
        set(handler: (this: IDBOpenDBRequest, event: Event) => void) {
          request.addEventListener("success", event => {
            (window as RecoveryWindow).releasePresentationSave = () => handler.call(request, event);
          }, { once: true });
        },
      });
      return request;
    };
  });
  await page.getByRole("button", { name: "Save presentation", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saving…" })).toBeDisabled();
  await expect.poll(() => page.evaluate(() => !!(window as RecoveryWindow).releasePresentationSave)).toBe(true);

  const damaged = { current: {}, previous };
  await recovery.goto("/");
  await recoveryRecords(recovery, { coaching: damaged });
  await recovery.goto(`/guides?session=${target.id}&revision=2`);
  await expect(recovery.getByText(/Local records could not be validated/)).toBeVisible();
  await recovery.getByText("Local coaching backups", { exact: true }).click();
  recovery.once("dialog", dialog => dialog.accept());
  await recovery.getByRole("button", { name: "Recover previous snapshot", exact: true }).click();
  await expect(recovery.getByText(/Recovered snapshot · read only/)).toBeVisible();
  const sealed = await recoveryRecords(recovery);
  expect(sealed.coaching).toEqual({ current: { ...previous, version: previous.version + 2 }, previous, recoveredReadOnly: true });
  expect(Object.entries(sealed).filter(([key]) => key.startsWith("quarantine:")).map(([, value]) => value)).toEqual([damaged]);

  await stale.getByRole("button", { name: "Save presentation", exact: true }).click();
  await page.evaluate(() => (window as RecoveryWindow).releasePresentationSave!());
  for (const tab of [page, stale]) {
    await expect(tab.getByRole("status").filter({ hasText: "Recovered history is read only" })).toBeVisible();
    await expect(tab.getByRole("button", { name: "Save presentation", exact: true })).toBeDisabled();
  }

  await recovery.goto("/presentations");
  await expect(recovery.getByText("Unavailable presentation revisions with missing or invalid pins: 1.")).toBeVisible();
  await expect(recovery.getByRole("button", { name: "New presentation", exact: true })).toBeDisabled();
  await expect(recovery.getByRole("button", { name: /Independent valid deck.*v1/ })).toBeEnabled();
  await expect(recovery.getByRole("button", { name: /Missing latest rondo/ })).toHaveCount(0);
  await recovery.getByRole("button", { name: /Recovered rondo.*v1/ }).click();
  await expect(recovery.getByText(/Recovered presentation v1 · read only.*session .*v2/)).toBeVisible();
  await expect(recovery.getByRole("button", { name: "Save presentation", exact: true })).toBeDisabled();
  await recovery.getByRole("button", { name: "Load revision history", exact: true }).click();
  await expect(recovery.getByRole("button", { name: "Open v1", exact: true })).toBeVisible();
  await expect(recovery.getByRole("button", { name: "Open v2", exact: true })).toHaveCount(0);
  await recovery.getByRole("button", { name: "▶ Present", exact: true }).click();
  const player = recovery.getByRole("dialog", { name: "Coaching presentation" });
  await player.getByRole("button", { name: /Next section/ }).click();
  await expect(player.locator(`[data-scene-id="${first.scene.id}"][data-revision="${first.scene.revision}"]`)).toBeVisible();
  expect(sealed.presentations).toEqual(journal);
  expect(await recoveryRecords(recovery)).toEqual(sealed);
});

test("C7h local guide writer surface is absent in a production build", async ({ request }) => {
  test.skip(optedIn, "Uses the production server.");
  const response = await request.post("/api/local-tactical/guide", { data: {} });
  expect(response.status()).toBe(404);
});

test("C7h authors a curved decision, reopens and revises it, and uses both exact saved revisions", async ({ page, context }, info) => {
  test.skip(!optedIn, "Uses the loopback development workspace.");
  const calls: string[] = [];
  context.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/")) calls.push(path);
  });
  const { bundle } = localTacticalWorkspace();
  const booking = bundle.events.find(event => event.title === "Rondos & Positional Play")!;
  const target = { kind: "session", id: booking.session!.id, revision: 1, activity: "activity-1", event: booking.id, booking: 1, diagram: null } as const;
  const href = (version: number) => diagramHref({ ...target, diagram: 0, revision: version, booking: version });
  await page.goto(diagramHref(target));
  const board = page.locator(".editor-surface .scene-diagram");
  await expect(board).toBeVisible();
  await page.getByRole("button", { name: "⇢ Run", exact: true }).click();
  const box = (await board.boundingBox())!;
  await page.mouse.move(box.x + box.width * .32, box.y + box.height * .65);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .65, box.y + box.height * .33, { steps: 6 });
  await page.mouse.up();
  const path = board.locator("[data-flex-options]");
  const geometry = page.getByRole("region", { name: "Path geometry" });
  await geometry.getByRole("button", { name: "Curve segment" }).click();
  await geometry.getByRole("button", { name: "Add branch" }).click();
  await expect(path).toHaveAttribute("data-flex-options", "2");
  const properties = page.getByRole("group", { name: "Path properties" });
  await properties.getByRole("button", { name: "Appearance" }).click();
  const scope = page.getByLabel("Style scope");
  const values = await scope.locator("option").evaluateAll(options => options.map(option => (option as HTMLOptionElement).value).filter(value => value.startsWith("option:")));
  await scope.selectOption(values[1]);
  await page.getByRole("button", { name: "Primary run", exact: true }).click();
  await properties.getByRole("button", { name: "Present", exact: true }).click();
  const present = page.getByRole("region", { name: "Decision presentation" });
  await present.getByLabel("Edit option").selectOption(values[1].slice(7));
  await present.getByRole("textbox", { name: "Decision label", exact: true }).fill("Attack the outside lane");
  await present.getByRole("textbox", { name: "Decision label", exact: true }).press("Enter");
  await present.getByLabel("Decision role").selectOption("preferred");
  await expect(board.locator("[data-path-option-label] title")).toHaveText("Attack the outside lane");
  await page.screenshot({ path: info.outputPath("01-authored-decision.png"), animations: "disabled" });
  await page.getByRole("button", { name: "Save local diagram" }).click();
  await expect(page).toHaveURL(href(2));
  await expect(page.getByRole("button", { name: "Save local diagram" })).toBeDisabled();

  await page.close();
  const reopened = await context.newPage();
  await reopened.goto(href(2));
  const reopenedBoard = reopened.locator(".editor-surface .scene-diagram");
  await expect(reopenedBoard.locator("[data-flex-options]")).toHaveAttribute("data-flex-options", "2");
  await expect(reopenedBoard.locator('[data-path-body="ribbon"]')).toHaveCount(1);
  await expect(reopened.getByRole("region", { name: "Path geometry" }).getByLabel("Segment").locator("option").filter({ hasText: "Curved" }).first()).toBeAttached();
  await reopened.screenshot({ path: info.outputPath("02-reopened-editable.png"), animations: "disabled" });
  await reopened.getByRole("group", { name: "Path properties" }).getByRole("button", { name: "Present", exact: true }).click();
  const reopenedPresent = reopened.getByRole("region", { name: "Decision presentation" });
  await reopenedPresent.getByLabel("Edit option").selectOption(values[1].slice(7));
  await reopenedPresent.getByRole("textbox", { name: "Decision label", exact: true }).fill("Receive beyond the press");
  await reopenedPresent.getByRole("textbox", { name: "Decision label", exact: true }).press("Enter");
  await reopened.getByRole("button", { name: "Save local diagram" }).click();
  await expect(reopened).toHaveURL(href(3));

  for (const version of [2, 3]) {
    await reopened.goto(href(version));
    if (version === 2) await expect(reopened.getByText("Historical snapshot · read only")).toBeVisible();
    await reopened.goto(`/sessions/view?session=${target.id}&revision=${version}&organization=${bundle.organizationId}&booking=${booking.id}&bookingRevision=${version}`);
    await expect(reopened.getByRole("heading", { name: "Rondos & Positional Play", exact: true })).toBeVisible();
    await reopened.getByRole("button", { name: /5v2 Rondo/ }).click();
    const decisionLabel = version === 2 ? "Attack the outside lane" : "Receive beyond the press";
    await expect(reopened.locator("[data-path-option-label] title")).toContainText([decisionLabel]);
    await reopened.screenshot({ path: info.outputPath(`0${version + 1}-saved-viewer-r${version}.png`), animations: "disabled" });
    await reopened.goto(`/guides?session=${target.id}&revision=${version}&event=${booking.id}&bookingRevision=${version}`);
    const response = reopened.waitForResponse(result => result.url().endsWith("/api/local-tactical/guide"));
    const download = reopened.waitForEvent("download");
    await reopened.getByRole("button", { name: "Generate illustrated PDF" }).click();
    expect((await response).status()).toBe(200);
    const file = await download;
    expect(file.suggestedFilename()).toContain(`-r${version}-`);
    await file.saveAs(info.outputPath(`verified-guide-r${version}.pdf`));
  }
  expect(calls).toEqual(["/api/local-tactical/guide", "/api/local-tactical/guide"]);
});
