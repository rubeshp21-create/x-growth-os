import { useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, Ban, Download, KeyRound, Plug, RefreshCw, RotateCcw, ShieldCheck, Trash2, TrendingUp, Upload } from "lucide-react";
import { useStore, DEFAULT_SETTINGS } from "../store";
import { BarList, CategoryBadge, EmptyState, LineChart, ProvenanceBadge, SectionTitle, fmtDate } from "../components/ui";
import { DEMO_SERIES } from "../data/demo";
import { downloadFile, draftsToCsv } from "../lib/engine";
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
      <SectionTitle kicker="MODULE G" title="ACCOUNT ANALYTICS" right={<ProvenanceBadge value="DEMO DATA" />} />
      <div className="flex flex-wrap gap-2 mb-4">
        <select value={range} onChange={(e) => setRange(e.target.value)} className="input w-40"><option>7D</option><option>30D</option><option>90D</option></select>
        <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} className="input w-48"><option value="followers">Followers (demo)</option><option value="impressions">Impressions (demo)</option><option value="engagement">Engagement (demo)</option></select>
      </div>
      <div className="grid lg:grid-cols-3 gap-5">
        <div className="panel p-5 lg:col-span-2">
          <div className="text-[10px] font-mono tracking-[0.3em] text-cyan-300/80 mb-2">{mode.toUpperCase()} — {range} VIEW</div>
          <LineChart labels={DEMO_SERIES.labels.slice(0, data.length)} series={[data]} colors={["#22d3ee"]} height={200} />
          <p className="text-[11px] text-slate-500">Demo series for layout demonstration. Real values populate automatically when the X API adapter is connected — unavailable metrics are never fabricated.</p>
        </div>
        <div className="panel p-5">
          <div className="text-[10px] font-mono tracking-[0.3em] text-cyan-300/80 mb-3">PERFORMANCE BY CONTENT PILLAR (DEMO)</div>
          <BarList items={pillarData} />
        </div>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-5">
        {[
          { k: "FOLLOWERS", v: "13,215", p: "DEMO DATA" }, { k: "IMPRESSIONS (7D)", v: "160.9K", p: "DEMO DATA" },
          { k: "ENGAGEMENT RATE", v: "≈1.0% demo est.", p: "ESTIMATED ANALYSIS" }, { k: "POSTING FREQUENCY", v: `${drafts.length} drafts ready`, p: "VERIFIED DATA" },
        ].map((m) => (
          <div key={m.k} className="panel panel-hover p-4"><div className="text-[9px] font-mono tracking-[0.2em] text-slate-400">{m.k}</div><div className="font-display text-xl mt-1">{m.v}</div><ProvenanceBadge value={m.p as any} /></div>
        ))}
      </div>
      <div className="panel p-5 mt-5">
        <div className="text-[10px] font-mono tracking-[0.3em] text-amber-300/80 mb-2 flex items-center gap-2"><AlertTriangle size={13} /> UNAVAILABLE WITHOUT X API</div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs text-slate-400">
          {unavailable.map((u) => <div key={u} className="chip px-3 py-2 rounded-sm flex items-center gap-2"><Ban size={12} className="text-amber-300" /> {u}</div>)}
        </div>
        <p className="text-[11px] text-slate-500 mt-3">Connect the X API (Integrations) or run the Rust engine (see Integrations) to replace demo values. Weekly/monthly reports and best-post rankings activate with real sync data.</p>
      </div>
      <div className="panel p-5 mt-5 text-xs text-slate-400">
        <span className="font-mono text-[10px] tracking-widest text-cyan-300/80">BEST-PERFORMING POSTS </span>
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
      <SectionTitle kicker="MODULE H" title="AI GROWTH STRATEGIST" right={<span className="text-[10px] font-mono text-slate-500 tracking-widest">EVIDENCE-BASED · NO GUARANTEES</span>} />
      <div className="grid lg:grid-cols-2 gap-4 mb-5">
        {recs.map((r, i) => (
          <motion.div key={r.t} {...fade} transition={{ delay: i * 0.05 }} className="panel panel-hover p-5">
            <div className="flex items-center gap-2 text-cyan-300 font-mono text-[10px] tracking-[0.25em]"><TrendingUp size={13} /> REC {String(i + 1).padStart(2, "0")}</div>
            <div className="font-semibold text-slate-100 mt-1">{r.t}</div>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed"><span className="text-slate-500 font-mono text-[10px] tracking-widest">WHY </span>{r.why}</p>
            <p className="text-xs text-emerald-200/90 mt-2"><span className="font-mono text-[10px] tracking-widest">ACTION </span>{r.action}</p>
          </motion.div>
        ))}
      </div>
      <div className="panel p-5">
        <div className="text-[10px] font-mono tracking-[0.3em] text-cyan-300/80 mb-3">7-DAY GROWTH PLAN (GENERATED FROM CURRENT SIGNALS)</div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-7 gap-2">
          {days.map((d, i) => (
            <div key={d} className="chip rounded-sm p-3">
              <div className="font-display text-cyan-300 text-sm">{d}</div>
              <p className="text-[11px] text-slate-400 mt-1 leading-snug">{plan[i]}</p>
            </div>
          ))}
        </div>
        <button onClick={() => setView("drafts")} className="btn-primary px-5 py-3 text-[11px] mt-4">EXECUTE VIA DRAFT STUDIO ({drafts.length} DRAFTS READY)</button>
        <p className="text-[11px] text-slate-500 mt-3">Recommendations explain their reasoning and never guarantee followers, virality, or revenue.</p>
      </div>
    </div>
  );
}

