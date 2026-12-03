import { expect, test, type Locator } from "@playwright/test";

const url = "/c7e-flexible-path";
const optedIn = process.env.FOOTBALL_ENABLE_C7E_PILOT === "1";
async function centre(handle: Locator) {
  const box = (await handle.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
async function along(hit: Locator, fraction: number) {
  return hit.evaluate((element: SVGGeometryElement, fraction) => {
    const local = element.getPointAtLength(fraction * element.getTotalLength());
    const p = local.matrixTransform(element.getScreenCTM()!);
    return { x: p.x, y: p.y };
  }, fraction);
}

test("the local flexible path pilot is excluded from production", async ({ request }) => {
  test.skip(optedIn, "The opted-in development server hosts the pilot.");
  expect((await request.get(url)).status()).toBe(404);
});

test("a styled straight arrow becomes a flexible path with stable gestures and shared history", async ({ page }, info) => {
  test.skip(!optedIn, "Use the opted-in development server.");
  const writes: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", req => { if (new URL(req.url()).pathname.startsWith("/api/")) writes.push(req.method()); });
  await page.goto(url);
  await expect(page.getByText("Independent practice · 28 × 18 m")).toBeVisible();
  const board = page.locator(".editor-surface .scene-diagram");
  const arrow = board.locator('[data-annotation-id="pass"]');
  const other = board.locator('[data-annotation-id="support"]');
  const geometry = page.getByRole("region", { name: "Path geometry" });
  const panels = page.getByRole("group", { name: "Path properties" });
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  const redo = page.getByRole("button", { name: "Redo", exact: true });
  await expect(page.getByLabel("Start X (m)", { exact: true })).toBeVisible();
  await panels.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("button", { name: "Primary run", exact: true }).click();
  await expect(arrow.locator('[data-path-body="ribbon"]')).toHaveCount(1);
  const entryPoints = await arrow.locator("polyline").first().getAttribute("points");
  const originalOther = await other.innerHTML();
  await panels.getByRole("button", { name: "Geometry", exact: true }).click();
  await geometry.getByRole("button", { name: "Add point", exact: true }).press("Enter");
  await expect(arrow).toHaveAttribute("data-flex-path", "3");
  await expect(arrow.locator("[data-flex-segment]")).toHaveCount(2);
  const point = board.getByRole("button", { name: "Flex point 1", exact: true });
  await expect(point).toHaveAttribute("title", /14\.00, 9\.00 m/);
  const ends = entryPoints!.split(" ");
  expect(await arrow.locator("[data-flex-segment]").first().getAttribute("d")).toContain("M" + ends[0]);
  expect(await arrow.locator("[data-flex-segment]").last().getAttribute("d")).toContain("L" + ends[1]);

  const before = await point.getAttribute("title");
  const scale = Number(await board.getAttribute("data-scale"));
  const first = await centre(point);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(first.x, first.y - scale * 3, { steps: 6 });
  await expect(point).toHaveAttribute("title", /14\.00, 6\.00 m/);
  await expect(board).toHaveAttribute("data-scale", String(scale));
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(point).toHaveAttribute("title", before!);
  const origin = await centre(point);
  await page.mouse.move(origin.x, origin.y);
  await page.mouse.down();
  await page.mouse.move(origin.x, origin.y - scale * 3, { steps: 6 });
  await page.mouse.up();
  await expect(point).toHaveAttribute("title", /14\.00, 6\.00 m/);
  await point.press("ArrowRight");
  await expect(point).toHaveAttribute("title", /15\.00, 6\.00 m/);
  await page.screenshot({ path: info.outputPath("practice-angular.png"), animations: "disabled" });

  await geometry.getByRole("button", { name: "Smooth", exact: true }).click();
  await expect(arrow.locator('[data-flex-segment][d*=" C"]')).toHaveCount(2);
  const control = board.getByRole("button", { name: "Segment 1 end control", exact: true });
  const curveBefore = await arrow.locator("[data-flex-segment]").first().getAttribute("d");
  await control.press("ArrowUp");
  await expect(arrow.locator("[data-flex-segment]").first()).not.toHaveAttribute("d", curveBefore!);
  await page.screenshot({ path: info.outputPath("practice-smooth-controls.png"), animations: "disabled" });
  await undo.click();
  await expect(arrow.locator("[data-flex-segment]").first()).toHaveAttribute("d", curveBefore!);
  await redo.click();
  await expect(arrow.locator("[data-flex-segment]").first()).not.toHaveAttribute("d", curveBefore!);

  await panels.getByRole("button", { name: "Appearance", exact: true }).click();
  await expect(page.getByRole("button", { name: "Primary run", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Secondary run", exact: true }).click();
  await expect(arrow.locator('[data-path-body="channel"]')).toHaveCount(1);
  await page.screenshot({ path: info.outputPath("practice-appearance.png"), animations: "disabled" });
  await undo.click();
  await expect(arrow.locator('[data-path-body="ribbon"]')).toHaveCount(1);
  await redo.click();
  await panels.getByRole("button", { name: "Geometry", exact: true }).click();
  await geometry.getByRole("button", { name: "Corner", exact: true }).click();
  await geometry.getByRole("button", { name: "Straighten segment", exact: true }).click();
  await expect(arrow.locator('[data-flex-segment][d*=" C"]')).toHaveCount(1);
  const pathHit = arrow.locator("[data-flex-segment]").last();
  const hit = await along(pathHit, .65);
  await page.mouse.dblclick(hit.x, hit.y);
  await expect(arrow).toHaveAttribute("data-flex-path", "4");
  await expect(arrow.locator('[data-flex-segment][d*=" C"]')).toHaveCount(2);
  await geometry.getByRole("button", { name: "Remove point", exact: true }).click();
  await expect(arrow).toHaveAttribute("data-flex-path", "3");
  const start = board.getByRole("button", { name: "Start path endpoint", exact: true });
  const startBefore = await start.getAttribute("title");
  const drag = await along(arrow.locator("[data-flex-segment]").first(), .3);
  await page.mouse.move(drag.x, drag.y);
  await page.mouse.down();
  await page.mouse.move(drag.x + scale, drag.y, { steps: 6 });
  await page.mouse.up();
  await expect(start).not.toHaveAttribute("title", startBefore!);
  await expect(arrow.locator('[data-path-body="channel"]')).toHaveCount(1);
  expect(await other.innerHTML()).toBe(originalOther);
  await undo.click();
  await expect(start).toHaveAttribute("title", startBefore!);
  await expect(page.getByRole("button", { name: "Save diagram", exact: true })).toHaveCount(0);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("the full-pitch example reports active dimensions and supports curves", async ({ page }, info) => {
  test.skip(!optedIn, "Use the opted-in development server.");
  await page.goto(url);
  await page.getByText("Examples", { exact: true }).click();
  await page.getByRole("button", { name: "Apply setup", exact: true }).click();
  await expect(page.getByText("Football pitch · 105 × 68 m")).toBeVisible();
  await page.getByText("Objects & keyboard selection", { exact: false }).click();
  await page.getByRole("button", { name: "pass route", exact: true }).click();
  await page.getByRole("button", { name: "Curve segment", exact: true }).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  const board = page.locator(".editor-surface .scene-diagram");
  await expect(board.locator('[data-annotation-id="build"] [data-flex-segment][d*=" C"]')).toHaveCount(1);
  const control = board.getByRole("button", { name: "Segment 1 end control", exact: true });
  await control.press("ArrowUp");
  await control.press("ArrowUp");
  await page.screenshot({ path: info.outputPath("full-pitch-curve.png"), animations: "disabled" });
});
