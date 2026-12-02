import { expect, test } from "@playwright/test";
import { localTacticalWorkspace } from "../../lib/coaching/local-tactical-workspace";
import { diagramHref } from "../../lib/tactical/persistence";

const optedIn = process.env.FOOTBALL_ENABLE_C7H_LOCAL === "1";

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
