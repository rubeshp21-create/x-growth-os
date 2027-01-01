import { pathToFileURL } from "node:url";
// Phase 17 tests: flowing process animation + automatic update prompt.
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

test("17A: process map streams light packets along the path while running", () => {
  const map = readFileSync("src/components/ProcessMap.tsx", "utf8");
  assert.ok(map.includes('status === "RUNNING"'), "running detection present");
  assert.ok(map.includes("animateMotion"), "packets travel the path via SMIL motion");
  assert.ok(map.includes("flow-dash"), "flowing dash stream present");
  assert.ok(map.includes("process-flow"), "flow group classed for reduced-motion hiding");
  const css = readFileSync("src/index.css", "utf8");
  assert.ok(css.includes("@keyframes flowDash"), "dash flow keyframes defined");
  assert.ok(css.includes(".reduce-motion .process-flow"), "flow hidden under reduced motion");
});

test("17B: version-check helpers extract and compare build ids", async () => {
  const m = await import(pathToFileURL(bundle("src/lib/versionCheck.ts", "vcheck")).href);
  assert.equal(m.extractBuildId('<script src="./assets/index-AbC123.js"></script>'), "AbC123");
  assert.equal(m.extractBuildId("<html>no bundle here</html>"), null);
  assert.equal(m.currentBuildId({ querySelector: () => ({ getAttribute: () => "./assets/index-Zz9-yQ.js" }) }), "Zz9-yQ");
  assert.equal(m.currentBuildId({ querySelector: () => null }), null);
  const fakeFetch = async () => ({ ok: true, text: async () => '<script src="./assets/index-NewHash1.js">' });
  assert.equal(await m.fetchLatestBuildId(fakeFetch), "NewHash1");
  const failFetch = async () => { throw new Error("offline"); };
  assert.equal(await m.fetchLatestBuildId(failFetch), null, "network failure degrades to no-update");
});

test("17B: shell mounts the update prompt on every screen", () => {
  const app = readFileSync("src/App.tsx", "utf8");
  assert.ok(app.includes("import UpdatePrompt"), "component imported");
  assert.ok((app.match(/<UpdatePrompt \/>/g) || []).length >= 3, "mounted on intro, login, and app shell");
  const comp = readFileSync("src/components/UpdatePrompt.tsx", "utf8");
  assert.ok(comp.includes("New version ready"), "prompt copy");
  assert.ok(comp.includes("45000"), "polls every 45s");
  assert.ok(comp.includes("visibilitychange"), "rechecks when tab is reshown");
});
