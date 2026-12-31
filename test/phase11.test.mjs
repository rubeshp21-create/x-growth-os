// Phase 11 tests (appended per sub-part).
// 11A: scheduled research runs (engine CLI scheduler + endpoint + GH cron).
// 11B: richer analytics exports (pure builders in src/lib/exports.ts).
// 11C: Ctrl+K command palette (pure filter + wiring).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const bundle = (entry, name) => {
  const out = join(mkdtempSync(join(tmpdir(), `xgos-${name}-`)), `${name}.mjs`);
  execFileSync("npx", ["esbuild", entry, "--bundle", "--format=esm", `--outfile=${out}`], { stdio: "pipe" });
  return out;
};

test("11A: engine scheduler module builds schtasks-safe one-shot runs", () => {
  const sched = readFileSync("engine/src/schedule.rs", "utf8");
  assert.ok(sched.includes("schtasks_create_args"), "pure schtasks arg builder missing");
  assert.ok(sched.includes("pub fn parse_time"), "HH:MM parser missing");
  assert.ok(sched.includes("run --fast --output"), "scheduled command must be a one-shot pipeline run");
  assert.ok(sched.includes("TASK_NAME"), "task naming missing");
  const main = readFileSync("engine/src/main.rs", "utf8");
  assert.ok(main.includes('"schedule" => cmd_schedule'), "CLI dispatch for schedule missing");
  const server = readFileSync("engine/src/server.rs", "utf8");
  assert.ok(server.includes('("GET", "/schedule")'), "GET /schedule route missing");
  assert.ok(server.includes("parse_import_runs"), "pipeline-output import tolerance missing");
});

test("11A: GitHub research cycle is scheduled daily; Settings exposes status panel", () => {
  const wf = readFileSync(".github/workflows/research-cycle.yml", "utf8");
  assert.ok(wf.includes('cron: "0 3 * * *"'), "daily cron missing from research-cycle");
  const pages2 = readFileSync("src/pages/Pages2.tsx", "utf8");
  assert.ok(pages2.includes("SCHEDULED RESEARCH RUNS"), "Settings schedule panel missing");
  assert.ok(pages2.includes("/schedule"), "panel must read engine /schedule status");
  assert.ok(pages2.includes("never publish"), "panel must state scheduled runs never publish");
});
