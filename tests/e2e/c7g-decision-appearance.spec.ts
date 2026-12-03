import { expect, test } from "@playwright/test";

const url = "/c7g-decision-appearance";
const optedIn = process.env.FOOTBALL_ENABLE_C7G_PILOT === "1";

test("the C7g development pilot is excluded from the production build", async ({ request }) => {
  test.skip(optedIn, "Uses the local production server.");
  expect((await request.get(url)).status()).toBe(404);
  expect((await request.get(url + "?fixture=decisions")).status()).toBe(404);
});

test("style independent options and segments, then copy, inherit, reset and undo without moving the route", async ({ page }, info) => {
  test.skip(!optedIn, "Uses the opted-in development server.");
  const errors: string[] = [], writes: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => { if (new URL(request.url()).pathname.startsWith("/api/")) writes.push(request.method()); });
  await page.goto(url + "?fixture=decisions");
  const board = page.locator(".editor-surface .scene-diagram");
  const path = board.locator('[data-annotation-id="decision-route"]');
  const geometry = () => path.locator("[data-flex-segment]").evaluateAll(edges => edges.map(edge => edge.getAttribute("d")));
  await expect(path.locator("[data-flex-segment]")).toHaveCount(5);
  const baseline = await geometry();
  const props = page.getByRole("group", { name: "Path properties" });
  await props.getByRole("button", { name: "Appearance", exact: true }).click();
  const scopes = page.getByRole("region", { name: "Appearance scope" });
  const picker = scopes.getByLabel("Style scope");
  const preset = (name: string) => page.getByRole("button", { name, exact: true });
  const styled = (name: string) => path.locator('[data-path-option="' + name + '"]');
  const stem = path.locator('[data-path-segments="stem"]');

  await picker.selectOption("shared");
  await expect(scopes.getByRole("status")).toHaveText("Shared stem · Inherited style");
  await preset("Direct pass").click();
  const stemMarkup = await stem.innerHTML();
  await expect(scopes.getByRole("status")).toHaveText("Shared stem · Local overrides");
  await page.screenshot({ path: info.outputPath("full-pitch-shared-stem.png"), animations: "disabled" });

  const target = path.locator('[data-flex-segment="release"]');
  const shaftPoint = () => target.evaluate((el: SVGGeometryElement) => {
    const point = el.getPointAtLength(el.getTotalLength() * .55).matrixTransform(el.getScreenCTM()!);
    return { x: point.x, y: point.y };
  });
  const shaft = await shaftPoint();
  await page.mouse.click(shaft.x, shaft.y);
  await expect(picker).toHaveValue("option:wide");
  await preset("Secondary run").click();
  await expect(styled("wide").locator("[data-channel]")).toHaveCount(1);
  await expect(styled("end")).toHaveAttribute("data-path-body", "ribbon");
  await expect(styled("recycle")).toHaveAttribute("data-path-body", "stroke");
  expect(await stem.innerHTML()).toBe(stemMarkup);
  await page.screenshot({ path: info.outputPath("full-pitch-nested-option-style.png"), animations: "disabled" });

  await target.scrollIntoViewIfNeeded();
  const segmentPoint = await shaftPoint();
  await page.keyboard.down("Control");
  await page.mouse.click(segmentPoint.x, segmentPoint.y);
  await page.keyboard.up("Control");
  await expect(picker).toHaveValue("segment");
  const segment = scopes.getByLabel("Style segment");
  await expect(segment).toHaveValue("release");
  await expect(scopes.getByRole("status")).toHaveText("Individual segment · Inherited style");
  await preset("Primary run").click();
  await expect(styled("wide")).toHaveAttribute("data-path-body", "ribbon");
  await preset("Copy appearance").click();
  await picker.selectOption("option:recycle");
  await preset("Paste appearance").click();
  await expect(styled("recycle")).toHaveAttribute("data-path-body", "ribbon");
  expect(await geometry()).toEqual(baseline);

  await picker.selectOption("segment");
  await segment.selectOption("release");
  await preset("Reset to inherited").click();
  await expect(styled("wide")).toHaveAttribute("data-path-body", "channel");
  await expect(scopes.getByRole("status")).toHaveText("Individual segment · Inherited style");
  await page.screenshot({ path: info.outputPath("full-pitch-reset-to-inherited.png"), animations: "disabled" });
  await preset("Undo").click();
  await expect(styled("wide")).toHaveAttribute("data-path-body", "ribbon");
  await preset("Redo").click();
  await expect(styled("wide")).toHaveAttribute("data-path-body", "channel");

  await picker.selectOption("path");
  await page.getByText("Reset all path styles", { exact: true }).click();
  await preset("Reset entire path").click();
  await expect(styled("end")).toHaveAttribute("data-path-body", "stroke");
  await expect(styled("wide")).toHaveAttribute("data-path-body", "stroke");
  expect(await geometry()).toEqual(baseline);
  await preset("Undo").click();
  await expect(styled("end")).toHaveAttribute("data-path-body", "ribbon");
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("author neutral-practice labels and roles, and progressively reveal options with stable joins and camera", async ({ page }, info) => {
  test.skip(!optedIn, "Uses the opted-in development server.");
  await page.goto(url);
  await expect(page.getByRole("heading", { name: "Decision paths" })).toBeVisible();
  const board = page.locator(".editor-surface .scene-diagram");
  const path = board.locator('[data-annotation-id="decision-route"]');
  await expect(path).toHaveAttribute("data-flex-options", "3");
  const panel = page.getByRole("group", { name: "Path properties" });
  await expect(page.getByLabel("Path complexity")).toContainText("6 of 16");
  await panel.getByRole("button", { name: "Present", exact: true }).click();
  const present = page.getByRole("region", { name: "Decision presentation" });
  const reveal = present.getByLabel("Show on diagram");
  const details = present.getByLabel("Edit option");
  const label = present.getByRole("textbox", { name: "Decision label", exact: true });
  await details.selectOption("wide");
  await label.fill("Play into the wide channel");
  await label.press("Enter");
  await present.getByLabel("Decision role").selectOption("preferred");
  await expect(present.getByRole("option", { name: "Play into the wide channel · Preferred", exact: true })).toHaveCount(1);
  await expect(present.getByRole("option", { name: "Inside pass · Alternative", exact: true })).toHaveCount(1);

  const boardLabel = board.locator('[data-path-option-label="wide"]');
  await expect(boardLabel.locator("title")).toHaveText("Play into the wide channel");
  const scale = await board.getAttribute("data-scale");
  const junction = path.locator('[data-branch-junction="pivot"]');
  const markup = await junction.evaluate(el => el.outerHTML);
  const markupStem = await path.locator('[data-path-segments="stem"]').innerHTML();
  await expect(board.locator("[data-flex-id]")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("practice-all-decisions.png"), animations: "disabled" });

  await present.getByRole("button", { name: "Next option", exact: true }).press("Enter");
  await expect(reveal).toHaveValue("end");
  await present.getByRole("button", { name: "Next option", exact: true }).press("Enter");
  await expect(reveal).toHaveValue("wide");
  await expect(path.locator('[data-path-option="end"]')).toHaveCount(0);
  await expect(path.locator('[data-path-option="recycle"]')).toHaveCount(0);
  await expect(path.locator("[data-branch-junction]")).toHaveCount(2);
  await expect(board.locator("[data-path-option-label]")).toHaveCount(1);
  expect(await junction.evaluate(el => el.outerHTML)).toBe(markup);
  expect(await path.locator('[data-path-segments="stem"]').innerHTML()).toBe(markupStem);
  await expect(board).toHaveAttribute("data-scale", scale!);
  await page.screenshot({ path: info.outputPath("practice-reveal-wide.png"), animations: "disabled" });

  await present.getByRole("checkbox", { name: "Show decision labels" }).uncheck();
  await expect(board.locator("[data-path-option-label]")).toHaveCount(0);
  expect(await junction.evaluate(el => el.outerHTML)).toBe(markup);
  await present.getByRole("button", { name: "Show all", exact: true }).click();
  await expect(reveal).toHaveValue("");
  await panel.getByRole("button", { name: "Geometry", exact: true }).click();
  await expect(path.locator("[data-flex-segment]")).toHaveCount(5);
  await expect(page.getByRole("button", { name: "Junction 2", exact: true })).toBeVisible();
  await page.getByRole("region", { name: "Path geometry" }).getByRole("button", { name: "Remove option", exact: true }).click();
  await expect(path).toHaveAttribute("data-flex-options", "2");
  await panel.getByRole("button", { name: "Present", exact: true }).click();
  await expect(present.getByLabel("Show on diagram")).toHaveValue("");
  await present.getByRole("button", { name: "Next option", exact: true }).press("Enter");
  await expect(present.getByLabel("Show on diagram")).toHaveValue("end");
  await expect(path.locator("[data-path-option]")).toHaveCount(1);
});
