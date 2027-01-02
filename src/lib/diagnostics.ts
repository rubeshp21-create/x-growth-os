import type { AppSettings } from "../types";
import { engineAuthHeaders } from "./engineAuth";
import { supabaseConfig } from "./supabase";

/**
 * Connection diagnostics (Phase 9C): live, read-only checks of every
 * external system the app talks to — Rust engine (health + token auth),
 * engine-reported integrations (X API / RSS / AI provider, whose
 * credentials never enter the frontend), and Supabase (reachability +
 * schema version). Results are ephemeral UI state; nothing is persisted
 * and no token value is ever displayed.
 *
 * `fetchImpl` is injectable so the row logic is unit-testable with a
 * fake transport (see test/phase9.test.mjs).
 */

export type DiagStatus = "ok" | "warn" | "fail" | "skipped";

export interface DiagRow {
  id: string;
  label: string;
  status: DiagStatus;
  detail: string;
  ms?: number;
}

export interface DiagnosticsOptions {
  fetchImpl?: typeof fetch;
  accessToken?: string;
  timeoutMs?: number;
}

const trimSlash = (u: string) => u.replace(/\/$/, "");

interface TimedResult {
  status: number;
  json: unknown;
  ms: number;
}

async function timedGet(
  fetchImpl: typeof fetch,
  url: string,
  headers: Record<string, string>,
  timeoutMs: number
): Promise<TimedResult> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const started = Date.now();
  try {
    const res = await fetchImpl(url, { headers, signal: ctrl.signal });
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      /* non-JSON body */
    }
    return { status: res.status, json, ms: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

export async function runDiagnostics(
  settings: AppSettings,
  opts: DiagnosticsOptions = {}
): Promise<DiagRow[]> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 4000;
  const backend = (settings.backendUrl ?? "").trim();
  const token = settings.engineToken?.trim() ?? "";
  const accessToken = opts.accessToken;
  const rows: DiagRow[] = [];

  // ---- Engine health -------------------------------------------------
  let engineUp = false;
  if (!backend) {
    rows.push({ id: "engine", label: "Rust engine", status: "fail", detail: "Backend URL is empty" });
  } else {
    try {
      const r = await timedGet(fetchImpl, `${trimSlash(backend)}/health`, engineAuthHeaders(token), timeoutMs);
      const j = isRecord(r.json) ? r.json : {};
      if (r.status === 200 && j.engine === "rust") {
        engineUp = true;
        rows.push({ id: "engine", label: "Rust engine", status: "ok", detail: `Reachable · version ${String(j.version ?? "?")}`, ms: r.ms });
      } else if (r.status === 200) {
        rows.push({ id: "engine", label: "Rust engine", status: "fail", detail: "Responded, but is not the Rust engine", ms: r.ms });
      } else {
        rows.push({ id: "engine", label: "Rust engine", status: "fail", detail: `HTTP ${r.status} from backend URL`, ms: r.ms });
      }
    } catch (e) {
      rows.push({ id: "engine", label: "Rust engine", status: "fail", detail: `Not reachable (${e instanceof Error ? e.message : "network error"}) — TS fallback/demo mode active` });
    }
  }

  // ---- Engine token auth ---------------------------------------------
  if (!engineUp) {
    rows.push({ id: "engine-auth", label: "Engine token auth", status: "skipped", detail: "Engine unreachable — skipped" });
  } else if (!token && !accessToken) {
    rows.push({ id: "engine-auth", label: "Engine auth", status: "skipped", detail: "No engine token or Supabase session available" });
  } else {
    try {
      const r = await timedGet(fetchImpl, `${trimSlash(backend)}/agents`, engineAuthHeaders(token, accessToken), timeoutMs);
      if (r.status === 200) {
        rows.push({ id: "engine-auth", label: "Engine auth", status: "ok", detail: "Authentication accepted by engine", ms: r.ms });
      } else if (r.status === 401) {
        rows.push({ id: "engine-auth", label: "Engine auth", status: "fail", detail: "Session or token rejected (401)", ms: r.ms });
      } else {
        rows.push({ id: "engine-auth", label: "Engine token auth", status: "fail", detail: `Unexpected HTTP ${r.status}`, ms: r.ms });
      }
    } catch {
      rows.push({ id: "engine-auth", label: "Engine token auth", status: "fail", detail: "Auth probe failed (network error)" });
    }
  }

  // ---- Engine-reported integrations (X / RSS / AI) --------------------
  const integIds = [
    { id: "x-api", label: "X API (official)" },
    { id: "rss", label: "RSS / news feeds" },
    { id: "ai", label: "AI provider" },
  ];
  if (!engineUp) {
    for (const i of integIds) rows.push({ ...i, status: "skipped", detail: "Engine unreachable — status unknown (credentials stay server-side)" });
  } else {
    let integ: Record<string, unknown> | null = null;
    let integError = "";
    try {
      const r = await timedGet(fetchImpl, `${trimSlash(backend)}/integrations`, engineAuthHeaders(token, accessToken), timeoutMs);
      if (r.status === 200 && isRecord(r.json)) integ = r.json;
      else integError = `integrations endpoint HTTP ${r.status}`;
    } catch {
      integError = "integrations endpoint unreachable";
    }
    const xApi = isRecord(integ?.xApi) ? integ.xApi : null;
    const rss = isRecord(integ?.rss) ? integ.rss : null;
    const ai = isRecord(integ?.ai) ? integ.ai : null;
    if (integError || !xApi) {
      for (const i of integIds) rows.push({ ...i, status: "fail", detail: integError || "Unexpected /integrations shape" });
    } else {
      rows.push(xApi.configured
        ? { id: "x-api", label: "X API (official)", status: "ok", detail: "Configured on engine (official X API v2)" }
        : { id: "x-api", label: "X API (official)", status: "warn", detail: "Not configured — demo adapters (set X_BEARER_TOKEN on the engine)" });
      const feeds = typeof rss?.effectiveFeeds === "number" ? rss.effectiveFeeds : null;
      rows.push(rss?.configured
        ? { id: "rss", label: "RSS / news feeds", status: "ok", detail: `Custom feeds configured (${feeds ?? "?"} effective)` }
        : { id: "rss", label: "RSS / news feeds", status: "warn", detail: `${feeds ?? "Built-in default"} default feed(s) via /news (set XGROWTH_RSS_FEEDS to customize)` });
      rows.push(ai?.configured
        ? { id: "ai", label: "AI provider", status: "ok", detail: `Configured (${String(ai.model ?? "provider default")})` }
        : { id: "ai", label: "AI provider", status: "skipped", detail: "Not configured — deterministic templates (no paid dependency required)" });
    }
  }

  // ---- Supabase --------------------------------------------------------
  const cfg = supabaseConfig(settings);
  if (!cfg) {
    rows.push({ id: "supabase", label: "Supabase (sync database)", status: "skipped", detail: "Not configured — local/demo mode (add Project URL + anon key in Settings)" });
  } else {
    try {
      const r = await timedGet(fetchImpl, `${trimSlash(cfg.url)}/rest/v1/`, { apikey: cfg.anonKey }, timeoutMs);
      if (r.status === 200) {
        let detail = "Reachable · URL + anon key accepted";
        try {
          const s = await timedGet(
            fetchImpl,
            `${trimSlash(cfg.url)}/rest/v1/schema_versions?select=version,name&order=version.desc&limit=1`,
            { apikey: cfg.anonKey, Authorization: `Bearer ${opts.accessToken || cfg.anonKey}` },
            timeoutMs
          );
          const first = Array.isArray(s.json) ? (s.json[0] as Record<string, unknown> | undefined) : undefined;
          detail += first?.version !== undefined
            ? ` · DB schema v${String(first.version)}`
            : " · schema version not readable (sign in as owner)";
        } catch {
          /* schema detail is best-effort */
        }
        rows.push({ id: "supabase", label: "Supabase (sync database)", status: "ok", detail, ms: r.ms });
      } else if (r.status === 401 || r.status === 403) {
        rows.push({ id: "supabase", label: "Supabase (sync database)", status: "warn", detail: "Reachable, but the anon key was rejected — re-copy it from Project Settings → API", ms: r.ms });
      } else {
        rows.push({ id: "supabase", label: "Supabase (sync database)", status: "warn", detail: `Reachable (HTTP ${r.status}) — check the Project URL`, ms: r.ms });
      }
    } catch {
      rows.push({ id: "supabase", label: "Supabase (sync database)", status: "fail", detail: "Unreachable — check the Project URL and your connection (app keeps working locally)" });
    }
  }

  return rows;
}
