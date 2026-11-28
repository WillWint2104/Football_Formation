import { expect, test, type Locator, type Page } from "@playwright/test";
import { buildSync } from "esbuild";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { diagramFirstFixture } from "../fixtures/diagram-first";
import { openDesignerDisclosure } from "../fixtures/designer-controls";
import type {} from "../fixtures/companion-browser";

const companion = buildSync({ entryPoints:["tests/fixtures/companion-browser.ts"], write:false, bundle:true,
  format:"iife", platform:"browser", target:"es2022" }).outputFiles[0].text;
const fixture = diagramFirstFixture();
const names = ["Square Rondo", "Small-sided transition game", "Vertical attacking half", "Attacking corner", "Four-station Rondo"];
const slugs = ["square-rondo", "small-sided-game", "vertical-attacking-half", "attacking-corner", "four-stations"];
const directory = process.env.DIAGRAM_FIRST_EVIDENCE;
const viewerUrl = "/sessions/view?" + new URLSearchParams({ session:fixture.session.id, revision:String(fixture.session.revision),
  organization:fixture.bundle.organizationId, booking:"sample-4", bookingRevision:"1" });
const capture = async (page:Page, name:string, project:string) => {
  if (!directory || project !== "laptop") return;
  await page.evaluate(async () => { scrollTo({ top:0, behavior:"instant" }); await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))); });
  await page.screenshot({ path:join(directory,name + ".png") });
};
async function settings(scope:Locator) {
  await scope.getByRole("button", { name:"View settings", exact:true }).click();
  const panel = scope.getByRole("dialog", { name:"View settings", exact:true });
  await expect(panel).toBeVisible();
  return panel;
}
async function ground(scope:Locator) {
  const panel = await settings(scope);
  await panel.getByRole("button", { name:"Grid plan", exact:true }).click();
  await panel.getByRole("combobox", { name:"Station count" }).selectOption("4");
  await panel.getByRole("combobox", { name:"Station arrangement" }).selectOption("grid");
  await panel.getByRole("button", { name:"Close view settings" }).click();
  const grid = scope.locator(".p6c-grid-board[data-ready=true]");
  await expect(grid.locator("rect[data-area-source]")).toHaveCount(4);
  await expect(grid.locator("[data-station-kind=source]")).toHaveCount(1);
  await expect(grid.locator("[data-station-kind=repeat]")).toHaveCount(3);
  await expect(grid).toHaveAttribute("data-plan-metrics", /"revision":3,"seconds":1.5/);
}
async function measure(scope:Locator) {
  await expect(scope.locator(".diagram-first-toolbar")).toBeVisible();
  await expect(scope.locator(".scene-diagram")).toHaveAttribute("data-revision","3");
  return scope.evaluate(async element => {
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const box = (node:Element) => { const r=node.getBoundingClientRect(); return [r.x,r.y,r.right,r.bottom]; };
    const size = (b:number[]) => [Number((b[2]-b[0]).toFixed(1)),Number((b[3]-b[1]).toFixed(1))];
    const all = (nodes:Element[]) => {
      const points = nodes.map(box);
      return points.length ? size([Math.min(...points.map(a=>a[0])),Math.min(...points.map(a=>a[1])),
        Math.max(...points.map(a=>a[2])),Math.max(...points.map(a=>a[3]))]) : null;
    };
    const board=element.querySelector<HTMLElement>(".scene-diagram")!;
    const grid=element.querySelector<HTMLElement>(".p6c-grid-board[data-ready=true]");
    const toolbar=element.querySelector(".diagram-first-toolbar")!;
    if(grid) {
      const plan=JSON.parse(grid.dataset.planMetrics!);
      return { canvas:size(box(grid)), boundary:all([...grid.querySelectorAll("rect[data-area-source]")]),
        tacticalContent:all([...grid.querySelectorAll("[data-station-drawing]")]), marker:plan.marker,
        toolbar:size(box(toolbar)), clipping:plan.clipping, scale:plan.scale, seconds:plan.seconds, revision:plan.revision };
    }
    const scale=Number(board.dataset.scale);
    const boundary=board.querySelector('[data-field-marking="training-boundary"],[data-field-marking="exercise-boundary"]');
    const s=board.dataset.rotation === "90" || board.dataset.rotation === "270";
    const w=Number(board.dataset.frameLength)*scale,h=Number(board.dataset.frameWidth)*scale;
    return {canvas:size(box(board)),boundary:boundary ? size(box(boundary)):[s ? h:w,s ? w:h].map(n=>Number(n.toFixed(1))),
      tacticalContent:all([...board.querySelectorAll("[data-entity-id],[data-annotation-id],[data-path-id]")]),
      marker:Number(board.dataset.playerDiameter),toolbar:size(box(toolbar)),clipping:Number(board.dataset.clipped)+Number(board.dataset.croppedDetails),
      rotation:Number(board.dataset.rotation),frameLength:Number(board.dataset.frameLength),frameWidth:Number(board.dataset.frameWidth),
      seconds:Number(board.dataset.time),revision:Number(board.dataset.revision),scale};
  });
}

test.beforeEach(async ({ context, page }) => {
  await context.route("**/*", route=>["127.0.0.1","localhost"].includes(new URL(route.request().url()).hostname)?route.continue():route.abort());
  await page.route("**/api/**", route=>route.abort());
  await page.route("**/api/organizations", route=>route.fulfill({ json:{ organizations:[
    { id:fixture.bundle.organizationId,name:"Visual review club",version:1 },
  ] } }));
  await page.route("**/api/organizations/*/snapshot", route=>route.request().method()==="GET"
    ? route.fulfill({json:{version:1,bundle:fixture.bundle}}) : route.abort());
});

