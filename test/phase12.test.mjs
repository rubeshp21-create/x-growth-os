// Phase 12 tests: calm first screen, premium login-first flow, simplified Overview.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(p, "utf8");

test("12A: Landing is static CSS — no canvas particles, no staggered jitter, one CTA", () => {
  const landing = read("src/components/Landing.tsx");
  assert.ok(!landing.includes("<canvas"), "canvas particle field must be gone");
  assert.ok(!landing.includes("getContext"), "no canvas 2d context");
  assert.ok(!landing.includes("letterSpacing"), "no layout-shifting letter-spacing animation");
  assert.ok(!landing.includes("EXPLORE COMMAND CENTER"), "duplicate CTA removed");
  assert.ok(landing.includes("Enter X Growth OS"), "single clear CTA");
  assert.ok(landing.includes("text-gradient"), "title keeps gradient (Phase 10)");
  assert.ok(landing.includes("transition-opacity"), "smooth fade-out on enter");
});

test("12A: LockScreen is a premium, friendly sign-in (show/hide password, caps hint)", () => {
  const lock = read("src/components/LockScreen.tsx");
  assert.ok(lock.includes("Welcome back"), "friendly heading");
  assert.ok(lock.includes("Show password"), "show/hide password toggle");
  assert.ok(lock.includes("Caps Lock is on"), "caps-lock hint");
  assert.ok(lock.includes('htmlFor="xg-username">Username<'), "sentence-case labels");
  assert.ok(lock.includes('htmlFor="xg-password">Password<'), "sentence-case labels");
  assert.ok(!lock.includes("BACK TO LANDING"), "no pointless back button");
  assert.ok(lock.includes("panel-primary"), "premium panel treatment");
});

test("14A: flow is intro first, then login (Landing gate precedes LockScreen gate)", () => {
  const app = read("src/App.tsx");
  const landing = app.indexOf("<Landing");
  const gate = app.indexOf("<LockScreen");
  assert.ok(landing > 0 && gate > landing, "X GROWTH OS intro must come before the login screen");
  assert.ok(app.includes("xg-setup-skipped"), "first-run setup is skippable and remembered");
  assert.ok(app.includes("Continue to sign in"), "intro CTA announces the sign-in step");
});

test("12A: global calm — no infinite sheen loop, larger inputs, sentence-case titles", () => {
  const css = read("src/index.css");
  assert.ok(!css.includes("animation: sheenSweep 7s ease-in-out infinite"), "infinite shine sweep removed");
  assert.ok(css.includes("@keyframes sheenSweep"), "keyframes retained for compatibility");
  assert.ok(css.includes("label.lbl { font-size: 12px"), "labels larger and calmer");
  assert.ok(css.includes("padding: .8rem .9rem"), "inputs roomier");
  const ui = read("src/components/ui.tsx");
  assert.ok(ui.includes("capitalize"), "section titles render in sentence case");
});

test("12B: Overview is one hero + slim stats + latest drafts/activity (no filler panels)", () => {
  const pages = read("src/pages/Pages.tsx");
  const overview = pages.slice(pages.indexOf("export function Overview"), pages.indexOf("export function Radar"));
  assert.ok(overview.includes("panel-primary"), "hero premium panel kept");
  assert.ok(overview.includes("Latest drafts"), "real drafts surfaced");
  assert.ok(overview.includes("Recent activity"), "activity kept, trimmed");
  assert.ok(overview.includes("Run research cycle"), "plain-language primary action");
  assert.ok(!overview.includes("DEMO_SERIES"), "demo chart filler removed from Overview");
  assert.ok(!overview.includes("INTELLIGENCE ALERTS"), "static filler panel removed");
  assert.ok(!overview.includes("RECOMMENDED NEXT ACTIONS"), "static filler panel removed");
  assert.ok(!overview.includes("TREND OPPORTUNITIES"), "five-card stat wall removed");
});

test("12B: sidebar chrome is quieter — sentence-case brand/CTA, subtler group headers", () => {
  const app = read("src/App.tsx");
  assert.ok(app.includes("Intelligence command center"), "brand sub calm");
  assert.ok(app.includes('"Run research cycle"'), "sidebar CTA plain language");
  assert.ok(!app.includes("INITIATE INTELLIGENCE"), "shouty CTA removed from sidebar");
});

test("13A: fresh installs get a visible create-account screen; title never wraps", () => {
  const lock = read("src/components/LockScreen.tsx");
  assert.ok(lock.includes("Create your account"), "setup heading when nothing configured");
  assert.ok(lock.includes("Confirm password"), "confirmation field in setup mode");
  assert.ok(lock.includes("Skip for now"), "quiet skip escape");
  assert.ok(lock.includes("setLocalCredentials"), "setup stores salted-hash local credentials");
  assert.ok(lock.includes("setupMode"), "mode switches on configured state");
  const landing = read("src/components/Landing.tsx");
  assert.ok(landing.includes("whitespace-nowrap"), "X GROWTH OS stays on one line");
  assert.ok(!landing.includes("text-6xl"), "fixed huge size replaced by fluid clamp");
});

test("13B/13C: all 11 pages use plain-language titles — no MODULE kickers or shouty CTAs", () => {
  const pages = read("src/pages/Pages.tsx") + read("src/pages/Pages2.tsx") + read("src/pages/Agents.tsx");
  for (const gone of ["MODULE B", "MODULE C", "MODULE D + E", "MODULE F", "MODULE G", "MODULE H", "RESEARCH LEDGER", "SYSTEM INTERFACES", "CONFIGURATION", "APPROVE FOR MANUAL POSTING", "START FULL WORKFLOW", "ONE-BUTTON AUTOMATION", "EXECUTION MODES", "COMPARISON MATRIX"]) {
    assert.ok(!pages.includes(gone), `shouty label still present: ${gone}`);
  }
  for (const here of ["Trend radar", "Competitor intelligence", "Content intelligence", "Draft studio", "Analytics", "Growth strategy", "Research history", "Agent control", "Run all 40 agents", "Scheduled research runs"]) {
    assert.ok(pages.includes(here), `plain-language label missing: ${here}`);
  }
});
