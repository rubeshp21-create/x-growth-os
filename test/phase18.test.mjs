import { pathToFileURL } from "node:url";
// Phase 18 tests: journey-road workflow with an illustrated station per stage title.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { esbuildBin } from "./esbuild.mjs";

const bundle = (entry, name) => {
  const out = join(mkdtempSync(join(tmpdir(), `xgos-${name}-`)), `${name}.mjs`);
  execFileSync(esbuildBin, [entry, "--bundle", "--format=esm", `--outfile=${out}`], { stdio: "pipe" });
  return out;
};

test("18A: every stage title has its own station icon", async () => {
  const m = await import(pathToFileURL(bundle("src/components/ProcessMap.tsx", "proc18")).href);
  assert.equal(m.STAGE_ICONS.length, 10, "one icon per stage");
  assert.ok(m.STAGE_ICONS.every((i) => i !== null && (typeof i === "function" || typeof i === "object")), "all entries are icon components");
  assert.equal(new Set(m.STAGE_ICONS).size, 10, "icons are distinct per stage");
  assert.equal(m.NODE_POINTS.length, 10, "road still visits 10 stations");
});

test("18A: map renders as a road with medallions and sentence-case labels", () => {
  const src = readFileSync("src/components/ProcessMap.tsx", "utf8");
  assert.ok(src.includes('strokeDasharray="1.6 2.4"'), "dashed road centerline");
  assert.ok(src.includes("bg-gradient-to-br from-cyan-400 to-violet-500"), "completed medallion gradient");
  assert.ok(src.includes("STAGE_ICONS[i]"), "stations render their stage icon");
  assert.ok(!src.includes("toUpperCase"), "labels are no longer shouted");
  const app = readFileSync("src/App.tsx", "utf8");
  assert.ok(app.includes("STAGE_ICONS"), "pipeline overlay reuses station icons");
  assert.ok(app.includes("<ActiveIcon"), "active-stage card shows its station medallion");
});
