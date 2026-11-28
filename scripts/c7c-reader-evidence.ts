import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { editorExamples } from "../lib/tactical/editor-examples";
import { animationExamples } from "../lib/tactical/animation-examples";
import { drawScene, serializeDrawing } from "../lib/tactical/drawing";
import { coachingPrintDrawing } from "../lib/tactical/coaching-view";
import { createGuidePdf } from "../lib/server/guide-pdf";
import { pathReaderFixture } from "../tests/fixtures/path-reader";

async function main() {
  const [baseline, output] = process.argv.slice(2);
  assert.ok(baseline && output, "Supply a C7b renderer checkout and local evidence directory.");
  await mkdir(output, { recursive: true });
  const drawing = await import(pathToFileURL(resolve(baseline, "lib/tactical/drawing.ts")).href) as typeof import("../lib/tactical/drawing");
  const print = await import(pathToFileURL(resolve(baseline, "lib/tactical/coaching-view.ts")).href) as typeof import("../lib/tactical/coaching-view");
  const report = [];
  for (const example of [...editorExamples, ...animationExamples]) {
    const scene = example.scene;
    const duration = scene.stages.reduce((total, stage) => total + stage.durationSeconds, 0);
    for (const seconds of new Set([0, duration / 2])) {
      for (const mode of ["standard", "compact"] as const) {
        const options = { width: mode === "compact" ? 240 : 1024, height: mode === "compact" ? 148 : 640,
          seconds, paint: "coaching-light" as const, screen: { mode, id: "historical" } };
        const legacy = drawing.serializeDrawing(drawing.drawScene(scene, options));
        assert.equal(serializeDrawing(drawScene(scene, options)), legacy, example.id + " " + mode);
        report.push({ scene: example.id, seconds, mode, hash: createHash("sha256").update(legacy).digest("hex") });
      }
      const legacyPrint = drawing.serializeDrawing(print.coachingPrintDrawing(scene, seconds, 640, 440).drawing);
      assert.equal(serializeDrawing(coachingPrintDrawing(scene, seconds, 640, 440).drawing), legacyPrint, example.id + " print");
      report.push({ scene: example.id, seconds, mode: "print", hash: createHash("sha256").update(legacyPrint).digest("hex") });
    }
  }
  const f = pathReaderFixture(), generated = await createGuidePdf(f.bundle, f.guide);
  const file = join(output, "mixed-scene-guide.pdf");
  await writeFile(file, generated.bytes);
  execFileSync("pdftoppm", ["-png", "-r", "100", file, join(output, "mixed-scene-guide")]);
  await writeFile(join(output, "legacy-svg-comparisons.json"), JSON.stringify({ matches: report.length, report }, null, 2));
  await writeFile(join(output, "guide-verification.json"), JSON.stringify({ manifest: generated.manifest,
    pageCount: generated.pageCount, bytes: generated.bytes.length }, null, 2));
  console.log(JSON.stringify({ legacyMatches: report.length, guidePages: generated.pageCount, archive: file }));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