test("real Designer and Viewer present the five measured diagrams with one toolbar", async ({ page, context }, info) => {
  test.setTimeout(65_000);
  const writes: string[]=[];
  page.on("request",request=>{ if(request.url().includes("/api/") && request.method()!=="GET") writes.push(request.method()); });
  await context.addInitScript({ content:companion });
  await page.goto("/session-designer");
  const imported=await page.evaluate(async pkg=>{
    const result=await window.companionTest.browserCompanionRepository().create(pkg);
    if(!result.ok) throw Error(result.error.message);
    return result.value.documentId;
  },fixture.pkg);
  await openDesignerDisclosure(page,"Session files");
  await page.getByRole("button",{name:"Browse local plans",exact:true}).click();
  await page.getByRole("button",{name:"Review plan " + imported,exact:true}).click();
  page.once("dialog", dialog=>dialog.accept());
  await page.getByRole("button",{name:"Open reviewed plan as independent copy",exact:true}).click();
  const scope=page.getByRole("region",{name:"Activity tactical diagrams"});
  const nav=page.getByRole("navigation",{name:"Session activities"});
  const saved=new URL(page.url()).searchParams.get("localPlan")!;
  const read=()=>page.evaluate(id=>window.companionTest.browserCompanionRepository().read(id),saved);
  const before=await read();
  const caseStats=[];
  for(const [i,name] of names.entries()){
    await nav.getByRole("button",{name:new RegExp(name)}).click();
    const guidance=page.getByRole("region",{name:"Activity coaching information"});
    if(!await guidance.isVisible()) await page.getByRole("button",{name:"Coaching information",exact:true}).click();
    if(i===4) await ground(scope);
    const d=await measure(scope);
    await capture(page,"designer-"+slugs[i],info.project.name);
    expect(d.clipping).toBe(0);
    expect(d.toolbar[1]).toBeLessThanOrEqual(44);
    expect(d.marker).toBeGreaterThanOrEqual(22);
    if(i===0){
      expect(d.boundary![0]).toBeGreaterThanOrEqual(323);
      expect(d.boundary![1]).toBeGreaterThanOrEqual(323);
      expect(Math.abs(d.boundary![0]-d.boundary![1])).toBeLessThan(1);
      const at=await scope.locator(".scene-diagram").boundingBox();
      const panel=await settings(scope);
      await expect(panel.getByRole("combobox",{name:"Page layout"})).toBeFocused();
      expect(await scope.locator(".scene-diagram").boundingBox()).toEqual(at);
      await capture(page,"designer-settings-open",info.project.name);
      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
      await expect(scope.getByRole("button",{name:"View settings",exact:true})).toBeFocused();
      expect(await scope.locator(".scene-diagram").boundingBox()).toEqual(at);
      await page.getByRole("button",{name:"Hide activities",exact:true}).click();
      await expect(nav).toBeHidden();
      await expect(guidance).toBeVisible();
      await page.getByRole("button",{name:"Show activities",exact:true}).click();
      await page.getByRole("button",{name:"Hide coaching information",exact:true}).click();
      await expect(guidance).toBeHidden();
      await expect(nav).toBeVisible();
      await page.getByRole("button",{name:"Coaching information",exact:true}).click();
    }
    if(i===2){ expect(d.rotation).toBe(270); expect(d.frameLength).toBeLessThan(57); }
    if(i===3) expect(d.frameLength).toBeLessThan(33);
    if(i===4) expect(d.boundary![1]).toBeGreaterThanOrEqual(337);
    caseStats.push({name,designer:d});
  }
  expect(await read()).toEqual(before);
  await page.goto(viewerUrl);
  const work=page.getByRole("region",{name:"Tactical workspace"});
  const sequence=page.getByRole("navigation",{name:"Activity sequence"});
  for(const [i,name] of names.entries()){
    await sequence.getByRole("button",{name:new RegExp(name)}).click();
    if(i===4) await ground(work);
    const v=await measure(work);
    await capture(page,"viewer-"+slugs[i],info.project.name);
    expect(v.clipping).toBe(0);
    expect(v.toolbar[1]).toBeLessThanOrEqual(44);
    expect(v.marker).toBeGreaterThanOrEqual(22);
    if(i===2){ expect(v.rotation).toBe(270); expect(v.frameLength).toBeLessThan(57); }
    if(i===3) expect(v.frameLength).toBeLessThan(33);
    if(i===4) expect(v.boundary![1]).toBeGreaterThanOrEqual(337);
    Object.assign(caseStats[i],{viewer:v});
  }
  if(directory) await writeFile(join(directory,info.project.name+"-measurements.json"),JSON.stringify(caseStats,null,2));
  await sequence.getByRole("button",{name:/Attacking corner/}).click();
  const controls=await settings(work);
  await controls.getByRole("button",{name:"Fit all",exact:true}).click();
  await expect(work.locator(".scene-diagram")).toHaveAttribute("data-frame-fit","all");
  await expect(work.locator(".scene-diagram")).toHaveAttribute("data-time","1.5");
  await controls.getByRole("button",{name:"Close view settings",exact:true}).click();
  const coaching=page.getByRole("complementary",{name:"Coaching information"});
  await page.getByRole("button",{name:"Hide activities",exact:true}).click();
  await expect(sequence).toBeHidden();
  await expect(coaching).toBeVisible();
  await page.getByRole("button",{name:"Show activities",exact:true}).click();
  await page.getByRole("button",{name:"Hide coaching",exact:true}).click();
  await expect(coaching).toBeHidden();
  await expect(sequence).toBeVisible();
  expect(writes).toEqual([]);
});
