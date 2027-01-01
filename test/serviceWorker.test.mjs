import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { esbuildBin } from "./esbuild.mjs";

const output = join(mkdtempSync(join(tmpdir(), "xgos-sw-")), "serviceWorker.mjs");
execFileSync(esbuildBin, [
  "src/lib/serviceWorker.ts",
  "--bundle",
  "--format=esm",
  `--outfile=${output}`,
], { stdio: "pipe" });
const { serviceWorkerRegistration } = await import(pathToFileURL(output).href);

test("Pages worker URL and scope use the project deployment base", () => {
  assert.deepEqual(
    serviceWorkerRegistration("./", "https://rubeshp21-create.github.io/x-growth-os/"),
    {
      scriptUrl: "https://rubeshp21-create.github.io/x-growth-os/sw.js",
      scope: "/x-growth-os/",
    },
  );
});

test("local development worker URL and scope use the local app base", () => {
  assert.deepEqual(
    serviceWorkerRegistration("./", "http://localhost:5173/"),
    {
      scriptUrl: "http://localhost:5173/sw.js",
      scope: "/",
    },
  );
});
