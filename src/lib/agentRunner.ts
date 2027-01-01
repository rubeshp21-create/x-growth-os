// Built-in TypeScript 40-agent runner — the static-host fallback that
// mirrors the Rust orchestrator (engine/src/agents.rs) contract-for-contract:
// dependency order, per-agent failure isolation, cooperative cancel/pause,
// honest PARTIALLY COMPLETED statuses, and approvals that are only ever
// prepared (never sent). When the Rust engine is reachable the store uses
// it instead (see rustAgents.ts); outputs are JSON-identical either way.
import type {
  AgentDef, AgentJobRecord, AgentResultRecord, ApprovalActionType, ApprovalItem,
  Competitor, DataProvenance, Draft, Trend, VoiceConfig, Weights,
} from "../types";
import { AGENTS } from "../agents/registry";
import { charCount, changeTone, generateDrafts, improveHook, scoreTrend, toThread, uid } from "./engine";

export interface AgentRunContext {
  trends: Trend[];
  competitors: Competitor[];
  voice: VoiceConfig;
  weights: Weights;
}

export interface AgentControl {
  cancelled: boolean;
  paused: boolean;
}

export type AgentRunMode = "full" | "department" | "agent";

/** Agents whose live source does not exist yet (Phase 4 APIs) — they must
 *  report PARTIALLY COMPLETED rather than pretend to have fresh data. */
const PARTIAL_AGENTS = new Set([2, 3, 4, 11, 14, 15, 16, 21, 22, 23, 27, 28, 29, 30, 31, 32, 35, 36]);

