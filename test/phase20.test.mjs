// Phase 20 tests: glowing unique X GROWTH OS branding (intro + in-app).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(p, "utf8");

test("20A: intro title glows in layers — halo, chromatic split, sparkles", () => {
  const intro = read("src/components/Intro.tsx");
  assert.ok(intro.includes("intro-halo"), "blurred halo copy behind the title");
  assert.ok(intro.includes('transform="translate(-3 0)"'), "cyan chromatic offset copy");
  assert.ok(intro.includes('transform="translate(3 0)"'), "violet chromatic offset copy");
  assert.ok(intro.includes("intro-spark"), "twinkling sparkle dust");
  assert.ok(intro.includes("drop-shadow(0 0 18px rgba(34,211,238,.55))"), "dual neon drop shadows");
  assert.ok(intro.includes("linearGradient") && intro.includes("textLength"), "gradient + guaranteed fit retained");
  const css = read("src/index.css");
  assert.ok(css.includes("@keyframes haloPulse"), "halo breathing keyframes");
  assert.ok(css.includes("@keyframes sparkleTwinkle"), "sparkle keyframes");
  assert.ok(css.includes(".reduce-motion .intro-spark"), "sparks hidden under reduced motion");
});

test("20B: glowing brand identity inside the app (sidebar, mobile header, footer)", () => {
  const css = read("src/index.css");
  assert.ok(css.includes(".brand-text"), "reusable glowing brand class");
  assert.ok(css.includes("drop-shadow(0 0 10px rgba(34,211,238,.45))"), "brand halo shadow");
  const app = read("src/App.tsx");
  assert.ok((app.match(/brand-text/g) || []).length >= 3, "brand glow applied in sidebar, mobile header, and footer");
  assert.ok(app.includes("bg-gradient-to-br from-cyan-400 via-fuchsia-500 to-pink-500"), "gradient logo mark matches the login/intro identity");
});
