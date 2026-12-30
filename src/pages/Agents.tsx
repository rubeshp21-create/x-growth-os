import { useEffect } from "react";
import { Bot, Check, Pause, Play, Radar, Square, X } from "lucide-react";
import { useStore } from "../store";
import { SectionTitle, fmtDate } from "../components/ui";
import type { AgentResultRecord, ApprovalItem } from "../types";

const DEPT_NAMES = ["Research & Writing", "Replies & Engagement", "Analytics & Strategy", "Money & Bot Team"] as const;

function StatusChip({ r }: { r?: AgentResultRecord }) {
  if (!r) return <span className="text-[9px] font-mono tracking-widest text-slate-600">NOT RUN</span>;
  const cls = r.status === "COMPLETED" ? "text-emerald-300 border-emerald-400/40" : r.status === "PARTIALLY COMPLETED" ? "text-amber-300 border-amber-400/40" : r.status === "FAILED" ? "text-rose-300 border-rose-400/50" : "text-slate-400 border-slate-500/40";
  return <span className={`text-[9px] font-mono tracking-widest border px-1.5 py-0.5 rounded-sm ${cls}`}>{r.status}</span>;
}

function ApprovalCard({ a }: { a: ApprovalItem }) {
  const { decideApproval, agentsRunning } = useStore();
  const pending = a.status === "pending";
  return (
    <div className={`border rounded-sm p-3 ${pending ? "border-amber-400/40 bg-amber-400/5" : a.status === "approved" ? "border-emerald-400/30" : "border-rose-400/30 opacity-70"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[10px] tracking-widest text-cyan-300">{String(a.agentId).padStart(2, "0")} · {a.agentName.toUpperCase()}</span>
        <span className="text-[9px] font-mono tracking-widest border border-violet-400/40 text-violet-200 px-1.5 py-0.5 rounded-sm">{a.actionType.replace(/_/g, " ").toUpperCase()}</span>
        <span className={`text-[9px] font-mono tracking-widest ${pending ? "text-amber-300" : a.status === "approved" ? "text-emerald-300" : "text-rose-300"}`}>{a.status.toUpperCase()}</span>
        <span className="text-[10px] text-slate-500 ml-auto">{fmtDate(a.createdAt)}</span>
      </div>
      <div className="text-sm text-slate-100 mt-2">{a.title}</div>
      <p className="text-xs text-slate-300 mt-1.5 whitespace-pre-wrap leading-relaxed border-l-2 border-cyan-400/30 pl-3">{a.draftText}</p>
      {pending ? (
        <div className="flex gap-2 mt-3">
          <button disabled={agentsRunning} onClick={() => decideApproval(a.id, "approve")} className="btn-primary px-4 py-2 text-[11px] flex items-center gap-1.5"><Check size={12} /> APPROVE (SEND MANUALLY)</button>
          <button disabled={agentsRunning} onClick={() => decideApproval(a.id, "reject")} className="btn-ghost px-4 py-2 text-[11px] text-rose-300 flex items-center gap-1.5"><X size={12} /> REJECT</button>
        </div>
      ) : (
        <p className="text-[11px] text-slate-500 mt-2">
          {a.status === "approved" ? "Approved by you — ready for you to send manually. The app never sends anything automatically." : "Rejected by you — this will not be sent."}
          {a.decidedAt ? ` · Decided ${fmtDate(a.decidedAt)}` : ""}
        </p>
      )}
    </div>
  );
}

export function Agents() {
  const {
    agentRegistry, agentResults, agentJobs, approvals, drafts,
    agentsRunning, agentsPaused, currentAgentId,
    runAgentWorkflow, pauseAgentRun, resumeAgentRun, cancelAgentRun, refreshAgentRegistry, setView,
  } = useStore();

  useEffect(() => { void refreshAgentRegistry(); }, []);

  const lastJob = agentJobs[0];
  const pending = approvals.filter((a) => a.status === "pending");
  const byId = new Map(agentResults.map((r) => [r.agentId, r]));
  const doneCount = agentResults.filter((r) => r.status === "COMPLETED" || r.status === "PARTIALLY COMPLETED").length;

  return (
    <div>
      <SectionTitle kicker="40 SPECIALIST AGENTS · ONE CONTROL CENTRE" title="AGENT CONTROL" />
      <p className="text-sm text-slate-400 -mt-3 mb-5 max-w-3xl leading-relaxed">
        Every agent fetches its permitted sources, combines them with your stored research, and saves results here.
        Agents only <b className="text-slate-200">prepare</b> external actions (replies, pitches, reminders, follows) —
        they land in your <b className="text-amber-200">Approvals queue</b> and nothing is sent without your decision. No background daemon: agents run only when you press Start.
      </p>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
        <div className="panel p-4">
          <div className="text-[10px] font-mono tracking-[0.25em] text-slate-500">SPECIALIST AGENTS</div>
          <div className="font-display text-2xl mt-1">{agentRegistry.length}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">4 departments × 10</div>
        </div>
        <div className="panel p-4">
          <div className="text-[10px] font-mono tracking-[0.25em] text-slate-500">LAST JOB</div>
          <div className="font-display text-lg mt-1">{lastJob ? lastJob.status : "—"}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{lastJob ? `${lastJob.scopeLabel} · ${fmtDate(lastJob.startedAt)}` : "No agent job yet"}</div>
        </div>
        <div className="panel p-4">
          <div className="text-[10px] font-mono tracking-[0.25em] text-slate-500">PENDING APPROVALS</div>
          <div className="font-display text-2xl mt-1 text-amber-200">{pending.length}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Nothing sends without you</div>
        </div>
        <div className="panel p-4">
          <div className="text-[10px] font-mono tracking-[0.25em] text-slate-500">DRAFTS IN STUDIO</div>
          <div className="font-display text-2xl mt-1">{drafts.length}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{agentsRunning ? `Running… ${doneCount} agents done` : "Review in Draft Studio"}</div>
        </div>
      </div>

      <div className="panel p-5 mb-5 border-cyan-400/25">
        <div className="flex items-center gap-2 font-display tracking-widest text-sm"><Radar size={16} className="text-cyan-300" /> ONE-BUTTON AUTOMATION</div>
        <div className="flex flex-wrap items-center gap-2 mt-4">
          <button disabled={agentsRunning} onClick={() => void runAgentWorkflow("full")} className="btn-primary px-6 py-3.5 text-[11px] flex items-center gap-2">
            <Bot size={15} /> {agentsRunning ? "WORKFLOW RUNNING…" : "START FULL WORKFLOW (40 AGENTS)"}
          </button>
          {!agentsRunning ? (
            <span className="text-[11px] text-slate-500">Duplicate runs are blocked while a workflow is active.</span>
          ) : agentsPaused ? (
            <button onClick={resumeAgentRun} className="btn-primary px-5 py-3 text-[11px] flex items-center gap-2"><Play size={13} /> RESUME</button>
          ) : (
            <button onClick={pauseAgentRun} className="btn-ghost px-5 py-3 text-[11px] flex items-center gap-2"><Pause size={13} /> PAUSE</button>
          )}
          <button disabled={!agentsRunning} onClick={cancelAgentRun} className="btn-ghost px-5 py-3 text-[11px] text-rose-300 flex items-center gap-2 disabled:opacity-40"><Square size={13} /> CANCEL</button>
          {agentsRunning && currentAgentId != null && (
            <span className="text-xs font-mono text-cyan-200">Running agent {String(currentAgentId).padStart(2, "0")} — {agentRegistry.find((a) => a.id === currentAgentId)?.name}</span>
          )}
          {agentsRunning && agentsPaused && <span className="text-xs font-mono text-amber-300">PAUSED — resume to continue</span>}
        </div>
        <div className="mt-4">
          <div className="text-[10px] font-mono tracking-[0.25em] text-slate-500 mb-2">RUN A DEPARTMENT</div>
          <div className="flex flex-wrap gap-2">
            {DEPT_NAMES.map((name, i) => (
              <button key={name} disabled={agentsRunning} onClick={() => void runAgentWorkflow("department", { department: i + 1 })} className="btn-ghost px-4 py-2.5 text-[11px] disabled:opacity-40">{name.toUpperCase()} (10)</button>
            ))}
          </div>
        </div>
        <p className="text-[11px] text-slate-500 mt-3 leading-relaxed">
          Order follows dependencies: research & writing → engagement prep → analytics & strategy → money team → Chief of Staff rollup.
          Live-source agents (news, mentions, account metrics) honestly report PARTIALLY COMPLETED until the Phase 4 API integrations connect — metrics are never invented.
        </p>
      </div>

      <div className="grid lg:grid-cols-2 gap-5 mb-5">
        {DEPT_NAMES.map((deptName, di) => (
          <div key={deptName} className="panel p-5">
            <div className="flex items-center justify-between">
              <div className="text-[10px] font-mono tracking-[0.3em] text-cyan-300/80">{String(di + 1).padStart(2, "0")} · {deptName.toUpperCase()}</div>
              <button disabled={agentsRunning} onClick={() => void runAgentWorkflow("department", { department: di + 1 })} className="btn-ghost px-3 py-1.5 text-[10px] disabled:opacity-40">RUN DEPARTMENT</button>
            </div>
            <div className="mt-3 space-y-2">
              {agentRegistry.filter((a) => a.departmentIndex === di + 1).map((a) => {
                const r = byId.get(a.id);
                const runningThis = agentsRunning && currentAgentId === a.id;
                return (
                  <div key={a.id} className={`border rounded-sm px-3 py-2.5 flex items-start gap-3 ${runningThis ? "border-cyan-400/60 bg-cyan-400/5" : "border-[#1c2740]"}`}>
                    <div className="font-mono text-cyan-300 text-xs mt-0.5 w-6">{a.code}</div>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] text-slate-100">{a.name}</span>
                        {a.externalAction && <span className="text-[8px] font-mono tracking-widest border border-amber-400/50 text-amber-200 px-1 py-px rounded-sm" title="Prepares an external action — requires your approval">APPROVAL</span>}
                        {runningThis && <span className="text-[9px] font-mono tracking-widest text-cyan-300 blink">RUNNING</span>}
                      </div>
                      <div className="text-[11px] text-slate-500 leading-snug mt-0.5">{a.description}</div>
                      <div className="flex items-center gap-2 mt-1.5">
                        <StatusChip r={r} />
                        {a.dependsOn.length > 0 && <span className="text-[10px] font-mono text-slate-600">after {a.dependsOn.map((d) => String(d).padStart(2, "0")).join(", ")}</span>}
                        {r && <span className="text-[10px] text-slate-600">{r.durationMs}ms{r.draftsGenerated ? ` · ${r.draftsGenerated} drafts` : ""}{r.approvalsCreated ? ` · ${r.approvalsCreated} approval` : ""}</span>}
                      </div>
                    </div>
                    <button disabled={agentsRunning} onClick={() => void runAgentWorkflow("agent", { agentId: a.id })} className="btn-ghost px-3 py-1.5 text-[10px] shrink-0 disabled:opacity-40">RUN</button>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        <div className="panel p-5">
          <div className="text-[10px] font-mono tracking-[0.3em] text-cyan-300/80 mb-3">LIVE RESULTS {agentResults.length ? `(${doneCount}/${agentResults.length})` : ""}</div>
          {agentResults.length === 0 ? (
            <p className="text-xs text-slate-500 leading-relaxed">No agent results yet. Press <b className="text-slate-300">Start Full Workflow</b> — results stream in here agent by agent, with source/provenance notes on every line.</p>
          ) : (
            <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
              {[...agentResults].reverse().map((r) => (
                <div key={r.agentId} className="border border-[#1c2740] rounded-sm px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-cyan-300 text-xs">{r.code}</span>
                    <span className="text-xs text-slate-100">{r.name}</span>
                    <span className="ml-auto"><StatusChip r={r} /></span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">{r.detail}</p>
                  <p className="text-[9px] font-mono text-slate-600 mt-1">{r.provenance}{r.completedAt ? ` · ${fmtDate(r.completedAt)}` : ""}</p>
                </div>
              ))}
            </div>
          )}
          <button onClick={() => setView("drafts")} className="btn-ghost px-4 py-2.5 text-[11px] mt-4">OPEN DRAFT STUDIO →</button>
        </div>

        <div className="panel p-5">
          <div className="text-[10px] font-mono tracking-[0.3em] text-amber-300/90 mb-3">OWNER APPROVAL QUEUE ({pending.length} PENDING)</div>
          <p className="text-[11px] text-slate-500 leading-relaxed mb-3">
            Replies, DMs, hiring replies, follow changes, sponsorship pitches, and invoice reminders prepared by agents wait here.
            Approving only marks an item ready — <b className="text-slate-300">you send it yourself</b>. Nothing leaves this app automatically.
          </p>
          {approvals.length === 0 ? (
            <p className="text-xs text-slate-500 leading-relaxed">Queue is empty. Run the full workflow (or Departments 2/4) and prepared actions will appear here for your decision.</p>
          ) : (
            <div className="space-y-3 max-h-[560px] overflow-y-auto pr-1">
              {approvals.map((a) => <ApprovalCard key={a.id} a={a} />)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
