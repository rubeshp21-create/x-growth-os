import type { AgentDef, AgentJobRecord, AgentResultRecord, ApprovalItem } from "../types";
import { engineAuthHeaders } from "./engineAuth";

/**
 * Client for the Rust engine's 40-agent endpoints (Phase 2):
 *   GET  /agents                     -> { count, agents }
 *   POST /agents/run                 -> SSE (agent_started/agent_finished/job_complete)
 *   POST /agents/cancel|pause|resume
 *   POST /approvals/decide           -> { id, decision }
 * Mirrors the SSE handling in rustEngine.ts. When the engine is not
 * reachable the store falls back to the built-in TS runner (agentRunner.ts),
 * which implements the same contract for static hosting.
 */

const trimSlash = (u: string) => u.replace(/\/$/, "");

export async function fetchAgentRegistry(backendUrl: string, token?: string, supabaseAccessToken?: string, timeoutMs = 2500): Promise<AgentDef[] | null> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(`${trimSlash(backendUrl)}/agents`, { headers: engineAuthHeaders(token, supabaseAccessToken), signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return null;
    const j = await res.json();
    const agents = (j?.agents ?? []) as AgentDef[];
    return Array.isArray(agents) && agents.length === 40 ? agents : null;
  } catch {
    return null;
  }
}

async function postControl(backendUrl: string, path: string, body?: unknown, token?: string, supabaseAccessToken?: string): Promise<void> {
  try {
    await fetch(`${trimSlash(backendUrl)}${path}`, {
      method: "POST",
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...engineAuthHeaders(token, supabaseAccessToken) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    /* best effort — the AbortController/local flags also stop the UI run */
  }
}

export const cancelRustAgents = (u: string, token?: string, supabaseAccessToken?: string) => postControl(u, "/agents/cancel", undefined, token, supabaseAccessToken);
export const pauseRustAgents = (u: string, token?: string, supabaseAccessToken?: string) => postControl(u, "/agents/pause", undefined, token, supabaseAccessToken);
export const resumeRustAgents = (u: string, token?: string, supabaseAccessToken?: string) => postControl(u, "/agents/resume", undefined, token, supabaseAccessToken);

export async function decideApprovalViaRust(backendUrl: string, id: string, decision: "approve" | "reject", token?: string, supabaseAccessToken?: string): Promise<ApprovalItem | null> {
  try {
    const res = await fetch(`${trimSlash(backendUrl)}/approvals/decide`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...engineAuthHeaders(token, supabaseAccessToken) },
      body: JSON.stringify({ id, decision }),
    });
    if (!res.ok) return null;
    const j = await res.json();
    return (j?.approval ?? null) as ApprovalItem | null;
  } catch {
    return null;
  }
}

type AgentSseEvent =
  | { type: "agent_started"; agent: AgentDef }
  | { type: "agent_finished"; result: AgentResultRecord }
  | { type: "job_complete"; job: AgentJobRecord }
  | { type: "error"; message?: string };

export async function runAgentsViaRust(args: {
  backendUrl: string;
  engineToken?: string;
  supabaseAccessToken?: string;
  input: Record<string, unknown>;
  signal: AbortSignal;
  onStarted: (agent: AgentDef) => void;
  onFinished: (result: AgentResultRecord) => void;
}): Promise<AgentJobRecord> {
  const res = await fetch(`${trimSlash(args.backendUrl)}/agents/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...engineAuthHeaders(args.engineToken, args.supabaseAccessToken) },
    body: JSON.stringify(args.input),
    signal: args.signal,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Rust engine HTTP ${res.status}${text ? `: ${text.slice(0, 160)}` : ""}`);
  }
  if (!res.body) throw new Error("Rust engine returned no body (streaming unsupported?).");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let completed: AgentJobRecord | null = null;

  const handleEvent = (evt: AgentSseEvent) => {
    if (evt.type === "agent_started") args.onStarted(evt.agent);
    else if (evt.type === "agent_finished") args.onFinished(evt.result);
    else if (evt.type === "job_complete") completed = evt.job;
    else if (evt.type === "error") throw new Error(evt.message || "Rust engine reported an error.");
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) >= 0) {
      const frame = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      for (const line of frame.split("\n")) {
        if (line.startsWith("data:")) {
          try {
            handleEvent(JSON.parse(line.slice(5).trim()) as AgentSseEvent);
          } catch (e) {
            if (args.signal.aborted) throw e;
            throw new Error(`Malformed SSE frame from Rust engine: ${String(e)}`);
          }
        }
      }
    }
  }
  if (!completed) throw new Error("Rust engine stream ended without a completion event.");
  return completed;
}

export interface UsageSummary {
  todayUsd: number;
  monthUsd: number;
  totalUsd: number;
  entries: number;
  dailyCapUsd: number;
  monthlyCapUsd: number;
  cappedToday: boolean;
  cappedMonth: boolean;
  byProvider: { provider: string; units: number; costUsd: number; calls: number }[];
  generatedAt: string;
}

export interface IntegrationsStatus {
  xApi: { configured: boolean; source: string; tokenEnv: string };
  rss: { configured: boolean; effectiveFeeds: number; env: string };
  ai: { configured: boolean; model: string | null; env: string };
  caps: { dailySpendUsd: number; monthlySpendUsd: number };
  note?: string;
}

async function fetchJson<T>(backendUrl: string, path: string, token?: string, supabaseAccessToken?: string, timeoutMs = 3000): Promise<T | null> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(`${trimSlash(backendUrl)}${path}`, { headers: engineAuthHeaders(token, supabaseAccessToken), signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export const fetchUsage = (backendUrl: string, token?: string, supabaseAccessToken?: string) => fetchJson<UsageSummary>(backendUrl, "/usage", token, supabaseAccessToken);
export const fetchIntegrations = (backendUrl: string, token?: string, supabaseAccessToken?: string) => fetchJson<IntegrationsStatus>(backendUrl, "/integrations", token, supabaseAccessToken);
