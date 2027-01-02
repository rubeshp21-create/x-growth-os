import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, Ban, Database, Download, KeyRound, Lock, Plug, RefreshCw, RotateCcw, ShieldCheck, Trash2, TrendingUp, Upload } from "lucide-react";
import { useStore, DEFAULT_SETTINGS } from "../store";
import { BarList, CategoryBadge, EmptyState, LineChart, ProvenanceBadge, SectionTitle, fmtDate } from "../components/ui";
import { DEMO_SERIES } from "../data/demo";
import { downloadFile, draftsToCsv, scoreTrend } from "../lib/engine";
import { approvalsToCsv, jobsToCsv, runReportMarkdown, runsToCsv, trendsToCsv } from "../lib/exports";
import { buildBackup } from "../lib/backup";
import { fetchSchemaVersion, listMfaFactors, supabaseConfig, supabaseConfigError, testSupabaseConnection, type MfaFactor } from "../lib/supabase";
import { fetchIntegrations, fetchUsage, type IntegrationsStatus, type UsageSummary } from "../lib/rustAgents";
import { engineAuthHeaders } from "../lib/engineAuth";
import { runDiagnostics, type DiagRow, type DiagStatus } from "../lib/diagnostics";
import type { Weights } from "../types";

const fade = { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 } };

/* ============================ ANALYTICS ============================ */
export function Analytics() {
  const { drafts, settings } = useStore();
  const [range, setRange] = useState("7D");
  const [mode, setMode] = useState<"followers" | "impressions" | "engagement">("followers");
  const data = useMemo(() => {
    const n = range === "7D" ? 7 : range === "30D" ? 7 : 7;
    const scale = range === "30D" ? 4.3 : range === "90D" ? 12.5 : 1;
    const src = mode === "followers" ? DEMO_SERIES.followers : mode === "impressions" ? DEMO_SERIES.impressions : DEMO_SERIES.engagement;
    return src.slice(0, n).map((v) => Math.round(v * scale));
  }, [range, mode]);

  const unavailable = ["Profile visits", "Link clicks", "Follower growth by source", "Posting-time heatmap (needs API)"];
  const pillarData = useMemo(() => {
    const map = new Map<string, number>();
    drafts.forEach((d) => map.set(d.format, (map.get(d.format) || 0) + d.score.total));
    const base: [string, number][] = [["Educational", 1240], ["Industry Analysis", 980], ["Short Post", 860], ["Storytelling", 640], ["Question", 520]];
    const merged = new Map<string, number>(base);
    map.forEach((v, k) => merged.set(k, (merged.get(k) || 0) + v * 6));
    return [...merged.entries()].map(([label, value]) => ({ label, value }));
  }, [drafts]);

  return (
    <div>
      <SectionTitle kicker="Your account at a glance" title="Analytics" right={<ProvenanceBadge value="DEMO DATA" />} />
      <div className="flex flex-wrap gap-2 mb-4">
        <select value={range} onChange={(e) => setRange(e.target.value)} className="input w-40"><option>7D</option><option>30D</option><option>90D</option></select>
        <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} className="input w-48"><option value="followers">Followers (demo)</option><option value="impressions">Impressions (demo)</option><option value="engagement">Engagement (demo)</option></select>
      </div>
      <div className="grid lg:grid-cols-3 gap-5">
        <div className="panel p-5 lg:col-span-2">
          <div className="text-sm font-semibold text-white mb-2 capitalize">{mode} — {range}</div>
          <LineChart labels={DEMO_SERIES.labels.slice(0, data.length)} series={[data]} colors={["#22d3ee"]} height={200} />
          <p className="text-xs text-slate-500">Demo series for layout demonstration. Real values populate automatically when the X API adapter is connected — unavailable metrics are never fabricated.</p>
        </div>
        <div className="panel p-5">
          <div className="text-sm font-semibold text-white mb-3">Performance by pillar (demo)</div>
          <BarList items={pillarData} />
        </div>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-5">
        {[
          { k: "Followers", v: "13,215", p: "DEMO DATA" }, { k: "Impressions (7 days)", v: "160.9K", p: "DEMO DATA" },
          { k: "Engagement rate", v: "≈1.0% demo est.", p: "ESTIMATED ANALYSIS" }, { k: "Drafts ready", v: `${drafts.length} drafts`, p: "VERIFIED DATA" },
        ].map((m) => (
          <div key={m.k} className="panel panel-hover p-4"><div className="text-xs text-slate-400">{m.k}</div><div className="font-display text-xl mt-1">{m.v}</div><ProvenanceBadge value={m.p as any} /></div>
        ))}
      </div>
      <div className="panel p-5 mt-5">
        <div className="text-sm font-semibold text-amber-200 mb-2 flex items-center gap-2"><AlertTriangle size={13} /> Not available without the X API</div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs text-slate-400">
          {unavailable.map((u) => <div key={u} className="chip px-3 py-2 rounded-sm flex items-center gap-2"><Ban size={12} className="text-amber-300" /> {u}</div>)}
        </div>
        <p className="text-xs text-slate-500 mt-3">Connect the X API (Integrations) or run the Rust engine (see Integrations) to replace demo values. Weekly/monthly reports and best-post rankings activate with real sync data.</p>
      </div>
      <div className="panel p-5 mt-5 text-xs text-slate-400">
        <span className="font-semibold text-slate-200">Top draft: </span>
        {drafts.length ? `Top scored draft: “${drafts[0].text.slice(0, 90)}…” (${drafts[0].score.total}/100 opportunity score — a ranking signal, not a performance guarantee).` : "No drafts yet — run a cycle to generate ranked candidates."}
      </div>
    </div>
  );
}

