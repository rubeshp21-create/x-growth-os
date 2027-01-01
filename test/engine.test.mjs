import { pathToFileURL } from "node:url";
import { esbuildBin } from "./esbuild.mjs";
// Engine tests: transpile the real TS engine with esbuild (a Vite dependency),
// then exercise scoring, length enforcement, and draft transforms.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const out = join(mkdtempSync(join(tmpdir(), "xgos-")), "engine.mjs");
execFileSync(esbuildBin, ["src/lib/engine.ts", "--bundle", "--format=esm", `--outfile=${out}`], { stdio: "pipe" });
const eng = await import(pathToFileURL(out).href);

const weights = { trendRelevance: 20, audienceRelevance: 20, originality: 15, timeliness: 15, discussionPotential: 10, brandAlignment: 12, evidenceQuality: 8 };
const trend = {
  id: "t", topic: "AI agents in production", description: "", category: "Accelerating", source: "s", sourceUrl: "https://example.com",
  discoveredAt: new Date().toISOString(), keywords: ["agents"], velocity: 90, maturity: 40, audienceRelevance: 90,
  competition: 30, evidenceQuality: 85, provenance: "DEMO DATA",
};
const voice = { tone: "Analytical", formality: "Professional", personality: "Direct", length: "Standard", audience: "builders", industry: "AI", pillars: ["AI systems"], style: "clear" };

test("scoreTrend returns bounded 0-100 total with breakdown", () => {
  const s = eng.scoreTrend(trend, weights);
  assert.ok(s.total >= 0 && s.total <= 100, `total ${s.total}`);
  for (const k of ["trendRelevance", "audienceRelevance", "originality", "timeliness", "discussionPotential", "brandAlignment", "evidenceQuality", "competitiveSaturation"]) {
    assert.ok(s[k] >= 0 && s[k] <= 100, `${k}=${s[k]}`);
  }
});

test("high competition lowers originality", () => {
  const hot = eng.scoreTrend({ ...trend, competition: 95 }, weights);
  const cool = eng.scoreTrend({ ...trend, competition: 10 }, weights);
  assert.ok(hot.originality < cool.originality);
});

test("charCount counts URLs as 23", () => {
  assert.equal(eng.charCount("see https://example.com/a/very/long/path/here now"), 4 + 23 + 4);
});

test("generateDrafts produces >=5 drafts all within 280 chars with scores", () => {
  const drafts = eng.generateDrafts([trend, { ...trend, id: "t2", topic: "Small models win narrow tasks" }], voice, weights, 6);
  assert.ok(drafts.length >= 5);
  for (const d of drafts) {
    assert.ok(eng.charCount(d.text) <= 280, `over limit: ${eng.charCount(d.text)}`);
    assert.ok(d.score.total >= 0 && d.score.total <= 100);
    assert.ok(d.text.length > 40);
    assert.ok(d.recommendationReason.length > 10);
  }
});

test("transforms work: shorten/expand/hook/tone/thread", () => {
  const long = "First sentence that matters. Second supporting sentence with detail. Third sentence adds nuance and evidence. Fourth sentence wraps up the point for readers today.";
  assert.ok(eng.charCount(eng.shortenDraft(long)) <= eng.charCount(long));
  const expanded = eng.expandDraft("Short hook here.");
  assert.ok(expanded.length > "Short hook here.".length);
  assert.ok(eng.improveHook(long) !== long);
  assert.ok(eng.changeTone(long, "educational").includes("Key takeaway"));
  const thread = eng.toThread(long);
  assert.match(thread, /1\//);
});

test("enforceLength trims overlong text to <=280", () => {
  const huge = "word ".repeat(200);
  assert.ok(eng.charCount(eng.enforceLength(huge, "Standard")) <= 280);
});
