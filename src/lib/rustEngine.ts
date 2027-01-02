import type { Competitor, Draft, ResearchRun, StageRecord, Trend } from "../types";
import { engineAuthHeaders } from "./engineAuth";

/**
 * Client for the Rust automation engine (`engine/` crate, binary
 * `x-growth-os-engine`). The Overview "INITIATE GROWTH INTELLIGENCE"
 * workflow runs in Rust when the engine is reachable at the configured
 * backend URL; otherwise the store falls back to the built-in browser
 * pipeline (required for static hosting such as GitHub Pages, which
 * cannot execute a Rust binary).
 */

export interface RustPipelineOutput {
  run: ResearchRun;
  drafts: Draft[];
  trends: Trend[];
  competitors: Competitor[];
  engine: string;
}

const trimSlash = (u: string) => u.replace(/\/$/, "");

/** True when a Rust engine answers GET /health with `{"engine":"rust"}`. */
export async function checkRustEngine(backendUrl: string, token?: string, timeoutMs = 2500): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(`${trimSlash(backendUrl)}/health`, { headers: engineAuthHeaders(token), signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return false;
    const j = await res.json();
    return j?.engine === "rust";
  } catch {
    return false;
  }
}

/** Best-effort cooperative cancellation on the server side. */
export async function cancelRustRun(backendUrl: string, token?: string, supabaseAccessToken?: string): Promise<void> {
  try {
    await fetch(`${trimSlash(backendUrl)}/runs/cancel`, { method: "POST", headers: engineAuthHeaders(token, supabaseAccessToken) });
  } catch {
    /* best effort — the AbortController also stops the stream */
  }
}

interface StageEvent {
  type: "stage";
  phase: "started" | "finished";
  stage: StageRecord;
}
interface DraftsEvent {
  type: "drafts";
  drafts: Draft[];
}
interface CompleteEvent {
  type: "complete";
  output: RustPipelineOutput;
}
type RustEvent = StageEvent | DraftsEvent | CompleteEvent | { type: "error"; message?: string };

export async function runPipelineViaRust(args: {
  backendUrl: string;
  engineToken?: string;
  supabaseAccessToken?: string;
  input: Record<string, unknown>;
  signal: AbortSignal;
  onStage: (stage: StageRecord, phase: "started" | "finished") => void;
  onDrafts: (drafts: Draft[]) => void;
}): Promise<RustPipelineOutput> {
  const res = await fetch(`${trimSlash(args.backendUrl)}/runs/initiate`, {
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
  let completed: RustPipelineOutput | null = null;

  const handleEvent = (evt: RustEvent) => {
    if (evt.type === "stage") args.onStage(evt.stage, evt.phase);
    else if (evt.type === "drafts") args.onDrafts(evt.drafts);
    else if (evt.type === "complete") completed = evt.output;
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
            handleEvent(JSON.parse(line.slice(5).trim()) as RustEvent);
          } catch (e) {
            if (args.signal.aborted) throw e;
            // A malformed frame shouldn't kill the cycle; surface it once.
            throw new Error(`Malformed SSE frame from Rust engine: ${String(e)}`);
          }
        }
      }
    }
  }
  if (!completed) throw new Error("Rust engine stream ended without a completion event.");
  return completed;
}