/* ============================ GROWTH STRATEGY ============================ */
export function Strategy() {
  const { trends, competitors, drafts, settings, setView } = useStore();
  const recs = [
    { t: "Own the reliability narrative", why: `Velocity ${Math.max(...trends.map((x) => x.velocity))} on autonomous-agent topics concentrates on hype; competitors under-publish measured reliability evidence. Your ${settings.voice.pillars[0]} pillar fits the gap.`, action: "Publish one evidence-led breakdown per week using Draft Studio templates." },
    { t: "Answer unanswered audience questions", why: `${competitors.length} tracked profiles leave recurring questions unanswered in demo observations — question-format posts capture that demand.`, action: "Ship 2 question-led posts weekly and reply with specifics." },
    { t: "Differentiate with original experiments", why: "Competitor themes skew toward tool news and roundups; original small experiments are undersupplied and build durable credibility.", action: "Run one documented micro-experiment per week; publish numbers, not opinions." },
    { t: "Consistency over bursts", why: `Top demo competitor posts 9×/week with 88/100 consistency. A sustainable cadence of 5–7 posts/week beats sporadic bursts for audience retention.`, action: "Schedule from approved drafts Mon–Fri; keep weekends evergreen." },
    { t: "Convert attention into owned audience", why: "Creator-monetization trend records show practitioners moving followers to email/communities to reduce platform dependence.", action: "Add a soft owned-audience CTA to 1 in 5 posts; track profile-link clicks once API is connected." },
  ];
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const plan = [
    "Educational breakdown of top accelerating trend",
    "Question-led community post",
    "Contrarian opinion with evidence",
    "Storytelling / build-in-public update",
    "Industry analysis + discussion prompt",
    "Evergreen framework repost (refreshed)",
    "Weekly review: what performed, what to cut",
  ];
  return (
    <div>
      <SectionTitle kicker="Ideas based on your signals" title="Growth strategy" right={<span className="text-xs text-slate-500">Ideas to test — no guarantees</span>} />
      <div className="grid lg:grid-cols-2 gap-4 mb-5">
        {recs.map((r, i) => (
          <motion.div key={r.t} {...fade} transition={{ delay: i * 0.05 }} className="panel panel-hover p-5">
            <div className="flex items-center gap-2 text-xs text-cyan-300"><TrendingUp size={13} /> Recommendation {i + 1}</div>
            <div className="font-semibold text-slate-100 mt-1">{r.t}</div>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed"><span className="text-slate-400 font-semibold">Why: </span>{r.why}</p>
            <p className="text-xs text-emerald-200/90 mt-2"><span className="font-semibold">Action: </span>{r.action}</p>
          </motion.div>
        ))}
      </div>
      <div className="panel p-5">
        <div className="text-sm font-semibold text-white mb-3">Your next 7 days</div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-7 gap-2">
          {days.map((d, i) => (
            <div key={d} className="chip rounded-sm p-3">
              <div className="font-display text-cyan-300 text-sm">{d}</div>
              <p className="text-xs text-slate-400 mt-1 leading-snug">{plan[i]}</p>
            </div>
          ))}
        </div>
        <button onClick={() => setView("drafts")} className="btn-primary px-5 py-3 text-sm mt-4">Open Draft Studio ({drafts.length} drafts ready)</button>
        <p className="text-xs text-slate-500 mt-3">Recommendations explain their reasoning and never guarantee followers, virality, or revenue.</p>
      </div>
    </div>
  );
}

