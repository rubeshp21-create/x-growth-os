import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { esbuildBin } from "./esbuild.mjs";

const aal2Token = () => `header.${Buffer.from(JSON.stringify({ aal: "aal2" })).toString("base64url")}.signature`;

class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, String(value)); }
  removeItem(key) { this.values.delete(key); }
}

test("logout wins over an in-flight sync token refresh and engine token survives same-tab reload state", async () => {
  const directory = mkdtempSync(join(tmpdir(), "x-growth-os-store-"));
  const outfile = join(directory, "store.mjs");
  execFileSync(esbuildBin, [
    "src/store.ts",
    "--bundle",
    "--platform=node",
    "--format=esm",
    `--outfile=${outfile}`,
  ], { cwd: process.cwd(), stdio: "pipe" });

  const local = new MemoryStorage();
  const session = new MemoryStorage();
  local.setItem("x-growth-os-v1", JSON.stringify({
    state: {
      settings: {
        backendUrl: "http://localhost:8000",
        engineToken: "legacy-engine-token",
        reduceMotion: true,
      },
      view: "settings",
    },
    version: 0,
  }));
  globalThis.localStorage = local;
  globalThis.sessionStorage = session;

  let resolveRefresh;
  let resolveSignIn;
  const logoutTokens = [];
  const logoutUrls = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("grant_type=password")) {
      return new Promise((resolve) => { resolveSignIn = resolve; });
    }
    if (url.includes("grant_type=refresh_token")) {
      return new Promise((resolve) => { resolveRefresh = resolve; });
    }
    if (url.includes("/auth/v1/logout")) {
      logoutUrls.push(url);
      logoutTokens.push(init?.headers?.Authorization);
      return new Response(null, { status: 204 });
    }
    throw new Error("Unexpected request in test");
  };

  try {
    const { useStore } = await import(pathToFileURL(outfile).href);
    const initial = useStore.getState();
    assert.equal(initial.settings.engineToken, "legacy-engine-token");
    assert.equal(initial.settings.reduceMotion, true);
    assert.equal(session.getItem("x-growth-os-engine-token-v1"), "legacy-engine-token");
    initial.setSettings({
      ...initial.settings,
      supabaseUrl: "https://project.supabase.co",
      supabaseAnonKey: "publishable-test-key",
      engineToken: "engine-test-token",
    });

    const persistedStore = JSON.parse(local.getItem("x-growth-os-v1"));
    assert.equal(persistedStore.state.settings.engineToken, undefined);
    assert.equal(session.getItem("x-growth-os-engine-token-v1"), "engine-test-token");
    const { useStore: reloadedStore } = await import(`${pathToFileURL(outfile).href}?reload`);
    assert.equal(reloadedStore.getState().settings.engineToken, "engine-test-token");
    assert.equal(useStore.getState().restoreBackup({
      app: "x-growth-os",
      schemaVersion: 2,
      data: {
        trends: [],
        competitors: [],
        drafts: [],
        runs: [],
        approvals: [],
        agentJobs: [],
        settings: {
          reduceMotion: true,
          supabaseUrl: "https://project.supabase.co",
          supabaseAnonKey: "publishable-test-key",
          ownerUsername: "owner",
          ownerEmail: "owner@example.test",
        },
      },
    }), true);
    assert.equal(useStore.getState().settings.engineToken, "engine-test-token");
    assert.equal(session.getItem("x-growth-os-engine-token-v1"), "engine-test-token");
    useStore.getState().setSettings({
      ...useStore.getState().settings,
      supabaseUrl: "https://project.supabase.co",
      supabaseAnonKey: "publishable-test-key",
      ownerUsername: "owner",
      ownerEmail: "owner@example.test",
    });
    const restoredSession = {
      mode: "supabase",
      username: "owner",
      accessToken: aal2Token(),
      refreshToken: "restored-refresh-token",
      assuranceLevel: "aal2",
      mfaVerified: true,
      userId: "user-id",
      expiresAt: Date.now() + 60_000,
    };
    session.setItem("x-growth-os-supabase-session-v1", JSON.stringify(restoredSession));
    assert.equal(await reloadedStore.getState().ensureSession(), true);
    assert.equal(reloadedStore.getState().session.accessToken, aal2Token());

    const expiredSession = {
      mode: "supabase",
      username: "owner",
      accessToken: "expired-access-token",
      refreshToken: "rotating-refresh-token",
      assuranceLevel: "aal2",
      mfaVerified: true,
      userId: "user-id",
      expiresAt: Date.now() - 1,
    };
    session.setItem("x-growth-os-supabase-session-v1", JSON.stringify(expiredSession));
    useStore.setState({ session: expiredSession, syncStatus: "idle" });

    const sync = useStore.getState().syncNow();
    await Promise.resolve();
    assert.equal(typeof resolveRefresh, "function");

    await useStore.getState().signOut();
    assert.equal(useStore.getState().session, null);
    assert.equal(session.getItem("x-growth-os-supabase-session-v1"), null);

    resolveRefresh(new Response(JSON.stringify({
      access_token: aal2Token(),
      refresh_token: "refreshed-refresh-token",
      expires_in: 3600,
      user: { id: "user-id" },
    }), { status: 200, headers: { "Content-Type": "application/json" } }));

    await sync;
    assert.equal(useStore.getState().session, null);
    assert.equal(session.getItem("x-growth-os-supabase-session-v1"), null);
    assert.ok(logoutTokens.includes(`Bearer ${aal2Token()}`));
    assert.ok(logoutUrls.some((url) => url.endsWith("/auth/v1/logout?scope=local")));

    const signIn = useStore.getState().signIn("owner", "test-password");
    await Promise.resolve();
    assert.equal(typeof resolveSignIn, "function");
    await useStore.getState().signOut();
    resolveSignIn(new Response(JSON.stringify({
      access_token: aal2Token(),
      refresh_token: "cancelled-signin-refresh-token",
      expires_in: 3600,
      user: { id: "user-id" },
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    assert.equal((await signIn).ok, false);
    assert.equal(useStore.getState().session, null);
    assert.ok(logoutTokens.includes(`Bearer ${aal2Token()}`));
    assert.ok(logoutUrls.some((url) => url.endsWith("/auth/v1/logout?scope=local")));
  } finally {
    rmSync(directory, { recursive: true, force: true });
    delete globalThis.localStorage;
    delete globalThis.sessionStorage;
    delete globalThis.fetch;
  }
});