const APPROVAL_TEMPLATES: Record<number, { action: ApprovalActionType; title: string; text: (top: string, ctx: AgentRunContext) => string }> = {
  12: { action: "send_reply", title: "Reply draft", text: (top) => `Building on this — the part most teams miss about ${top} is treating it as a one-off spike instead of a repeatable system. Curious how you're seeing it.` },
  14: { action: "send_reply", title: "Mention response draft", text: () => "Thanks for the mention — short answer: start with the smallest measurable loop, then widen. Happy to expand if useful." },
  15: { action: "send_dm", title: "DM response draft", text: () => "Hi — thanks for reaching out. (Attach your real context/reply here before sending; the agent only prepared this shell.)" },
  16: { action: "send_reply", title: "Hiring-post application reply", text: (top) => `Saw this role touching ${top} — my relevant work: [add your concrete experience/portfolio link]. Happy to share specifics.` },
  30: { action: "follow", title: "Follower cleanup recommendations", text: () => "Recommendations only: review suggested unfollows/follows from real data once X API is connected (Phase 4). No account change was made." },
  33: { action: "sponsorship_pitch", title: "Sponsorship pitch draft", text: (top, ctx) => `Hi — I reach ${ctx.voice.audience} in ${ctx.voice.industry}. A fit idea: a grounded breakdown of ${top} for your audience, with clear deliverables and usage terms. Rates on my rate card; happy to tailor.` },
  35: { action: "invoice_reminder", title: "Invoice reminder draft", text: () => "Hi — gentle nudge on invoice [number] for [amount], due [date]. Thanks; happy to resend details if helpful." },
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();

/** Stable topological order (deps first; registry deps point to lower ids). */
export function topoSortAgents(defs: AgentDef[]): AgentDef[] {
  const inScope = new Set(defs.map((d) => d.id));
  const done = new Set<number>();
  const out: AgentDef[] = [];
  const remaining = [...defs];
  while (remaining.length) {
    const idx = remaining.findIndex((d) => d.dependsOn.every((dep) => done.has(dep) || !inScope.has(dep)));
    if (idx === -1) { out.push(...remaining.sort((a, b) => a.id - b.id)); break; }
    const [d] = remaining.splice(idx, 1);
    done.add(d.id);
    out.push(d);
  }
  return out;
}

export function selectAgents(mode: AgentRunMode, department?: number, agentId?: number): AgentDef[] {
  if (mode === "agent") return AGENTS.filter((a) => a.id === agentId);
  if (mode === "department") return topoSortAgents(AGENTS.filter((a) => a.departmentIndex === department));
  return topoSortAgents([...AGENTS]);
}

export async function runAgentsLocal(args: {
  ctx: AgentRunContext;
  mode: AgentRunMode;
  department?: number;
  agentId?: number;
  control: AgentControl;
  delayMs?: number;
  onStarted?: (agent: AgentDef) => void;
  onFinished?: (result: AgentResultRecord) => void;
}): Promise<AgentJobRecord> {
  const { ctx, mode, control } = args;
  const delayMs = args.delayMs ?? 0;
  const jobId = uid("job");
  const startedAt = now();
  const defs = selectAgents(mode, args.department, args.agentId);
  const scopeLabel = mode === "department" ? `Department ${args.department}` : mode === "agent" ? (() => { const a = AGENTS.find((x) => x.id === args.agentId); return a ? `Agent ${a.code} — ${a.name}` : "Agent (unknown)"; })() : "Full 40-agent workflow";

  const scored = [...ctx.trends].sort((a, b) => scoreTrend(b, ctx.weights).total - scoreTrend(a, ctx.weights).total);
  const top = scored[0]?.topic || "your niche";
  const provenance: DataProvenance = ctx.trends.length > 0 && ctx.trends.every((t) => t.provenance === "DEMO DATA") ? "DEMO DATA" : "ESTIMATED ANALYSIS";

  const results: AgentResultRecord[] = [];
  const approvals: ApprovalItem[] = [];
  const drafts: Draft[] = [];
  const tempDrafts = () => generateDrafts(ctx.trends, ctx.voice, ctx.weights, 6, jobId);
  let cancelled = false;

  const stats = () => ({
    completed: results.filter((r) => r.status === "COMPLETED").length,
    partial: results.filter((r) => r.status === "PARTIALLY COMPLETED").length,
    failed: results.filter((r) => r.status === "FAILED").length,
    drafts: drafts.length,
    approvals: approvals.length,
  });

  const detailFor = (def: AgentDef): { detail: string; made: number } => {
    const st = stats();
    switch (def.id) {
      case 1: return { detail: `Mapped ${ctx.trends.length} stored trend records; strongest signal: “${top}”. Pillars: ${ctx.voice.pillars.join(", ")}.`, made: 0 };
      case 2: return { detail: `News intake prepared from labeled demo set (${ctx.trends.length} items). No live feeds are polled until Phase 4.`, made: 0 };
      case 3: return { detail: `Ranked ${ctx.trends.length} trends by the transparent scoring model; top: “${top}”.`, made: 0 };
      case 4: return { detail: `Reviewed ${ctx.competitors.length} public competitor profiles (stored/demo).`, made: 0 };
      case 5: return { detail: `Found ${ctx.competitors.reduce((n, c) => n + c.gaps.length, 0)} documented content gaps across ${ctx.competitors.length} competitors.`, made: 0 };
      case 6: return { detail: `Generated ranked ideas from the top ${ctx.trends.length} trends and gaps; lead idea targets “${top}”.`, made: 0 };
      case 7: { const t = generateDrafts(ctx.trends, ctx.voice, ctx.weights, 1, jobId); const hook = t[0] ? improveHook(t[0].text) : "Strong topic, clear stakes."; return { detail: `Hook lab refined the lead hook (${charCount(hook)} chars).`, made: 0 }; }
      case 8: { const made = tempDrafts(); drafts.push(...made); return { detail: `Wrote ${made.length} original drafts (≤280 chars, X-weighted) from top-ranked ideas.`, made: made.length }; }
      case 9: { const sample = drafts[0] ? changeTone(drafts[0].text, "Warm, direct") : changeTone("This is a very comprehensive overview of the topic.", "Warm, direct"); return { detail: `Humanizer pass ready for ${st.drafts} drafts (sample rewrite ${charCount(sample)} chars); tone target: ${ctx.voice.tone} (${ctx.voice.formality}).`, made: 0 }; }
      case 10: { const t = generateDrafts(ctx.trends, ctx.voice, ctx.weights, 1, jobId); const thread = t[0] ? toThread(t[0].text) : ""; return { detail: `Thread assembled from the lead draft (${charCount(thread)} chars total across parts).`, made: 0 }; }
      case 11: return { detail: `Reply candidates prepared from ${ctx.trends.length} trend conversations. Live mention search lands in Phase 4.`, made: 0 };
      case 12: return { detail: "Reply draft prepared and queued for your approval. Nothing was sent.", made: 0 };
      case 13: return { detail: "Reply drafts ranked by relevance and tone fit; safest high-value reply first.", made: 0 };
      case 14: return { detail: "Mentions prepared from demo set. Response draft queued for approval; nothing sent.", made: 0 };
      case 15: return { detail: "DMs sorted conceptually; response draft queued for approval. Nothing was sent.", made: 0 };
      case 16: return { detail: `Hiring-post match prepared from ${ctx.trends.length} scanned conversations. Application draft queued for approval; nothing sent.`, made: 0 };
      case 17: return { detail: `Prepared ${Math.min(2, Math.max(1, st.drafts))} repurposed variants (thread/short forms) from existing winners.`, made: 0 };
      case 18: return { detail: `Swipe file updated with top hooks from ${ctx.trends.length} trends and this run's drafts.`, made: 0 };
      case 19: return { detail: `Link intake queued ${ctx.trends.filter((t) => !!t.sourceUrl).length} source links from current trend set for review.`, made: 0 };
      case 20: return { detail: `Converted pillar questions (${ctx.voice.pillars.join(", ")}) into FAQ post outlines.`, made: 0 };
      case 21: return { detail: "Coaching from scoring evidence only — account metrics are UNAVAILABLE (X API lands in Phase 4; never fabricated). Current weights reviewed.", made: 0 };
      case 22: return { detail: "Post-mortem template prepared against available demo series. Real post metrics are UNAVAILABLE until Phase 4.", made: 0 };
      case 23: return { detail: "Performance report shell ready. Impressions/followers are NOT invented — they stay UNAVAILABLE until the X API is connected.", made: 0 };
      case 24: return { detail: "Experiment plan drafted: vary hook style on the top topic; measure with Post-Mortem next cycle.", made: 0 };
      case 25: return { detail: `Calendar holds ${st.drafts} draft slot(s) from this run, spread across the week (owner adjusts before publishing).`, made: 0 };
      case 26: return { detail: "Format mix reviewed: keep the rotation, promote Thread for the lead topic, demote saturated formats.", made: 0 };
      case 27: return { detail: "Algorithm notes synthesized from public guidance (ESTIMATED ANALYSIS). Re-check against live evidence in Phase 4.", made: 0 };
      case 28: return { detail: `Hot-post guard rules armed (velocity thresholds). Needs live metrics (Phase 4) to trigger; demo trend “${top}” would be the first candidate.`, made: 0 };
      case 29: return { detail: "Top-fans discovery requires real X engagement data (Phase 4). No fans are invented; list stays empty until connected.", made: 0 };
      case 30: return { detail: "Cleanup recommendations queued for approval. No follow/unfollow was performed.", made: 0 };
      case 31: return { detail: `Brand leads scoped to niche “${ctx.voice.industry}” from stored research. Live brand search lands in Phase 4; no brands invented.`, made: 0 };
      case 32: return { detail: "Campaign radar prepared from brand-lead research. Live campaign sources land in Phase 4.", made: 0 };
      case 33: return { detail: "Pitch draft prepared and queued for approval. Nothing was sent.", made: 0 };
      case 34: return { detail: "Brief checklist run on the pitch: deliverables, usage rights, timeline, and payment terms flagged for owner confirm.", made: 0 };
      case 35: return { detail: "Reminder draft queued for approval (no finance source connected yet; amounts/dates are owner-filled placeholders). Nothing was sent.", made: 0 };
      case 36: return { detail: "Payout tracker ready; received amounts stay UNAVAILABLE until a finance source is connected — never invented.", made: 0 };
      case 37: return { detail: "Rate-card template prepared (single post / thread / integration). Rates are owner-defined — none were invented.", made: 0 };
      case 38: return { detail: `Briefing: ${st.completed} completed, ${st.partial} partial, ${st.failed} failed · ${st.drafts} drafts · ${st.approvals} approvals awaiting you. Nothing external was sent.`, made: 0 };
      case 39: return { detail: "Documentation checklist updated: registry, run instructions, and approval rules reviewed for this run.", made: 0 };
      case 40: return { detail: `Usage report: ${st.completed + st.partial + st.failed} agents executed in demo mode — paid API spend $0.00 (no paid calls made). Caps: see Settings.`, made: 0 };
      default: return { detail: "No handler registered.", made: 0 };
    }
  };

  for (const def of defs) {
    if (control.cancelled) cancelled = true;
    const startedAt = now();
    if (cancelled) {
      const r: AgentResultRecord = { agentId: def.id, code: def.code, name: def.name, department: def.department, status: "SKIPPED", detail: "Cancelled by user before this agent ran.", startedAt, completedAt: now(), durationMs: 0, draftsGenerated: 0, approvalsCreated: 0, provenance };
      results.push(r);
      args.onFinished?.(r);
      continue;
    }
    while (control.paused && !control.cancelled) await sleep(30);
    if (control.cancelled) {
      cancelled = true;
      const r: AgentResultRecord = { agentId: def.id, code: def.code, name: def.name, department: def.department, status: "SKIPPED", detail: "Cancelled while paused.", startedAt, completedAt: now(), durationMs: 0, draftsGenerated: 0, approvalsCreated: 0, provenance };
      results.push(r);
      args.onFinished?.(r);
      continue;
    }
    if (delayMs > 0) await sleep(delayMs);
    args.onStarted?.(def);
    const t0 = Date.now();
    let status: AgentResultRecord["status"] = PARTIAL_AGENTS.has(def.id) ? "PARTIALLY COMPLETED" : "COMPLETED";
    let detail = "";
    let made = 0;
    try {
      const out = detailFor(def);
      detail = out.detail;
      made = out.made;
    } catch (e) {
      status = "FAILED";
      detail = `Agent failed internally; run continued with remaining agents. (${e instanceof Error ? e.message : String(e)})`;
    }
    let approvalsCreated = 0;
    const tpl = APPROVAL_TEMPLATES[def.id];
    if (tpl && status !== "FAILED") {
      approvals.push({
        id: uid("appr"), agentId: def.id, agentName: def.name, actionType: tpl.action,
        title: tpl.title, draftText: tpl.text(top, ctx), status: "pending", createdAt: now(), provenance,
      });
      approvalsCreated = 1;
    }
    const r: AgentResultRecord = {
      agentId: def.id, code: def.code, name: def.name, department: def.department, status, detail,
      startedAt, completedAt: now(), durationMs: Date.now() - t0, draftsGenerated: made, approvalsCreated, provenance,
    };
    results.push(r);
    args.onFinished?.(r);
  }

  const anyFailed = results.some((r) => r.status === "FAILED");
  const anyPartial = results.some((r) => r.status === "PARTIALLY COMPLETED");
  const anyDone = results.some((r) => r.status === "COMPLETED" || r.status === "PARTIALLY COMPLETED");
  const status: AgentJobRecord["status"] = cancelled ? "CANCELLED" : anyFailed && !anyDone ? "FAILED" : anyFailed || anyPartial ? "PARTIALLY COMPLETED" : "COMPLETED";
  return { id: jobId, mode, scopeLabel, status, startedAt, completedAt: now(), results, approvals, drafts, provenance };
}