/* ============================ HISTORY ============================ */
export function History() {
  const { runs, drafts, deleteRun, clearHistory, pushActivity, trends, competitors, settings, approvals, agentJobs } = useStore();
  const exportAll = () => downloadFile(`x-growth-os-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(buildBackup({ trends, competitors, drafts, runs, approvals, agentJobs, settings }), null, 2));
  return (
    <div>
      <SectionTitle kicker="Every run, saved" title="Research history" />
      <div className="panel p-4 mb-5 flex flex-wrap gap-2">
        <button onClick={exportAll} className="btn-primary px-4 py-2.5 text-xs flex items-center gap-2"><Download size={13} /> Export backup JSON</button>
        <button onClick={() => downloadFile("x-growth-os-drafts.csv", draftsToCsv(drafts), "text/csv")} className="btn-ghost px-4 py-2.5 text-xs">Drafts CSV</button>
        <button onClick={() => downloadFile("x-growth-os-trends-scored.csv", trendsToCsv(trends, (t) => scoreTrend(t, settings.weights)), "text/csv")} className="btn-ghost px-4 py-2.5 text-xs">Trends CSV (scored)</button>
        <button onClick={() => downloadFile("x-growth-os-runs.csv", runsToCsv(runs), "text/csv")} className="btn-ghost px-4 py-2.5 text-xs">Runs CSV</button>
        <button onClick={() => downloadFile("x-growth-os-agent-jobs.csv", jobsToCsv(agentJobs), "text/csv")} className="btn-ghost px-4 py-2.5 text-xs">Agent jobs CSV</button>
        <button onClick={() => downloadFile("x-growth-os-approvals.csv", approvalsToCsv(approvals), "text/csv")} className="btn-ghost px-4 py-2.5 text-xs">Approvals CSV</button>
        <button disabled={runs.length === 0} title={runs.length === 0 ? "Run a research cycle first" : "Markdown report for the latest run"} onClick={() => { const latest = [...runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0]; downloadFile(`x-growth-os-run-report-${latest.id}.md`, runReportMarkdown(latest, drafts.filter((d) => d.runId === latest.id)), "text/markdown"); }} className="btn-ghost px-4 py-2.5 text-xs disabled:opacity-40">Run report (.md)</button>
        <button onClick={() => { clearHistory(); pushActivity("Research history cleared.", "alert"); }} className="btn-ghost px-4 py-2.5 text-xs text-rose-300 flex items-center gap-2 ml-auto"><Trash2 size={13} /> Clear history</button>
      </div>
      {runs.length === 0 ? <EmptyState title="No runs yet" body="Every research run is saved here with stage-by-stage timing, statuses, and results. Run your first cycle from Overview." /> : (
        <div className="space-y-3">
          {runs.map((r) => (
            <div key={r.id} className="panel p-4">
              <div className="flex flex-wrap justify-between gap-2">
                <div>
                  <span className="font-mono text-cyan-300 text-xs">{r.id}</span>
                  <span className={`ml-2 text-xs font-semibold capitalize ${r.status === "COMPLETED" ? "text-emerald-300" : r.status === "CANCELLED" ? "text-rose-300" : "text-amber-300"}`}>{r.status}</span>
                  <ProvenanceBadge value={r.provenance} />
                </div>
                <div className="flex items-center gap-3 text-xs text-slate-500"><span>{fmtDate(r.startedAt)} → {fmtDate(r.completedAt)}</span>
                  <button onClick={() => deleteRun(r.id)} className="btn-ghost px-2 py-1"><Trash2 size={12} /></button></div>
              </div>
              <p className="text-xs text-slate-400 mt-1">{r.summary} · {r.trendsFound} trends · {r.opportunities} opportunities · {r.draftsGenerated} drafts</p>
              <div className="flex flex-wrap gap-1.5 mt-3">
                {r.stages.map((s) => <span key={s.id} title={s.detail || s.error || ""} className={`text-[10px] px-2 py-1 border rounded-full capitalize ${s.status === "COMPLETED" ? "border-emerald-400/40 text-emerald-300" : s.status === "FAILED" ? "border-rose-400/50 text-rose-300" : s.status === "PARTIALLY COMPLETED" ? "border-amber-400/40 text-amber-300" : s.status === "SKIPPED" ? "border-slate-600 text-slate-500" : "border-cyan-400/40 text-cyan-200"}`}>{String(s.id).padStart(2, "0")} {s.status}</span>)}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ============================ INTEGRATIONS ============================ */
export function Integrations() {
  const { settings, setSettings, lastSync, pushActivity, session, syncStatus, syncNow } = useStore();
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [sbResult, setSbResult] = useState<string | null>(null);
  const [integ, setInteg] = useState<IntegrationsStatus | null>(null);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const refreshApis = async () => {
    const accessToken = session?.mode === "supabase" ? session.accessToken : undefined;
    const [i, u] = await Promise.all([
      fetchIntegrations(settings.backendUrl, settings.engineToken, accessToken),
      fetchUsage(settings.backendUrl, settings.engineToken, accessToken),
    ]);
    setInteg(i); setUsage(u);
  };
  useEffect(() => { void refreshApis(); }, []);
  const testSupabase = async () => {
    const cfg = supabaseConfig(settings);
    if (!cfg) {
      setSbResult(supabaseConfigError(settings) || "Supabase configuration is invalid.");
      return;
    }
    setSbResult("Testing Supabase connection…");
    try {
      const ok = await testSupabaseConnection(cfg);
      setSbResult(ok ? "Supabase reachable — URL and anon key accepted. " + (session?.mode === "supabase" ? "You are signed in; data syncs under your owner account (RLS)." : "Now sign in with your owner username + password to enable sync.")
        : "Supabase responded but rejected the configuration. Re-copy the Project URL and anon key from Project Settings → API.");
    } catch {
      setSbResult("Supabase not reachable from this browser/device right now. Check the URL and your connection — the app keeps working locally (offline cache).");
    }
  };
  const test = async () => {
    setTesting(true); setTestResult(null);
    await new Promise((r) => setTimeout(r, 900));
    setTesting(false);
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3500);
      const res = await fetch(`${settings.backendUrl.replace(/\/$/, "")}/health`, { headers: engineAuthHeaders(settings.engineToken), signal: ctrl.signal });
      clearTimeout(t);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      setTestResult(j?.engine === "rust" ? `Rust engine reachable (version ${j.version || "?"}). The Overview automation workflow will run in Rust.` : `Backend reachable at that URL, but it did not identify as the Rust engine (engine=${j?.engine ?? "unknown"}). Start it with: cd engine && cargo run --release -- serve`);
      pushActivity("Backend health check succeeded.", "success");
    } catch {
      setTestResult("Rust engine not reachable at that URL (expected in pure demo/static mode). Start it locally (MODE A): cd engine && cargo run --release -- serve — or use GitHub Actions (MODE B). The app remains fully functional in demo mode.");
      pushActivity("Backend health check failed — demo mode continues.", "alert");
    }
  };
  return (
    <div>
      <SectionTitle kicker="Connections" title="Integrations" />
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="panel p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-white"><Plug size={16} className="text-cyan-300" /> X API</div>
          <div className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-slate-400">Status</span><span className={`font-mono text-xs ${integ?.xApi.configured ? "text-emerald-300" : "text-amber-300"}`}>{integ ? (integ.xApi.configured ? "Configured — live via official X API" : "Not configured — demo mode") : "Engine status unknown (not reachable)"}</span></div>
            <div className="flex justify-between"><span className="text-slate-400">Last successful sync</span><span className="font-mono text-xs">{fmtDate(lastSync)}</span></div>
            <div className="flex justify-between"><span className="text-slate-400">Adapter</span><span className="font-mono text-xs text-cyan-200">Rust demo adapters → live sources (same engine interface)</span></div>
          </div>
          <div className="mt-4 p-3 border border-amber-400/30 bg-amber-400/5 text-xs text-amber-100/90 leading-relaxed flex gap-2">
            <ShieldCheck size={15} className="shrink-0 mt-0.5" />
            <span><b>Credentials never live in this frontend.</b> X API keys belong in backend environment variables (local <code>.env</code>) or GitHub Actions secrets. GitHub Pages is static hosting and cannot hold secrets securely — see README for MODE A / MODE B architecture.</span>
          </div>
          <ol className="text-xs text-slate-400 space-y-1.5 mt-4 list-decimal list-inside leading-relaxed">
            <li>Create a developer app at <a className="text-cyan-300 underline" href="https://developer.x.com" target="_blank" rel="noreferrer">developer.x.com</a> (free tier limits apply).</li>
            <li>Provide <code>X_BEARER_TOKEN</code> / OAuth tokens as environment variables to the Rust engine process locally (or GitHub Actions secrets). Never in frontend code.</li>
            <li>Run the Rust engine (MODE A: <code>cd engine && cargo run --release -- serve</code>) or add the same values as GitHub Actions secrets (MODE B).</li>
            <li>Implement the live source inside the Rust engine (adapters in <code>engine/src/</code>); the frontend needs no rebuild.</li>
          </ol>
        </div>
        <div className="panel p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-white"><KeyRound size={16} className="text-cyan-300" /> Research engine</div>
          <label className="lbl mt-4">Backend URL</label>
          <input value={settings.backendUrl} onChange={(e) => setSettings({ ...settings, backendUrl: e.target.value })} className="input font-mono text-xs" placeholder="http://localhost:8000" />
          <label className="lbl mt-4">Engine access token (optional)</label>
          <input type="password" autoComplete="off" value={settings.engineToken ?? ""} onChange={(e) => setSettings({ ...settings, engineToken: e.target.value })} className="input font-mono text-xs" placeholder="Only if the engine runs with XGROWTH_API_TOKEN set" />
          <p className="text-xs text-slate-500 mt-1">Device-only: kept in this tab session (including reloads), never synced or backed up. Required when the engine is exposed beyond loopback (LAN / remote). See docs/REMOTE_ENGINE.md.</p>
          <button disabled={testing} onClick={() => void test()} className="btn-primary px-5 py-3 text-xs mt-3 flex items-center gap-2"><RefreshCw size={13} className={testing ? "animate-spin" : ""} /> {testing ? "Testing…" : "Test connection"}</button>
          {testResult && <p className="text-xs text-slate-300 mt-3 leading-relaxed">{testResult}</p>}
          <div className="mt-5 space-y-2 text-xs text-slate-400">
            <div className="flex justify-between"><span>Health endpoint</span><span className="font-mono text-cyan-200">GET /health</span></div>
            <div className="flex justify-between"><span>Research runs</span><span className="font-mono text-cyan-200">GET/POST /runs</span></div>
            <div className="flex justify-between"><span>Persistence</span><span className="font-mono text-cyan-200">Engine store (optional XGROWTH_RUNS_FILE JSONL) + localStorage (UI)</span></div>
            <div className="flex justify-between"><span>Auth for remote backend</span><span className="font-mono text-cyan-200">X-Growth-OS token header (env-configured)</span></div>
          </div>
          <p className="text-xs text-slate-500 mt-4">Quota/permission_reachability is reported by the backend when connected; missing permissions are surfaced, never silently ignored.</p>
        </div>
        <div className="panel p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-white"><Database size={16} className="text-cyan-300" /> Supabase — sign-in and sync</div>
          <div className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-slate-400">Status</span><span className={`font-mono text-xs ${supabaseConfig(settings) ? "text-emerald-300" : "text-amber-300"}`}>{supabaseConfig(settings) ? (session?.mode === "supabase" ? `Signed in · sync ${syncStatus}` : "Configured — sign-in required") : "Not configured"}</span></div>
            <div className="flex justify-between"><span className="text-slate-400">Auth</span><span className="font-mono text-xs text-cyan-200">Supabase Auth · username → owner email</span></div>
            <div className="flex justify-between"><span className="text-slate-400">Database</span><span className="font-mono text-xs text-cyan-200">Postgres · owner-only RLS · migrations in supabase/</span></div>
            <div className="flex justify-between"><span className="text-slate-400">Sync</span><span className="font-mono text-xs text-cyan-200">Drafts now · more tables in later phases</span></div>
          </div>
          <div className="flex flex-wrap gap-2 mt-4">
            <button onClick={() => void testSupabase()} className="btn-primary px-5 py-3 text-xs flex items-center gap-2"><RefreshCw size={13} /> Test Supabase</button>
            <button onClick={async () => { const r = await syncNow(); setSbResult(r.ok ? `Sync complete — pushed ${r.pushed}, pulled ${r.pulled}, ${r.merged} drafts total.` : `Sync unavailable: ${r.error || "sign in with Supabase first."}`); }} className="btn-ghost px-5 py-3 text-xs">Sync now</button>
          </div>
          {sbResult && <p className="text-xs text-slate-300 mt-3 leading-relaxed">{sbResult}</p>}
          <p className="text-xs text-slate-500 mt-4 leading-relaxed">Only the publishable anon key ever reaches this frontend; Row Level Security in PostgreSQL enforces owner-only access on every table. Passwords are verified by Supabase Auth over HTTPS and are never stored by the app. Setup steps: <span className="font-mono text-slate-300">supabase/README.md</span>.</p>
        </div>
        <div className="panel p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-white"><Database size={16} className="text-cyan-300" /> API usage and spending caps</div>
          <div className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-slate-400">Today</span><span className="font-mono text-xs text-slate-200">${usage ? usage.todayUsd.toFixed(4) : "—"}{usage && usage.dailyCapUsd > 0 ? ` / $${usage.dailyCapUsd} cap` : ""}</span></div>
            <div className="flex justify-between"><span className="text-slate-400">This month</span><span className="font-mono text-xs text-slate-200">${usage ? usage.monthUsd.toFixed(4) : "—"}{usage && usage.monthlyCapUsd > 0 ? ` / $${usage.monthlyCapUsd} cap` : ""}</span></div>
            <div className="flex justify-between"><span className="text-slate-400">Paid calls recorded</span><span className="font-mono text-xs text-cyan-200">{usage ? usage.entries : "—"}</span></div>
            <div className="flex justify-between"><span className="text-slate-400">RSS feeds (effective)</span><span className="font-mono text-xs text-cyan-200">{integ ? `${integ.rss.effectiveFeeds}${integ.rss.configured ? " (custom)" : " (defaults)"}` : "—"}</span></div>
            <div className="flex justify-between"><span className="text-slate-400">AI provider</span><span className="font-mono text-xs text-cyan-200">{integ ? (integ.ai.configured ? `configured (${integ.ai.model || "model"})` : "not configured — deterministic fallback") : "—"}</span></div>
          </div>
          {usage && usage.byProvider.length > 0 && (
            <div className="mt-3 space-y-1">
              {usage.byProvider.map((b) => (
                <div key={b.provider} className="flex justify-between text-xs font-mono text-slate-400"><span>{b.provider} · {b.calls} calls · {b.units} units</span><span className="text-slate-200">${b.costUsd.toFixed(4)}</span></div>
              ))}
            </div>
          )}
          {usage && (usage.cappedToday || usage.cappedMonth) && (
            <div className="mt-3 p-3 border border-rose-400/40 bg-rose-500/10 text-xs text-rose-200 leading-relaxed">Spend cap reached — the engine now skips paid API calls and falls back to demo/deterministic data automatically.</div>
          )}
          {!usage && <p className="text-xs text-slate-500 mt-3">Usage is reported by the Rust engine. Start it locally (MODE A) to see live numbers; demo/static mode records $0.</p>}
          <button onClick={() => void refreshApis()} className="btn-ghost px-4 py-2.5 text-xs mt-4 flex items-center gap-2"><RefreshCw size={12} /> Refresh status</button>
          <p className="text-xs text-slate-500 mt-3 leading-relaxed">Caps set in Settings are sent with agent runs and enforced by the engine before any paid request (X post reads $0.005 · user reads $0.010). Env <span className="font-mono text-slate-300">XGROWTH_DAILY_SPEND_USD / XGROWTH_MONTHLY_SPEND_USD</span> can set a hard ceiling. Tokens never leave the engine process.</p>
        </div>
        <div className="panel p-5 lg:col-span-2">
          <div className="text-sm font-semibold text-white mb-2">Two ways to run the engine</div>
          <div className="grid md:grid-cols-2 gap-3 text-xs text-slate-400 leading-relaxed">
            <div className="chip rounded-sm p-3"><b className="text-slate-200">On your computer</b><br />Run <code>cd engine && cargo run --release -- serve</code> on your computer. The Overview workflow then executes in Rust over HTTP/SSE via the URL above. Secrets stay in the engine process environment.</div>
            <div className="chip rounded-sm p-3"><b className="text-slate-200">Via GitHub Actions</b><br />Manually trigger the <code>research-cycle.yml</code> workflow. Results commit back as JSON artifacts/data files; the static frontend reads them. No long-lived tokens in browser code.</div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================ SETTINGS ============================ */
export function Settings() {
  const { settings, setSettings, restoreBackup, resetDemo, pushActivity, trends, competitors, drafts, runs, session, syncStatus, syncNow, setLocalCredentials, clearLocalCredentials, approvals, agentJobs, enrollMfa, unenrollMfa } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState("");
  const [sbMsg, setSbMsg] = useState("");
  const [dbSchema, setDbSchema] = useState<{ version: number; name: string } | null>(null);
  const [mfaFactors, setMfaFactors] = useState<MfaFactor[]>([]);
  const [mfaMsg, setMfaMsg] = useState("");
  const [diagRows, setDiagRows] = useState<DiagRow[] | null>(null);
  const [diagRunning, setDiagRunning] = useState(false);
  const runDiag = async () => {
    setDiagRunning(true);
    try {
      setDiagRows(await runDiagnostics(settings, { accessToken: session?.mode === "supabase" ? session.accessToken : undefined }));
    } finally {
      setDiagRunning(false);
    }
  };
  const [schedMsg, setSchedMsg] = useState("");
  const refreshSchedule = async () => {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3500);
      const res = await fetch(`${settings.backendUrl.replace(/\/$/, "")}/schedule`, { headers: engineAuthHeaders(settings.engineToken), signal: ctrl.signal });
      clearTimeout(t);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      setSchedMsg(j.supported ? (j.registered ? `Registered — next run: ${j.nextRunAt ?? "scheduled by the OS"}. ${j.detail ?? ""}` : "Not registered yet — run the command below on your PC (the engine host) to enable scheduled runs.") : "Automatic scheduling is Windows-only (Task Scheduler). On this engine platform use crontab — see docs/SCHEDULING.md.");
    } catch {
      setSchedMsg("Engine not reachable — start it locally to see scheduling status. (Scheduling is configured on the engine host via its CLI; the browser never changes OS schedules.)");
    }
  };
  useEffect(() => { void refreshSchedule(); }, []);
  const diagChip = (st: DiagStatus) =>
    st === "ok" ? "border-emerald-400/40 text-emerald-300" : st === "warn" ? "border-amber-400/40 text-amber-300" : st === "fail" ? "border-rose-400/40 text-rose-300" : "border-slate-500/40 text-slate-400";
  useEffect(() => {
    const cfg = supabaseConfig(settings);
    if (cfg && session?.mode === "supabase" && session.accessToken) {
      void fetchSchemaVersion(cfg, session.accessToken).then(setDbSchema);
      if (session.assuranceLevel === "aal2" && session.mfaVerified === true) {
        void listMfaFactors(cfg, session.accessToken).then(setMfaFactors).catch(() => setMfaFactors([]));
      }
    } else {
      setDbSchema(null);
      setMfaFactors([]);
    }
  }, [session, settings.supabaseUrl, settings.supabaseAnonKey]);
  const [localUser, setLocalUser] = useState("");
  const [localPass, setLocalPass] = useState("");
  const wkeys: (keyof Weights)[] = ["trendRelevance", "audienceRelevance", "originality", "timeliness", "discussionPotential", "brandAlignment", "evidenceQuality"];
  const labels: Record<keyof Weights, string> = { trendRelevance: "TREND RELEVANCE", audienceRelevance: "AUDIENCE RELEVANCE", originality: "ORIGINALITY", timeliness: "TIMELINESS", discussionPotential: "DISCUSSION POTENTIAL", brandAlignment: "BRAND ALIGNMENT", evidenceQuality: "EVIDENCE QUALITY" };
  const totalW = Object.values(settings.weights).reduce((a, b) => a + b, 0);

  const onImport = async (f: File) => {
    try {
      const text = await f.text();
      const data = JSON.parse(text);
      const ok = restoreBackup(data);
      setMsg(ok ? "Backup restored successfully." : "Invalid backup file.");
      pushActivity(ok ? "Backup restored from file." : "Backup restore failed: invalid file.", ok ? "success" : "alert");
    } catch { setMsg("Could not parse that file as JSON."); }
  };

  return (
    <div>
      <SectionTitle kicker="Make it yours" title="Settings" />
      {msg && <div className="panel p-3 mb-4 text-xs text-cyan-200">{msg}</div>}
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="panel p-5">
          <div className="text-sm font-semibold text-white mb-3">Scoring weights (total {totalW})</div>
          <div className="space-y-3">
            {wkeys.map((k) => (
              <div key={k}>
                <div className="flex justify-between text-xs font-mono text-slate-400"><span>{labels[k]}</span><span className="text-cyan-300">{settings.weights[k]}%</span></div>
                <input type="range" min={0} max={50} value={settings.weights[k]} onChange={(e) => setSettings({ ...settings, weights: { ...settings.weights, [k]: Number(e.target.value) } })} className="w-full accent-cyan-400" aria-label={labels[k]} />
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-500 mt-3">Weights normalize automatically. Scores in Trend Radar and Draft Studio update instantly. Competitive saturation applies a transparent penalty above 60.</p>
          <button onClick={() => { setSettings({ ...settings, weights: DEFAULT_SETTINGS.weights }); setMsg("Weights reset to defaults."); }} className="btn-ghost px-4 py-2 text-xs mt-2 flex items-center gap-2"><RotateCcw size={13} /> Reset weights</button>
        </div>
        <div className="space-y-5">
          <div className="panel p-5">
            <div className="text-sm font-semibold text-white mb-3">Accessibility and interface</div>
            <label className="flex items-center gap-3 text-sm text-slate-300 cursor-pointer">
              <input type="checkbox" checked={settings.reduceMotion} onChange={(e) => setSettings({ ...settings, reduceMotion: e.target.checked })} className="accent-cyan-400 w-4 h-4" />
              Reduce motion (disable decorative animation)
            </label>
            <label className="flex items-center gap-3 text-sm text-slate-300 cursor-pointer mt-3">
              <input type="checkbox" checked={settings.useRustEngine !== false} onChange={(e) => setSettings({ ...settings, useRustEngine: e.target.checked })} className="accent-cyan-400 w-4 h-4" />
              Run Overview automation in the Rust engine when reachable at the Backend URL
            </label>
            <p className="text-xs text-slate-500 mt-1">When the Rust engine (<code>cd engine && cargo run --release -- serve</code>) is not reachable, the built-in browser pipeline runs automatically — required for static hosting.</p>
            <p className="text-xs text-slate-500 mt-2">Also honors your operating system's prefers-reduced-motion setting.</p>
            <label className="lbl mt-4">ACCENT COLOR (UI)</label>
            <div className="flex gap-2">{["#22d3ee", "#38bdf8", "#8b5cf6", "#34d399", "#d4af7a"].map((c) => (
              <button key={c} onClick={() => setSettings({ ...settings, accent: c })} className={`w-8 h-8 rounded-sm border ${settings.accent === c ? "border-white" : "border-[#24304d]"}`} style={{ background: c }} aria-label={`Accent ${c}`} />
            ))}</div>
          </div>
          <div className="panel p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-white mb-1"><Database size={13} /> Sign-in and sync (Supabase)</div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Single-owner login (username + password, no registration) and the shared PC/Android database run on Supabase.
              Setup guide: <span className="font-mono text-cyan-200/90">supabase/README.md</span> in the repo. Values below are stored only in this browser — never committed and never included in backups.
              Status: <span className="font-mono text-slate-300">{supabaseConfig(settings) ? (session?.mode === "supabase" ? `SIGNED IN AS ${session.username.toUpperCase()} · SYNC: ${syncStatus.toUpperCase()}` : "Configured — sign-in required") : settings.localPasswordHash ? "LOCAL DEVICE GATE ACTIVE" : "NOT CONFIGURED — OPEN DEMO MODE"}</span>
            </p>
            <label className="lbl mt-4">SUPABASE PROJECT URL</label>
            <input value={settings.supabaseUrl || ""} onChange={(e) => setSettings({ ...settings, supabaseUrl: e.target.value })} className="input font-mono text-xs" placeholder="https://your-project.supabase.co" />
            <label className="lbl mt-3">SUPABASE ANON KEY (PUBLISHABLE — RLS PROTECTS YOUR DATA)</label>
            <input type="password" value={settings.supabaseAnonKey || ""} onChange={(e) => setSettings({ ...settings, supabaseAnonKey: e.target.value })} className="input font-mono text-xs" placeholder="eyJhbGciOi…" autoComplete="off" />
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="lbl mt-3">OWNER USERNAME</label>
                <input value={settings.ownerUsername || ""} onChange={(e) => setSettings({ ...settings, ownerUsername: e.target.value })} className="input text-xs" placeholder="owner" autoComplete="off" />
              </div>
              <div>
                <label className="lbl mt-3">OWNER EMAIL (SUPABASE AUTH USER)</label>
                <input value={settings.ownerEmail || ""} onChange={(e) => setSettings({ ...settings, ownerEmail: e.target.value })} className="input text-xs" placeholder="you@example.com" autoComplete="off" />
              </div>
            </div>
            <div className="flex flex-wrap gap-2 mt-4">
              <button onClick={async () => {
                const cfg = supabaseConfig(settings);
                if (!cfg) { setSbMsg("Supabase URL + anon key are not set yet."); return; }
                setSbMsg("Testing…");
                try { setSbMsg((await testSupabaseConnection(cfg)) ? "Supabase reachable — Project URL and anon key accepted. You can sign in and sync." : "Supabase responded but rejected the key/URL (check Project Settings → API values)."); }
                catch { setSbMsg("Could not reach Supabase from this device/browser. Check the URL and your connection."); }
              }} className="btn-ghost px-4 py-2.5 text-xs flex items-center gap-2"><RefreshCw size={12} /> Test Supabase connection</button>
              <button onClick={async () => {
                setSbMsg("Syncing drafts with Supabase…");
                const r = await syncNow();
                setSbMsg(r.ok ? `Sync complete — pushed ${r.pushed}, pulled ${r.pulled}, ${r.merged} drafts total.` : `Sync unavailable: ${r.error || "sign in with Supabase first."}`);
              }} className="btn-ghost px-4 py-2.5 text-xs flex items-center gap-2"><Database size={12} /> Sync now</button>
            </div>
            <label className="flex items-center gap-3 text-sm text-slate-300 cursor-pointer mt-4">
              <input type="checkbox" checked={settings.autoSync === true} onChange={(e) => setSettings({ ...settings, autoSync: e.target.checked })} className="accent-cyan-400 w-4 h-4" />
              Auto-sync drafts to Supabase after each completed intelligence cycle
            </label>
            {session?.mode === "supabase" && (
              <div className="mt-5 pt-4 border-t border-line/60">
                <div className="flex items-center gap-2 text-sm font-semibold text-white"><ShieldCheck size={12} /> TOTP MFA</div>
                <p className="text-xs text-slate-500 mt-2">
                  Status: <span className={session.assuranceLevel === "aal2" ? "text-emerald-300" : "text-amber-300"}>{session.assuranceLevel === "aal2" ? "AAL2 verified" : "AAL1 — verification required"}</span>
                </p>
                {mfaFactors.length > 0 ? (
                  <div className="mt-3 space-y-2">
                    {mfaFactors.map((factor) => (
                      <div key={factor.id} className="flex items-center justify-between gap-3 rounded-lg border border-line/60 px-3 py-2">
                        <span className="text-xs text-slate-300">{factor.friendly_name || "Authenticator app"} · {factor.status}</span>
                        {factor.status === "verified" && (
                          <button
                            onClick={async () => {
                              const result = await unenrollMfa(factor.id);
                              setMfaMsg(result.ok ? "TOTP factor removed. Sign out and sign in again to enroll a replacement." : result.error || "Could not remove MFA factor.");
                              if (result.ok) setMfaFactors((current) => current.filter((item) => item.id !== factor.id));
                            }}
                            className="btn-ghost px-3 py-1.5 text-[11px]"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-amber-200/80 mt-3">No verified TOTP factor exists. Sign out and sign in again; the login screen will start enrollment.</p>
                )}
                {mfaMsg && <p className="text-xs text-slate-300 mt-3">{mfaMsg}</p>}
              </div>
            )}
            <div className="mt-5 pt-4 border-t border-line/60">
              <div className="flex items-center gap-2 text-sm font-semibold text-white"><Lock size={12} /> Local device password</div>
              {settings.localPasswordHash ? (
                <div className="flex flex-wrap items-center gap-2 mt-3">
                  <span className="text-xs text-emerald-200 font-mono">Local password set for “{settings.localUsername}” (salted hash only).</span>
                  <button onClick={() => { clearLocalCredentials(); setSbMsg("Local device password removed."); }} className="btn-ghost px-3 py-2 text-xs text-rose-300">Remove</button>
                </div>
              ) : (
                <div className="grid sm:grid-cols-2 gap-3 mt-3">
                  <div>
                    <label className="lbl">LOCAL USERNAME</label>
                    <input value={localUser} onChange={(e) => setLocalUser(e.target.value)} className="input text-xs" placeholder="username" autoComplete="off" />
                  </div>
                  <div>
                    <label className="lbl">LOCAL PASSWORD (MIN 8 CHARS)</label>
                    <input type="password" value={localPass} onChange={(e) => setLocalPass(e.target.value)} className="input text-xs" placeholder="••••••••" autoComplete="new-password" />
                  </div>
                  <button disabled={localUser.trim().length < 2 || localPass.length < 8} onClick={async () => { await setLocalCredentials(localUser, localPass); setLocalPass(""); setSbMsg("Local device password saved. Sign out to see the lock screen; sign back in with these credentials."); }} className="btn-ghost px-4 py-2.5 text-xs flex items-center gap-2 justify-center disabled:opacity-40"><Lock size={12} /> Set local password</button>
                </div>
              )}
              <p className="text-xs text-slate-500 mt-2 leading-relaxed">The local gate locks this device only and cannot sync. Supabase (above) is the real account security.</p>
            </div>
            <div className="mt-5 pt-4 border-t border-line/60">
              <div className="text-sm font-semibold text-white">Spending limits (USD)</div>
              <div className="grid sm:grid-cols-2 gap-3 mt-3">
                <div>
                  <label className="lbl">DAILY LIMIT (0 = NO CAP)</label>
                  <input type="number" min={0} step="0.5" value={settings.dailySpendLimitUsd || 0} onChange={(e) => setSettings({ ...settings, dailySpendLimitUsd: Number(e.target.value) || 0 })} className="input font-mono text-xs" />
                </div>
                <div>
                  <label className="lbl">MONTHLY LIMIT (0 = NO CAP)</label>
                  <input type="number" min={0} step="1" value={settings.monthlySpendLimitUsd || 0} onChange={(e) => setSettings({ ...settings, monthlySpendLimitUsd: Number(e.target.value) || 0 })} className="input font-mono text-xs" />
                </div>
              </div>
              <p className="text-xs text-slate-500 mt-2">Sent with agent runs to the Rust engine, which enforces them before any paid API call (Phase 4). Env XGROWTH_DAILY_SPEND_USD / XGROWTH_MONTHLY_SPEND_USD can set a hard ceiling.</p>
            </div>
            {sbMsg && <p className="text-xs text-slate-300 mt-4 leading-relaxed">{sbMsg}</p>}
          </div>
          <div className="panel p-5">
            <div className="text-sm font-semibold text-white mb-3">Backup and data</div>
            <div className="flex justify-between text-xs mb-1"><span className="text-slate-400">Database schema version</span><span className="font-mono text-cyan-200">{dbSchema ? `v${dbSchema.version} (${dbSchema.name})` : session?.mode === "supabase" ? "unavailable — run migrations 0001+0002 in the Supabase SQL Editor" : "— sign in with Supabase to check"}</span></div>
            <p className="text-xs text-slate-500 leading-relaxed mb-3">Before applying any new <span className="font-mono text-slate-300">supabase/migrations/</span> file: export a backup below, run the SQL, then confirm the version above increments. Backups include drafts, trends, competitors, runs, approvals, agent jobs, and sanitized settings — never credentials. Rollback drill: <span className="font-mono text-slate-300">docs/BACKUP_RESTORE.md</span>.</p>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => downloadFile(`x-growth-os-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(buildBackup({ trends, competitors, drafts, runs, approvals, agentJobs, settings }), null, 2))} className="btn-ghost px-4 py-2.5 text-xs flex items-center gap-2"><Download size={13} /> Export backup JSON</button>
              <button onClick={() => downloadFile("x-growth-os-drafts.csv", draftsToCsv(drafts), "text/csv")} className="btn-ghost px-4 py-2.5 text-xs">Export drafts CSV</button>
              <button onClick={() => fileRef.current?.click()} className="btn-ghost px-4 py-2.5 text-xs flex items-center gap-2"><Upload size={13} /> Restore backup</button>
              <input ref={fileRef} type="file" accept="application/json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onImport(f); e.target.value = ""; }} />
              <button onClick={() => { resetDemo(); setMsg("Demo data reset. Your drafted runs were cleared."); pushActivity("Demo data reset.", "alert"); }} className="btn-ghost px-4 py-2.5 text-xs text-rose-300 flex items-center gap-2"><Trash2 size={13} /> Clear demo data</button>
            </div>
            <p className="text-xs text-slate-500 mt-3">Backups contain trends, competitors, drafts, runs, and settings — never credentials. Data persists locally in your browser (localStorage) and, in Rust-engine mode, in the engine store (optional XGROWTH_RUNS_FILE JSONL).</p>
          </div>
          <div className="panel p-5">
            <div className="flex items-center justify-between gap-3">
              <div className="text-sm font-semibold text-white">Connection diagnostics</div>
              <button onClick={() => void runDiag()} disabled={diagRunning} className="btn-ghost px-4 py-2 text-xs flex items-center gap-2"><RefreshCw size={13} className={diagRunning ? "animate-spin" : ""} /> {diagRunning ? "Running…" : "Run diagnostics"}</button>
            </div>
            <p className="text-xs text-slate-500 mt-2 leading-relaxed">Live, read-only checks of the Rust engine, engine token, X API / RSS / AI integrations (status is reported by the engine — credentials never enter this frontend and token values are never displayed), and Supabase including the database schema version.</p>
            {diagRows ? (
              <div className="mt-3 space-y-2">
                {diagRows.map((r) => (
                  <div key={r.id} className="flex items-start justify-between gap-3 text-xs">
                    <span className="text-slate-300 shrink-0">{r.label}</span>
                    <span className="text-right">
                      <span className={`font-mono text-[10px] px-2 py-0.5 rounded border ${diagChip(r.status)}`}>{r.status.toUpperCase()}</span>
                      <span className="text-slate-400 ml-2">{r.detail}</span>
                      {r.ms !== undefined && <span className="text-slate-600 ml-2 font-mono">{r.ms}ms</span>}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-600 mt-3">Not run yet this session. Results are not stored anywhere.</p>
            )}
          </div>
          <div className="panel p-5">
            <div className="flex items-center justify-between gap-3">
              <div className="text-sm font-semibold text-white">Scheduled research runs</div>
              <button onClick={() => void refreshSchedule()} className="btn-ghost px-4 py-2 text-xs flex items-center gap-2"><RefreshCw size={13} /> Refresh status</button>
            </div>
            <p className="text-xs text-slate-500 mt-2 leading-relaxed">One-shot pipeline runs on a schedule (Windows Task Scheduler via the engine CLI, or GitHub Actions cron). Scheduled runs only write a JSON snapshot — they never publish anything; approvals still wait for you. The snapshot lands in <span className="font-mono text-slate-300">%USERPROFILE%\.xgrowth-os\latest-research.json</span> and can be imported into a live engine (docs/SCHEDULING.md).</p>
            <div className="font-mono text-xs text-cyan-100/90 bg-[#070b15] border border-[#22304e] rounded-md px-3.5 py-3 mt-3 leading-relaxed">
              x-growth-os-engine schedule --daily 09:00<br />
              x-growth-os-engine schedule --weekly MON 09:00<br />
              x-growth-os-engine schedule --status / --remove
            </div>
            {schedMsg && <p className="text-xs text-slate-400 mt-3 leading-relaxed">{schedMsg}</p>}
          </div>
          <div className="panel p-5 text-xs text-slate-400 leading-relaxed">
            <div className="text-sm font-semibold text-white mb-2">Security</div>
            No credentials are embedded in frontend code. Publishing is manual only. No automatic replies, follows, likes, or engagement manipulation. Remote engines require HTTPS + token auth (set XGROWTH_API_TOKEN in the engine environment).
          </div>
        </div>
      </div>
      <div className="mt-5"><CategoryBadge value="Evergreen" /> <span className="text-xs text-slate-500 ml-2">Settings reference — scoring model v1 (transparent, configurable).</span></div>
    </div>
  );
}
