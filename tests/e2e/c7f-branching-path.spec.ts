import { expect, test, type Locator } from "@playwright/test";

const url = "/c7f-branching-path";
const optedIn = process.env.FOOTBALL_ENABLE_C7F_PILOT === "1";

async function shaft(locator: Locator, t: number) {
  return locator.evaluate((el: SVGGeometryElement, ratio) => {
    const p = el.getPointAtLength(el.getTotalLength() * ratio).matrixTransform(el.getScreenCTM()!);
    return { x: p.x, y: p.y };
  }, t);
}

test("the C7f route is disabled in the production build", async ({ request }) => {
  test.skip(optedIn, "Uses the local production server.");
  expect((await request.get(url)).status()).toBe(404);
  expect((await request.get(url + "?fixture=decisions")).status()).toBe(404);
});

test("branch a shaped route, select options on the pitch, move the option and undo explicit removal", async ({ page }, info) => {
  test.skip(!optedIn, "Uses the opted-in development server.");
  const errors: string[] = [], writes: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => { if (new URL(request.url()).pathname.startsWith("/api/")) writes.push(request.method()); });
  await page.goto(url);
  await expect(page.getByRole("heading", { name: "Branching paths" })).toBeVisible();
  const board = page.locator(".editor-surface .scene-diagram");
  const route = board.locator('[data-annotation-id="pass"]');
  const other = board.locator('[data-annotation-id="support"]');
  await expect(other).toHaveCount(1);
  const unrelated = await other.innerHTML();
  const panels = page.getByRole("group", { name: "Path properties" });
  const geometry = page.getByRole("region", { name: "Path geometry" });
  const scope = geometry.getByLabel("Selection scope");
  const add = geometry.getByRole("button", { name: "Add branch", exact: true });
  await panels.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("button", { name: "Primary run", exact: true }).click();
  await panels.getByRole("button", { name: "Geometry", exact: true }).click();
  await scope.selectOption("segment");
  await geometry.getByRole("button", { name: "Curve segment", exact: true }).click();
  await board.getByRole("button", { name: "Segment 1 end control", exact: true }).press("ArrowUp");
  const originalEnd = await board.locator('[data-flex-id="end"]').getAttribute("title");
  await add.press("Enter");
  await expect(route).toHaveAttribute("data-flex-options", "2");
  await expect(route.locator('[data-flex-segment][d*=" C"]')).toHaveCount(2);
  await expect(board.getByRole("button", { name: "Junction 1", exact: true })).toBeVisible();
  const destination = board.getByRole("button", { name: "Option 2 endpoint", exact: true });
  await expect(destination).toBeFocused();
  const originalRoute = await route.locator("[data-flex-segment]").nth(1).getAttribute("d");
  const scale = await board.getAttribute("data-scale");
  const box = (await destination.boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + Number(scale) * 3, y + Number(scale) * 2, { steps: 6 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  const before = await destination.getAttribute("title");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + Number(scale) * 3, y + Number(scale) * 2, { steps: 6 });
  await page.mouse.up();
  await expect(destination).not.toHaveAttribute("title", before!);
  await expect(board).toHaveAttribute("data-scale", scale!);
  await expect(route.locator("[data-flex-segment]").nth(1)).toHaveAttribute("d", originalRoute!);
  await expect(board.locator('[data-flex-id="end"]')).toHaveAttribute("title", /22\.00, 7\.00 m/);
  expect(originalEnd).toMatch(/22\.00, 7\.00 m/);
  await page.screenshot({ path: info.outputPath("practice-two-options.png"), animations: "disabled" });

  const optionShaft = route.locator("[data-flex-segment]").last();
  const direct = await shaft(optionShaft, .6);
  await page.mouse.click(direct.x, direct.y);
  await expect(geometry.getByRole("status")).toHaveText("Option 2");
  await expect(route.locator("[data-flex-focus]")).toHaveCount(1);
  await panels.getByRole("button", { name: "Appearance", exact: true }).click();
  await expect(page.getByText("Option styling is read-only in this pilot.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Primary run", exact: true })).toHaveCount(0);
  await panels.getByRole("button", { name: "Geometry", exact: true }).click();
  await geometry.getByRole("button", { name: "Add point", exact: true }).click();
  await geometry.getByRole("button", { name: "Smooth", exact: true }).click();
  await add.click();
  await expect(route).toHaveAttribute("data-flex-options", "3");
  await expect(board.getByRole("button", { name: "Junction 2", exact: true })).toBeVisible();
  const third = board.getByRole("button", { name: "Option 3 endpoint", exact: true });
  const stableId = await third.getAttribute("data-flex-id");
  await third.press("ArrowDown");
  await page.screenshot({ path: info.outputPath("practice-nested-three-options.png"), animations: "disabled" });
  await geometry.getByRole("button", { name: "Remove option", exact: true }).click();
  await expect(route).toHaveAttribute("data-flex-options", "2");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(third).toHaveAttribute("data-flex-id", stableId!);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(route).toHaveAttribute("data-flex-options", "2");
  await geometry.getByRole("combobox", { name: "Segment", exact: true }).selectOption({ index: 0 });
  await expect(geometry.getByRole("status")).toHaveText("Shared segment");
  await expect(route.locator("[data-flex-focus]")).toHaveCount(1);
  expect(await other.innerHTML()).toBe(unrelated);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("the full-pitch nested fixture renders independent option styles and safe shared joins", async ({ page }, info) => {
  test.skip(!optedIn, "Uses the opted-in development server.");
  await page.goto(url + "?fixture=decisions");
  await expect(page.getByText("Football pitch · 105 × 68 m")).toBeVisible();
  const route = page.locator('.editor-surface [data-annotation-id="decision-route"]');
  await expect(route).toHaveAttribute("data-flex-options", "3");
  await expect(route.locator("[data-branch-junction]")).toHaveCount(2);
  await expect(route.locator('[data-path-segments="stem"]')).toHaveCount(1);
  await expect(route.locator('[data-path-option="end"]')).toHaveAttribute("data-path-body", "ribbon");
  await expect(route.locator('[data-path-option="wide"] [data-channel="1"]')).toHaveCount(1);
  await expect(route.locator('[data-path-option="recycle"]')).toHaveAttribute("data-path-body", "stroke");
  await page.screenshot({ path: info.outputPath("full-pitch-three-options.png"), animations: "disabled" });
  await page.getByLabel("Selection scope").selectOption("option:wide");
  await expect(route.locator("[data-flex-focus]")).toHaveAttribute("data-flex-focus", "release");
  await page.screenshot({ path: info.outputPath("full-pitch-exclusive-option.png"), animations: "disabled" });
});
