// Phase 21 tests: GTA-energy chrome title (inspired, never copied).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(p, "utf8");

test("21A: intro title uses faceted vice-chrome gradient + italic stance, no copied artwork", () => {
  const intro = read("src/components/Intro.tsx");
  assert.ok(intro.includes('transform="skewX(-6)"'), "italic energy skew");
  assert.ok(intro.includes('stopColor="#e879f9"'), "hot-pink facet stop");
  assert.ok(intro.includes('stopColor="#f472b6"'), "pink terminal stop");
  assert.ok(intro.includes('stopColor="#ffffff"'), "white chrome facet band");
  assert.ok(!intro.includes("<image"), "no copied imagery — original typography only");
  assert.ok(intro.includes("textLength"), "screen-fit retained");
});

test("21A: in-app brand matches the new identity", () => {
  const css = read("src/index.css");
  assert.ok(css.includes("#e879f9"), "brand-text gradient carries the vice palette");
  const app = read("src/App.tsx");
  assert.ok((app.match(/via-fuchsia-500/g) || []).length >= 2, "sidebar + mobile marks updated");
  const lock = read("src/components/LockScreen.tsx");
  assert.ok(lock.includes("via-fuchsia-500"), "login mark matches");
});
