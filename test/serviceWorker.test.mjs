import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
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

async function runWorkerFetch({ url, fetcher }) {
  const handlers = new Map();
  const worker = {
    location: { origin: new URL(url).origin },
    addEventListener: (type, handler) => handlers.set(type, handler),
  };
  const stale = new Response("stale index");
  const context = {
    self: worker,
    URL,
    Promise,
    fetch: fetcher,
    caches: {
      match: async () => stale.clone(),
      open: async () => ({ put: async () => {} }),
    },
  };
  runInNewContext(readFileSync("public/sw.js", "utf8"), context);
  let responsePromise;
  handlers.get("fetch")({
    request: { method: "GET", url, mode: "cors" },
    respondWith: (promise) => { responsePromise = promise; },
  });
  return responsePromise;
}

test("update polling bypasses a cached app index while retaining fresh offline fallback", async () => {
  let requestOptions;
  const onlineResponse = await runWorkerFetch({
    url: "https://rubeshp21-create.github.io/x-growth-os/",
    fetcher: async (_request, options) => {
      requestOptions = options;
      return new Response("fresh index");
    },
  });
  assert.equal(await onlineResponse.text(), "fresh index");
  assert.equal(requestOptions.cache, "no-store");

  const offlineResponse = await runWorkerFetch({
    url: "https://rubeshp21-create.github.io/x-growth-os/",
    fetcher: async () => { throw new Error("offline"); },
  });
  assert.equal(await offlineResponse.text(), "stale index");
});