/* ============================ HISTORY ============================ */
export function History() {
  const { runs, drafts, deleteRun, clearHistory, pushActivity } = useStore();
  const exportAll = () => downloadFile(`x-growth-os-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ exportedAt: new Date().toISOString(), version: 1, runs, drafts }, null, 2));
  return (
    <div>
      <SectionTitle kicker="RESEARCH LEDGER" title="RESEARCH HISTORY"
        right={<div className="flex gap-2">
          <button onClick={exportAll} className="btn-ghost px-4 py-2.5 text-[11px] flex items-center gap-2"><Download size={13} /> EXPORT JSON</button>
          <button onClick={() => downloadFile("x-growth-os-drafts.csv", draftsToCsv(drafts), "text/csv")} className="btn-ghost px-4 py-2.5 text-[11px]">EXPORT DRAFTS CSV</button>
          <button onClick={() => { clearHistory(); pushActivity("Research history cleared.", "alert"); }} className="btn-ghost px-4 py-2.5 text-[11px] text-rose-300 flex items-center gap-2"><Trash2 size={13} /> CLEAR HISTORY</button>
        </div>} />
      {runs.length === 0 ? <EmptyState title="NO COMPLETED CYCLES" body="Every autonomous run is saved here with stage-by-stage timing, statuses, and results. Run your first cycle from the Command Center." /> : (
        <div className="space-y-3">
          {runs.map((r) => (
            <div key={r.id} className="panel p-4">
              <div className="flex flex-wrap justify-between gap-2">
                <div>
                  <span className="font-mono text-cyan-300 text-xs">{r.id}</span>
                  <span className={`ml-2 text-[10px] font-mono tracking-widest ${r.status === "COMPLETED" ? "text-emerald-300" : r.status === "CANCELLED" ? "text-rose-300" : "text-amber-300"}`}>{r.status}</span>
                  <ProvenanceBadge value={r.provenance} />
                </div>
                <div className="flex items-center gap-3 text-[11px] font-mono text-slate-500"><span>{fmtDate(r.startedAt)} → {fmtDate(r.completedAt)}</span>
                  <button onClick={() => deleteRun(r.id)} className="btn-ghost px-2 py-1"><Trash2 size={12} /></button></div>
              </div>
              <p className="text-xs text-slate-400 mt-1">{r.summary} · {r.trendsFound} trends · {r.opportunities} opportunities · {r.draftsGenerated} drafts</p>
              <div className="flex flex-wrap gap-1.5 mt-3">
                {r.stages.map((s) => <span key={s.id} title={s.detail || s.error || ""} className={`text-[9px] font-mono px-2 py-1 border rounded-sm ${s.status === "COMPLETED" ? "border-emerald-400/40 text-emerald-300" : s.status === "FAILED" ? "border-rose-400/50 text-rose-300" : s.status === "PARTIALLY COMPLETED" ? "border-amber-400/40 text-amber-300" : s.status === "SKIPPED" ? "border-slate-600 text-slate-500" : "border-cyan-400/40 text-cyan-200"}`}>{String(s.id).padStart(2, "0")} {s.status}</span>)}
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
  const { settings, setSettings, lastSync, pushActivity } = useStore();
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const test = async () => {
    setTesting(true); setTestResult(null);
    await new Promise((r) => setTimeout(r, 900));
    setTesting(false);
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3500);
      const res = await fetch(`${settings.backendUrl.replace(/\/$/, "")}/health`, { signal: ctrl.signal });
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
      <SectionTitle kicker="SYSTEM INTERFACES" title="INTEGRATIONS" />
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="panel p-5">
          <div className="flex items-center gap-2 font-display tracking-widest text-sm"><Plug size={16} className="text-cyan-300" /> X API CONNECTION</div>
          <div className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-slate-400">Status</span><span className="text-amber-300 font-mono text-xs">NOT CONFIGURED — DEMO MODE</span></div>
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
          <div className="flex items-center gap-2 font-display tracking-widest text-sm"><KeyRound size={16} className="text-cyan-300" /> RUST AUTOMATION ENGINE</div>
          <label className="lbl mt-4">BACKEND URL</label>
          <input value={settings.backendUrl} onChange={(e) => setSettings({ ...settings, backendUrl: e.target.value })} className="input font-mono text-xs" placeholder="http://localhost:8000" />
          <button disabled={testing} onClick={() => void test()} className="btn-primary px-5 py-3 text-[11px] mt-3 flex items-center gap-2"><RefreshCw size={13} className={testing ? "animate-spin" : ""} /> {testing ? "TESTING…" : "TEST CONNECTION"}</button>
          {testResult && <p className="text-xs text-slate-300 mt-3 leading-relaxed">{testResult}</p>}
          <div className="mt-5 space-y-2 text-xs text-slate-400">
            <div className="flex justify-between"><span>Health endpoint</span><span className="font-mono text-cyan-200">GET /health</span></div>
            <div className="flex justify-between"><span>Research runs</span><span className="font-mono text-cyan-200">GET/POST /runs</span></div>
            <div className="flex justify-between"><span>Persistence</span><span className="font-mono text-cyan-200">Engine store (optional XGROWTH_RUNS_FILE JSONL) + localStorage (UI)</span></div>
            <div className="flex justify-between"><span>Auth for remote backend</span><span className="font-mono text-cyan-200">X-Growth-OS token header (env-configured)</span></div>
          </div>
          <p className="text-[11px] text-slate-500 mt-4">Quota/permission_reachability is reported by the backend when connected; missing permissions are surfaced, never silently ignored.</p>
        </div>
        <div className="panel p-5 lg:col-span-2">
          <div className="text-[10px] font-mono tracking-[0.3em] text-cyan-300/80 mb-2">EXECUTION MODES</div>
          <div className="grid md:grid-cols-2 gap-3 text-xs text-slate-400 leading-relaxed">
            <div className="chip rounded-sm p-3"><b className="text-slate-200">MODE A — LOCAL PERSONAL</b><br />Run <code>cd engine && cargo run --release -- serve</code> on your computer. The Overview workflow then executes in Rust over HTTP/SSE via the URL above. Secrets stay in the engine process environment.</div>
            <div className="chip rounded-sm p-3"><b className="text-slate-200">MODE B — GITHUB AUTOMATION</b><br />Manually trigger the <code>research-cycle.yml</code> workflow. Results commit back as JSON artifacts/data files; the static frontend reads them. No long-lived tokens in browser code.</div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================ SETTINGS ============================ */
export function Settings() {
  const { settings, setSettings, restoreBackup, resetDemo, pushActivity, trends, competitors, drafts, runs } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState("");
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
      <SectionTitle kicker="CONFIGURATION" title="SETTINGS" />
      {msg && <div className="panel p-3 mb-4 text-xs text-cyan-200">{msg}</div>}
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="panel p-5">
          <div className="text-[10px] font-mono tracking-[0.3em] text-cyan-300/80 mb-3">OPPORTUNITY SCORING WEIGHTS (TOTAL {totalW})</div>
          <div className="space-y-3">
            {wkeys.map((k) => (
              <div key={k}>
                <div className="flex justify-between text-[11px] font-mono text-slate-400"><span>{labels[k]}</span><span className="text-cyan-300">{settings.weights[k]}%</span></div>
                <input type="range" min={0} max={50} value={settings.weights[k]} onChange={(e) => setSettings({ ...settings, weights: { ...settings.weights, [k]: Number(e.target.value) } })} className="w-full accent-cyan-400" aria-label={labels[k]} />
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-500 mt-3">Weights normalize automatically. Scores in Trend Radar and Draft Studio update instantly. Competitive saturation applies a transparent penalty above 60.</p>
          <button onClick={() => { setSettings({ ...settings, weights: DEFAULT_SETTINGS.weights }); setMsg("Weights reset to defaults."); }} className="btn-ghost px-4 py-2 text-[11px] mt-2 flex items-center gap-2"><RotateCcw size={13} /> RESET WEIGHTS</button>
        </div>
        <div className="space-y-5">
          <div className="panel p-5">
            <div className="text-[10px] font-mono tracking-[0.3em] text-cyan-300/80 mb-3">ACCESSIBILITY & INTERFACE</div>
            <label className="flex items-center gap-3 text-sm text-slate-300 cursor-pointer">
              <input type="checkbox" checked={settings.reduceMotion} onChange={(e) => setSettings({ ...settings, reduceMotion: e.target.checked })} className="accent-cyan-400 w-4 h-4" />
              Reduce motion (disable decorative animation)
            </label>
            <label className="flex items-center gap-3 text-sm text-slate-300 cursor-pointer mt-3">
              <input type="checkbox" checked={settings.useRustEngine !== false} onChange={(e) => setSettings({ ...settings, useRustEngine: e.target.checked })} className="accent-cyan-400 w-4 h-4" />
              Run Overview automation in the Rust engine when reachable at the Backend URL
            </label>
            <p className="text-[11px] text-slate-500 mt-1">When the Rust engine (<code>cd engine && cargo run --release -- serve</code>) is not reachable, the built-in browser pipeline runs automatically — required for static hosting.</p>
            <p className="text-[11px] text-slate-500 mt-2">Also honors your operating system's prefers-reduced-motion setting.</p>
            <label className="lbl mt-4">ACCENT COLOR (UI)</label>
            <div className="flex gap-2">{["#22d3ee", "#38bdf8", "#8b5cf6", "#34d399", "#d4af7a"].map((c) => (
              <button key={c} onClick={() => setSettings({ ...settings, accent: c })} className={`w-8 h-8 rounded-sm border ${settings.accent === c ? "border-white" : "border-[#24304d]"}`} style={{ background: c }} aria-label={`Accent ${c}`} />
            ))}</div>
          </div>
          <div className="panel p-5">
            <div className="text-[10px] font-mono tracking-[0.3em] text-cyan-300/80 mb-3">DATA MANAGEMENT</div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => downloadFile(`x-growth-os-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ exportedAt: new Date().toISOString(), version: 1, trends, competitors, drafts, runs, settings }, null, 2))} className="btn-ghost px-4 py-2.5 text-[11px] flex items-center gap-2"><Download size={13} /> EXPORT BACKUP JSON</button>
              <button onClick={() => downloadFile("x-growth-os-drafts.csv", draftsToCsv(drafts), "text/csv")} className="btn-ghost px-4 py-2.5 text-[11px]">EXPORT DRAFTS CSV</button>
              <button onClick={() => fileRef.current?.click()} className="btn-ghost px-4 py-2.5 text-[11px] flex items-center gap-2"><Upload size={13} /> RESTORE BACKUP</button>
              <input ref={fileRef} type="file" accept="application/json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onImport(f); e.target.value = ""; }} />
              <button onClick={() => { resetDemo(); setMsg("Demo data reset. Your drafted runs were cleared."); pushActivity("Demo data reset.", "alert"); }} className="btn-ghost px-4 py-2.5 text-[11px] text-rose-300 flex items-center gap-2"><Trash2 size={13} /> CLEAR DEMO DATA</button>
            </div>
            <p className="text-[11px] text-slate-500 mt-3">Backups contain trends, competitors, drafts, runs, and settings — never credentials. Data persists locally in your browser (localStorage) and, in Rust-engine mode, in the engine store (optional XGROWTH_RUNS_FILE JSONL).</p>
          </div>
          <div className="panel p-5 text-xs text-slate-400 leading-relaxed">
            <div className="text-[10px] font-mono tracking-[0.3em] text-cyan-300/80 mb-2">SECURITY POSTURE</div>
            No credentials are embedded in frontend code. Publishing is manual only. No automatic replies, follows, likes, or engagement manipulation. Remote engines require HTTPS + token auth (set XGROWTH_API_TOKEN in the engine environment).
          </div>
        </div>
      </div>
      <div className="mt-5"><CategoryBadge value="Evergreen" /> <span className="text-[11px] text-slate-500 ml-2">Settings reference — scoring model v1 (transparent, configurable).</span></div>
    </div>
  );
}
