import { pathToFileURL } from "node:url";
// Phase 10 tests (appended per sub-part).
// 10A: premium visual system + simplified shell (grouped nav, journey bar).
// 10B: animated process map (component + pure path/progress helpers).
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

test("10A: luxury CSS system (ambient glows, panel sheen, gradient text, pulse keyframes)", () => {
  const css = readFileSync("src/index.css", "utf8");
  assert.ok(css.includes("radial-gradient"), "body must layer ambient radial glows");
  assert.ok(css.includes(".panel-primary"), "hero panel variant missing");
  assert.ok(css.includes("@keyframes sheenSweep"), "sheen sweep animation missing");
  assert.ok(css.includes(".text-gradient"), "gradient text utility missing");
  assert.ok(css.includes("@keyframes nodePulse"), "process-map pulse keyframes missing");
  assert.ok(css.includes(".node-pulse-ring"), "pulse ring class missing");
  assert.ok(css.includes(".reduce-motion .node-pulse-ring"), "pulse must be disabled under reduced motion");
});

test("10A: sidebar is grouped into 4 tiers with accessible names intact", () => {
  const app = readFileSync("src/App.tsx", "utf8");
  for (const g of ["COMMAND", "CREATE", "INSIGHT", "SYSTEM"]) {
    assert.ok(app.includes(`"${g}"`), `nav group ${g} missing`);
  }
  assert.ok(app.includes("NAV_GROUPS"), "grouped nav structure missing");
  assert.ok(app.includes("aria-label={n.label}"), "nav buttons must keep accessible names (collapsed state)");
  assert.ok(app.includes('aria-current={active ? "page" : undefined}'), "active nav item must expose aria-current");
});

test("10A: journey bar guides Run -> Review -> Approve -> Publish (manual)", () => {
  const app = readFileSync("src/App.tsx", "utf8");
  assert.ok(app.includes("function JourneyBar"), "JourneyBar component missing");
  assert.ok(app.includes("<JourneyBar />"), "JourneyBar must render in the shell");
  for (const label of ["Run cycle", "Review drafts", "Check approvals", "Publish manually"]) {
    assert.ok(app.includes(`"${label}"`), `journey step "${label}" missing`);
  }
  assert.ok(app.includes('aria-current={i === current ? "step" : undefined}'), "current journey step must be announced");
});

test("10A: Overview hero uses the premium panel; Intro title is gradient", () => {
  assert.ok(readFileSync("src/pages/Pages.tsx", "utf8").includes("panel-primary"), "Overview status panel must be panel-primary");
  assert.ok(readFileSync("src/components/Intro.tsx", "utf8").includes("linearGradient"), "Intro title must use gradient text");
});

const procMap = await import(pathToFileURL(bundle("src/components/ProcessMap.tsx", "procmap")).href);

const stage = (status, name = "Stage") => ({ id: 1, name, status, detail: "" });

test("10B: stageFraction counts completed=1, running=0.5, others=0", () => {
  assert.equal(procMap.stageFraction([]), 0);
  assert.equal(procMap.stageFraction(Array.from({ length: 10 }, () => stage("PENDING"))), 0);
  assert.equal(procMap.stageFraction(Array.from({ length: 10 }, () => stage("COMPLETED"))), 1);
  const mixed = [
    ...Array.from({ length: 4 }, () => stage("COMPLETED")),
    stage("RUNNING"), stage("PARTIALLY COMPLETED"),
    ...Array.from({ length: 4 }, () => stage("PENDING")),
  ];
  assert.equal(procMap.stageFraction(mixed), 0.55);
});

test("10B: buildSmoothPath produces one cubic segment per hop, endpoints exact", () => {
  const d = procMap.buildSmoothPath(procMap.NODE_POINTS);
  assert.equal((d.match(/ C /g) ?? []).length, 9, "10 nodes => 9 cubic segments");
  assert.ok(d.startsWith(`M ${procMap.NODE_POINTS[0].x} ${procMap.NODE_POINTS[0].y}`), "path must start at node 1");
  const last = procMap.NODE_POINTS[procMap.NODE_POINTS.length - 1];
  assert.ok(d.endsWith(`${last.x} ${last.y}`), "path must end at node 10");
  assert.equal(procMap.buildSmoothPath([]), "");
  assert.equal(procMap.NODE_POINTS.length, 10);
});

test("10B: shortLabel maps pipeline indices to compact names", () => {
  assert.equal(procMap.shortLabel(stage("PENDING", "Trend Discovery"), 1), "Trend");
  assert.equal(procMap.shortLabel(stage("PENDING", "Final Intelligence Report"), 9), "Final Report");
  assert.equal(procMap.shortLabel(stage("PENDING", "Custom Thing"), 42), "Custom");
});

test("10B: map is wired into the pipeline overlay and Overview (compact)", () => {
  const app = readFileSync("src/App.tsx", "utf8");
  assert.ok(app.includes("<ProcessMap stages={activeStages}"), "overlay must render the process map");
  assert.ok(app.includes("panel-primary"), "overlay panel must use the premium variant");
  const pages = readFileSync("src/pages/Pages.tsx", "utf8");
  assert.ok(pages.includes("<ProcessMap stages={latest.stages} compact />"), "Overview must render the compact map from the latest run");
  const comp = readFileSync("src/components/ProcessMap.tsx", "utf8");
  assert.ok(comp.includes("pathLength={100}"), "progress fill must use normalized pathLength");
  assert.ok(comp.includes("node-pulse-ring"), "running node must pulse via the shared CSS ring");
  assert.ok(comp.includes("vectorEffect="), "stroke must stay crisp under non-uniform scaling");
});
