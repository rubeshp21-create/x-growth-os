import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle, Archive, Check, Copy, ExternalLink, FileText, PenLine, RefreshCw, Scissors,
  Search, Sparkles, Trash2, TrendingUp, Users, Wand2, X,
} from "lucide-react";
import { ProcessMap } from "../components/ProcessMap";
import { useStore } from "../store";
import { CategoryBadge, Counter, EmptyState, LineChart, Meter, ProvenanceBadge, SectionTitle, fmtDate } from "../components/ui";
import { DEMO_SERIES } from "../data/demo";
import { changeTone, charCount, downloadFile, expandDraft, generateDrafts, improveHook, scoreTrend, shortenDraft, toThread, uid } from "../lib/engine";
import type { Competitor, Draft } from "../types";

const fade = { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 } };

/* ============================ OVERVIEW ============================ */
export function Overview() {
  const { trends, competitors, drafts, runs, activity, initiate, running, setView, lastSync, settings } = useStore();
  const latest = runs[0];
  const pct = latest ? Math.round((latest.stages.filter((s) => s.status === "COMPLETED" || s.status === "PARTIALLY COMPLETED").length / 10) * 100) : 0;
  const approved = drafts.filter((d) => d.status === "approved").length;
  const highPotential = trends.filter((t) => scoreTrend(t, settings.weights).total >= 75).length;
  const stats = [
    { label: "TREND OPPORTUNITIES", value: trends.length, sub: `${highPotential} high-potential` },
    { label: "COMPETITORS ANALYZED", value: competitors.length, sub: "public-info profiles" },
    { label: "CONTENT IDEAS", value: trends.length * 3, sub: "across pillars" },
    { label: "DRAFTS GENERATED", value: drafts.length, sub: `${approved} approved` },
    { label: "RESEARCH RUNS", value: runs.length, sub: latest ? `last: ${fmtDate(latest.startedAt)}` : "none yet" },
  ];
  return (
    <div>
      <SectionTitle kicker="MODULE A" title="INTELLIGENCE COMMAND CENTER"
        right={<button disabled={running} onClick={() => void initiate()} className="btn-primary px-5 py-3 text-[11px] flex items-center gap-2"><Sparkles size={14} /> {running ? "CYCLE RUNNING…" : "INITIATE GROWTH INTELLIGENCE"}</button>} />

      <div className="panel panel-primary p-5 mb-5 scanline relative overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-[10px] font-mono tracking-[0.3em] text-cyan-300/80">RESEARCH CYCLE STATUS</div>
            <div className="font-display text-xl mt-1">{latest ? latest.status : "AWAITING FIRST CYCLE"} <span className="text-slate-500 text-sm">· {fmtDate(lastSync)}</span></div>
            <p className="text-xs text-slate-400 mt-1 max-w-lg">{latest ? latest.summary : "Press INITIATE GROWTH INTELLIGENCE to run trend discovery, competitor analysis, scoring, and draft generation in one orchestrated process."}</p>
          </div>
          <div className="text-right">
            <div className="font-display text-4xl text-cyan-300"><Counter value={pct} suffix="%" /></div>
            <div className="text-[10px] font-mono tracking-widest text-slate-500">COMPLETION</div>
          </div>
        </div>
        {latest?.stages?.length ? (
          <ProcessMap stages={latest.stages} compact />
        ) : (
          <div className="h-1.5 bg-[#141c30] mt-4 rounded-full overflow-hidden"><div className="h-full bg-gradient-to-r from-cyan-400 to-violet-500 transition-all duration-700" style={{ width: `${pct}%` }} /></div>
        )}
        <div className="mt-3 flex items-center gap-2 text-[11px] text-amber-300/90"><AlertTriangle size={13} /> Demo adapters active — metrics shown are clearly labeled DEMO DATA until X API / backend is connected.</div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-5">
        {stats.map((s, i) => (
          <motion.div key={s.label} {...fade} transition={{ delay: i * 0.05 }} className="panel panel-hover p-4">
            <div className="text-[9px] font-mono tracking-[0.2em] text-slate-400">{s.label}</div>
            <div className="font-display text-3xl mt-1 text-white"><Counter value={s.value} /></div>
            <div className="text-[11px] text-slate-500">{s.sub}</div>
          </motion.div>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-5">
        <div className="panel p-5 lg:col-span-2">
          <div className="text-[10px] font-mono tracking-[0.3em] text-cyan-300/80 mb-2">GROWTH SIGNAL (DEMO SERIES)</div>
          <LineChart labels={DEMO_SERIES.labels} series={[DEMO_SERIES.followers.map((v) => v / 100), DEMO_SERIES.impressions.map((v) => v / 1000)]} colors={["#22d3ee", "#8b5cf6"]} />
          <div className="text-[11px] text-slate-500 mt-1">Followers (÷100, cyan) vs impressions (÷1000, violet). DEMO DATA — replaced by real analytics when X API is connected.</div>
        </div>
        <div className="panel p-5">
          <div className="text-[10px] font-mono tracking-[0.3em] text-cyan-300/80 mb-3">LIVE ACTIVITY FEED</div>
          <div className="space-y-3 max-h-72 overflow-auto pr-1">
            {activity.slice(0, 14).map((a) => (
              <div key={a.id} className="flex gap-2 text-xs">
                <span className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${a.kind === "success" ? "bg-emerald-400" : a.kind === "alert" ? "bg-amber-400" : a.kind === "system" ? "bg-violet-400" : "bg-cyan-400"}`} />
                <div><div className="text-slate-300 leading-snug">{a.message}</div><div className="text-slate-600 font-mono text-[10px]">{fmtDate(a.time)}</div></div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-5 mt-5">
        <div className="panel p-5">
          <div className="text-[10px] font-mono tracking-[0.3em] text-cyan-300/80 mb-3">INTELLIGENCE ALERTS</div>
          {[
            { t: "Accelerating window", d: `${trends.filter((x) => x.category === "Accelerating").length} topics are accelerating — early, well-evidenced takes have an opening before saturation.` },
            { t: "Underserved question cluster", d: "Competitor profiles show recurring unanswered audience questions. Draft Studio includes question-format drafts." },
            { t: "Differentiation opening", d: "Competitors over-index on tool news; original experiments and benchmark evidence remain undersupplied." },
          ].map((a) => (
            <div key={a.t} className="border-l-2 border-cyan-400/50 pl-3 mb-3"><div className="text-sm text-slate-100">{a.t}</div><p className="text-xs text-slate-400">{a.d}</p></div>
          ))}
        </div>
        <div className="panel p-5">
          <div className="text-[10px] font-mono tracking-[0.3em] text-cyan-300/80 mb-3">RECOMMENDED NEXT ACTIONS</div>
          <div className="space-y-2">
            <button onClick={() => setView("drafts")} className="btn-ghost w-full px-4 py-3 text-[11px] text-left flex justify-between">REVIEW GENERATED DRAFTS <span className="text-cyan-300">{drafts.length}</span></button>
            <button onClick={() => setView("radar")} className="btn-ghost w-full px-4 py-3 text-[11px] text-left flex justify-between">OPEN TREND RADAR <span className="text-cyan-300">{trends.length} signals</span></button>
            <button onClick={() => setView("strategy")} className="btn-ghost w-full px-4 py-3 text-[11px] text-left flex justify-between">VIEW GROWTH STRATEGY <span className="text-cyan-300">7-day plan</span></button>
          </div>
          <p className="text-[11px] text-slate-500 mt-4">Nothing is ever published automatically. Drafts require your explicit approval and manual posting.</p>
        </div>
      </div>
    </div>
  );
}

/* ============================ TREND RADAR ============================ */
export function Radar() {
  const { trends, settings } = useStore();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [sort, setSort] = useState("score");
  const [openId, setOpenId] = useState<string | null>(null);
  const cats = ["All", "Breaking", "Emerging", "Accelerating", "Mainstream", "Declining", "Evergreen"];
  const list = useMemo(() => {
    let out = trends.filter((t) => (category === "All" || t.category === category) && (t.topic + t.keywords.join(" ")).toLowerCase().includes(query.toLowerCase()));
    out = [...out].sort((a, b) => sort === "score" ? scoreTrend(b, settings.weights).total - scoreTrend(a, settings.weights).total : b.velocity - a.velocity);
    return out;
  }, [trends, query, category, sort, settings.weights]);

  return (
    <div>
      <SectionTitle kicker="MODULE B" title="TREND RADAR" right={<ProvenanceBadge value="DEMO DATA" />} />
      <div className="flex flex-wrap gap-2 mb-4">
        <div className="relative flex-1 min-w-[220px]"><Search size={15} className="absolute left-3 top-3 text-slate-500" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search topics & keywords…" className="input pl-9" /></div>
        <select value={category} onChange={(e) => setCategory(e.target.value)} className="input w-44">{cats.map((c) => <option key={c}>{c}</option>)}</select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} className="input w-44"><option value="score">Sort: Opportunity score</option><option value="velocity">Sort: Velocity</option></select>
      </div>
      <p className="text-xs text-slate-500 mb-4">Opportunity scores use your configured weights (Settings). Velocity ≠ volume: velocity measures conversation acceleration, not raw mention counts. No statistics are invented for live sources — demo records are labeled.</p>
      <div className="space-y-3">
        {list.map((t) => {
          const s = scoreTrend(t, settings.weights);
          const open = openId === t.id;
          return (
            <div key={t.id} className="panel panel-hover p-4">
              <div className="flex flex-wrap justify-between gap-3">
                <div className="flex-1 min-w-[240px]">
                  <div className="flex flex-wrap gap-2 mb-1"><CategoryBadge value={t.category} /><ProvenanceBadge value={t.provenance} /></div>
                  <div className="font-semibold text-slate-100">{t.topic}</div>
                  <p className="text-sm text-slate-400 mt-1 leading-snug">{t.description}</p>
                  <div className="flex flex-wrap gap-1.5 mt-2">{t.keywords.map((k) => <span key={k} className="chip text-[10px] font-mono px-2 py-0.5 text-cyan-200/80 rounded-sm">{k}</span>)}</div>
                </div>
                <div className="text-center w-24 shrink-0">
                  <div className="font-display text-3xl text-cyan-300">{s.total}</div>
                  <div className="text-[9px] font-mono tracking-widest text-slate-500">OPPORTUNITY</div>
                  <button onClick={() => setOpenId(open ? null : t.id)} className="btn-ghost px-3 py-1.5 text-[10px] mt-2">{open ? "HIDE" : "BREAKDOWN"}</button>
                </div>
              </div>
              <div className="grid sm:grid-cols-3 gap-3 mt-3 text-[11px] font-mono text-slate-500">
                <span>VELOCITY {t.velocity} · MATURITY {t.maturity} · SATURATION {t.competition}</span>
                <span>SOURCE: {t.source} · {fmtDate(t.discoveredAt)}</span>
                <a href={t.sourceUrl} target="_blank" rel="noreferrer" className="text-cyan-300 inline-flex items-center gap-1 hover:underline">Original source <ExternalLink size={11} /></a>
              </div>
              {open && (
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-4 pt-4 border-t border-[#18223a]">
                  <Meter label="TREND RELEVANCE" value={s.trendRelevance} /><Meter label="AUDIENCE RELEVANCE" value={s.audienceRelevance} />
                  <Meter label="ORIGINALITY" value={s.originality} /><Meter label="TIMELINESS" value={s.timeliness} />
                  <Meter label="DISCUSSION POTENTIAL" value={s.discussionPotential} /><Meter label="BRAND ALIGNMENT" value={s.brandAlignment} />
                  <Meter label="EVIDENCE QUALITY" value={s.evidenceQuality} /><Meter label="COMPETITIVE SATURATION" value={s.competitiveSaturation} invert />
                </div>
              )}
            </div>
          );
        })}
        {list.length === 0 && <EmptyState title="NO SIGNALS MATCH" body="Adjust your search or category filter. When live sources are connected, new trend records will appear here with full attribution." />}
      </div>
    </div>
  );
}

/* ============================ COMPETITORS ============================ */
function parseHandle(input: string): { handle: string; url: string } {
  const trimmed = input.trim().replace(/^@/, "");
  if (trimmed.startsWith("http")) {
    try { const u = new URL(trimmed); return { handle: "@" + u.pathname.split("/").filter(Boolean)[0], url: trimmed }; } catch { /* fallthrough */ }
  }
  const handle = "@" + trimmed.split("/").filter(Boolean).pop();
  return { handle, url: `https://x.com/${handle.slice(1)}` };
}

export function Competitors() {
  const { competitors, addCompetitor, removeCompetitor, pushActivity } = useStore();
  const [input, setInput] = useState("");
  const [niche, setNiche] = useState("");
  const [error, setError] = useState("");

  const add = () => {
    if (!input.trim()) { setError("Enter an X username or profile URL."); return; }
    if (competitors.some((c) => c.handle.toLowerCase() === parseHandle(input).handle.toLowerCase())) { setError("That competitor is already being monitored."); return; }
    const { handle, url } = parseHandle(input);
    const c: Competitor = {
      id: uid("comp"), handle, name: `${handle.slice(1)} (tracked profile)`, url, niche: niche || "General",
      themes: ["industry news", "product updates", "opinion"], postsPerWeek: 7, dominantFormats: ["Short Post", "Industry Analysis"],
      style: "To be characterized after first live sync (demo profile)", engagementSignal: 55, consistency: 60,
      gaps: ["Analysis pending live data — run a sync after connecting X API or backend"],
      differentiation: ["Publish evidence-led breakdowns in underserved sub-topics"],
      provenance: "DEMO DATA", addedAt: new Date().toISOString(),
    };
    addCompetitor(c);
    setInput(""); setNiche(""); setError("");
    pushActivity(`Competitor ${handle} added to monitoring set.`, "info");
  };

  return (
    <div>
      <SectionTitle kicker="MODULE C" title="COMPETITOR INTELLIGENCE" right={<ProvenanceBadge value="DEMO DATA" />} />
      <div className="panel p-4 mb-5 flex flex-wrap gap-3 items-end">
        <div className="flex-1 min-w-[220px]"><label className="lbl">@USERNAME OR PROFILE URL</label><input value={input} onChange={(e) => setInput(e.target.value)} placeholder="@username or https://x.com/username" className="input" /></div>
        <div className="w-52"><label className="lbl">NICHE (OPTIONAL)</label><input value={niche} onChange={(e) => setNiche(e.target.value)} placeholder="e.g. AI education" className="input" /></div>
        <button onClick={add} className="btn-primary px-5 py-2.5 text-[11px]">ADD COMPETITOR</button>
        {error && <div className="w-full text-xs text-rose-300">{error}</div>}
        <p className="w-full text-[11px] text-slate-500">Public information only. We never access private data or copy competitors' original content — analysis identifies themes, formats, and gaps.</p>
      </div>

      {competitors.length > 1 && (
        <div className="panel p-4 mb-5 overflow-x-auto">
          <div className="text-[10px] font-mono tracking-[0.3em] text-cyan-300/80 mb-3">COMPARISON MATRIX</div>
          <table className="w-full text-xs min-w-[560px]">
            <thead><tr className="text-left text-slate-500 font-mono text-[10px] tracking-widest"><th className="pb-2">PROFILE</th><th>POSTS/WK</th><th>ENGAGEMENT SIGNAL</th><th>CONSISTENCY</th><th>DOMINANT FORMATS</th></tr></thead>
            <tbody>{competitors.map((c) => (
              <tr key={c.id} className="border-t border-[#18223a] text-slate-300">
                <td className="py-2 font-mono text-cyan-200">{c.handle}</td><td>{c.postsPerWeek}</td><td>{c.engagementSignal}/100</td><td>{c.consistency}/100</td><td>{c.dominantFormats.join(", ")}</td>
              </tr>))}</tbody>
          </table>
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-4">
        {competitors.map((c) => (
          <motion.div key={c.id} {...fade} className="panel panel-hover p-5">
            <div className="flex justify-between gap-3">
              <div>
                <div className="flex items-center gap-2"><span className="font-mono text-cyan-300">{c.handle}</span><ProvenanceBadge value={c.provenance} /></div>
                <div className="text-sm text-slate-200 mt-0.5">{c.name}</div>
                <div className="text-[11px] text-slate-500">{c.niche} · added {fmtDate(c.addedAt)}</div>
              </div>
              <div className="flex gap-2">
                <a href={c.url} target="_blank" rel="noreferrer" className="btn-ghost px-2.5 py-1.5 h-fit" title="Open profile"><ExternalLink size={13} /></a>
                <button onClick={() => removeCompetitor(c.id)} className="btn-ghost px-2.5 py-1.5 h-fit" title="Remove"><Trash2 size={13} /></button>
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-3 mt-4">
              <Meter label="ENGAGEMENT SIGNAL" value={c.engagementSignal} /><Meter label="CONSISTENCY" value={c.consistency} />
            </div>
            <div className="mt-4 space-y-2 text-xs">
              <div><span className="text-slate-500 font-mono text-[10px] tracking-widest">THEMES </span><span className="text-slate-300">{c.themes.join(" · ")}</span></div>
              <div><span className="text-slate-500 font-mono text-[10px] tracking-widest">STYLE </span><span className="text-slate-300">{c.style}</span></div>
              <div><span className="text-slate-500 font-mono text-[10px] tracking-widest">FORMATS </span><span className="text-slate-300">{c.dominantFormats.join(" · ")}</span></div>
              <div><div className="text-rose-300/90 font-mono text-[10px] tracking-widest mb-1">CONTENT GAPS</div>{c.gaps.map((g) => <div key={g} className="text-slate-400">— {g}</div>)}</div>
              <div><div className="text-emerald-300/90 font-mono text-[10px] tracking-widest mb-1">DIFFERENTIATION OPENINGS</div>{c.differentiation.map((d) => <div key={d} className="text-slate-300">— {d}</div>)}</div>
            </div>
          </motion.div>
        ))}
      </div>
      {competitors.length === 0 && <EmptyState title="NO COMPETITORS TRACKED" body="Add competitors by X username or profile URL to begin public competitor intelligence." />}
    </div>
  );
}

/* ============================ CONTENT INTELLIGENCE ============================ */
export function Content() {
  const { settings, setSettings, trends, upsertDraft, pushActivity, setView } = useStore();
  const v = settings.voice;
  const set = (patch: Partial<typeof v>) => setSettings({ ...settings, voice: { ...v, ...patch } });
  const [pillarInput, setPillarInput] = useState("");
  const generate = () => {
    const drafts = generateDrafts(trends, settings.voice, settings.weights, 6);
    drafts.forEach(upsertDraft);
    pushActivity(`${drafts.length} content concepts generated from your voice configuration.`, "success");
    setView("drafts");
  };
  return (
    <div>
      <SectionTitle kicker="MODULE D + E" title="AI CONTENT INTELLIGENCE ENGINE" />
      <div className="grid lg:grid-cols-3 gap-5">
        <div className="panel p-5 lg:col-span-2 space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div><label className="lbl">TONE</label><select value={v.tone} onChange={(e) => set({ tone: e.target.value })} className="input">{["Analytical", "Contrarian", "Educational", "Storytelling", "Direct"].map((t) => <option key={t}>{t}</option>)}</select></div>
            <div><label className="lbl">FORMALITY</label><select value={v.formality} onChange={(e) => set({ formality: e.target.value })} className="input">{["Professional", "Conversational", "Casual"].map((t) => <option key={t}>{t}</option>)}</select></div>
            <div><label className="lbl">PERSONALITY</label><input value={v.personality} onChange={(e) => set({ personality: e.target.value })} className="input" /></div>
            <div><label className="lbl">POST LENGTH</label><select value={v.length} onChange={(e) => set({ length: e.target.value as typeof v.length })} className="input">{["Concise", "Standard", "Detailed"].map((t) => <option key={t}>{t}</option>)}</select></div>
            <div><label className="lbl">TARGET AUDIENCE</label><input value={v.audience} onChange={(e) => set({ audience: e.target.value })} className="input" /></div>
            <div><label className="lbl">INDUSTRY</label><input value={v.industry} onChange={(e) => set({ industry: e.target.value })} className="input" /></div>
            <div className="sm:col-span-2"><label className="lbl">WRITING STYLE</label><input value={v.style} onChange={(e) => set({ style: e.target.value })} className="input" /></div>
          </div>
          <div>
            <label className="lbl">CONTENT PILLARS</label>
            <div className="flex flex-wrap gap-2 mb-2">
              {v.pillars.map((p) => <span key={p} className="chip px-2 py-1 text-xs flex items-center gap-1 rounded-sm">{p}<button onClick={() => set({ pillars: v.pillars.filter((x) => x !== p) })}><X size={12} /></button></span>)}
            </div>
            <div className="flex gap-2"><input value={pillarInput} onChange={(e) => setPillarInput(e.target.value)} placeholder="Add pillar…" className="input" /><button onClick={() => { if (pillarInput.trim()) { set({ pillars: [...v.pillars, pillarInput.trim()] }); setPillarInput(""); } }} className="btn-ghost px-4 text-xs shrink-0">ADD</button></div>
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            <button onClick={generate} className="btn-primary px-5 py-3 text-[11px] flex items-center gap-2"><Sparkles size={14} /> GENERATE ≥5 CONCEPTS</button>
            <button onClick={() => setView("drafts")} className="btn-ghost px-5 py-3 text-[11px]">OPEN DRAFT STUDIO</button>
          </div>
        </div>
        <div className="space-y-4">
          <div className="panel p-5">
            <div className="text-[10px] font-mono tracking-[0.3em] text-cyan-300/80 mb-2">VOICE SIGNATURE</div>
            <p className="text-sm text-slate-300 leading-relaxed">“{v.personality} · {v.tone} · {v.formality.toLowerCase()} formality — writing for {v.audience} in {v.industry}.”</p>
            <div className="mt-3 flex flex-wrap gap-1.5">{v.pillars.map((p) => <span key={p} className="chip text-[10px] font-mono px-2 py-0.5 text-cyan-200/80 rounded-sm">{p}</span>)}</div>
          </div>
          <div className="panel p-5">
            <div className="text-[10px] font-mono tracking-[0.3em] text-cyan-300/80 mb-2">ENGINE RULES</div>
            <ul className="text-xs text-slate-400 space-y-1.5">
              <li>• Strong hook + one clear central idea per post</li>
              <li>• No fake personal experiences or unsupported claims</li>
              <li>• No engagement bait, recycled competitor text, or hashtag stuffing</li>
              <li>• Every draft carries its opportunity-score breakdown</li>
            </ul>
          </div>
          <div className="panel p-5">
            <div className="text-[10px] font-mono tracking-[0.3em] text-cyan-300/80 mb-2">FORMATS SUPPORTED</div>
            <p className="text-xs text-slate-400">Short posts, educational, opinion, contrarian, storytelling, industry analysis, threads, question-led, personal-brand positioning, and timely commentary.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================ DRAFT STUDIO ============================ */
export function DraftStudio() {
  const { drafts, upsertDraft, removeDraft, pushActivity, initiate, running } = useStore();
  const [filter, setFilter] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [toast, setToast] = useState("");

  const visible = drafts.filter((d) => filter === "all" ? d.status !== "archived" : filter === "archived" ? d.status === "archived" : d.status === filter);
  const selected = drafts.find((d) => d.id === selectedId) || visible[0];
  const count = charCount(editText || selected?.text || "");
  const over = count > 280;

  const notify = (m: string) => { setToast(m); setTimeout(() => setToast(""), 2600); };
  const open = (d: Draft) => { setSelectedId(d.id); setEditText(d.text); };
  const save = (patch: Partial<Draft>) => { if (selected) upsertDraft({ ...selected, ...patch }); };

  const copy = async () => {
    try { await navigator.clipboard.writeText(editText || selected?.text || ""); notify("Copied to clipboard — paste into X when you're ready to post manually."); }
    catch { notify("Clipboard unavailable in this context — select the text and copy manually."); }
  };

  return (
    <div>
      <SectionTitle kicker="MODULE F" title="POST DRAFT STUDIO"
        right={<div className="flex gap-2"><button disabled={running} onClick={() => void initiate()} className="btn-ghost px-4 py-2.5 text-[11px] flex items-center gap-2"><RefreshCw size={13} /> NEW CYCLE</button>
        <button onClick={() => downloadFile("x-growth-os-drafts.csv", [ "id,format,status,score,text", ...drafts.map((d) => `${d.id},${d.format},${d.status},${d.score.total},"${d.text.replace(/"/g, '""')}"`)].join("\n"), "text/csv")} className="btn-ghost px-4 py-2.5 text-[11px]">EXPORT CSV</button></div>} />

      <div className="flex flex-wrap gap-2 mb-4">
        {[["all", "ALL"], ["draft", "DRAFTS"], ["approved", "APPROVED"], ["saved", "SAVED"], ["archived", "ARCHIVED"]].map(([k, label]) => (
          <button key={k} onClick={() => setFilter(k)} className={`px-3 py-1.5 text-[10px] font-mono tracking-widest border rounded-sm ${filter === k ? "border-cyan-400/60 text-cyan-200 bg-cyan-400/10" : "border-[#24304d] text-slate-400"}`}>{label}</button>
        ))}
      </div>

      {visible.length === 0 ? (
        <EmptyState title="NO DRAFTS YET" body="Run the autonomous intelligence cycle (or generate concepts in Content Intelligence) and ranked drafts will appear here for editing and approval." action={<button onClick={() => void initiate()} className="btn-primary px-5 py-3 text-[11px]">INITIATE GROWTH INTELLIGENCE</button>} />
      ) : (
        <div className="grid lg:grid-cols-5 gap-5">
          <div className="lg:col-span-2 space-y-2 max-h-[72vh] overflow-auto pr-1">
            {visible.map((d) => (
              <button key={d.id} onClick={() => open(d)} className={`w-full text-left panel p-3 ${selected?.id === d.id ? "border-cyan-400/60" : ""}`}>
                <div className="flex justify-between items-center gap-2">
                  <span className="text-[10px] font-mono tracking-widest text-cyan-300">{d.format.toUpperCase()}</span>
                  <span className="font-display text-cyan-200">{d.score.total}<span className="text-[9px] text-slate-500">/100</span></span>
                </div>
                <div className="text-xs text-slate-300 mt-1 line-clamp-2">{d.text}</div>
                <div className="flex gap-2 mt-1.5 text-[10px] font-mono text-slate-500"><span>{d.status.toUpperCase()}</span><span>{charCount(d.text)}/280</span><span>{fmtDate(d.createdAt)}</span></div>
              </button>
            ))}
          </div>

          {selected && (
            <div className="lg:col-span-3 panel p-5">
              <div className="flex flex-wrap justify-between gap-2 mb-3">
                <div className="flex gap-2 items-center"><CategoryBadge value={selected.category} /><ProvenanceBadge value={selected.provenance} /><span className="text-[10px] font-mono text-slate-500 tracking-widest">{selected.format.toUpperCase()} · {selected.status.toUpperCase()}</span></div>
                <div className="font-display text-2xl text-cyan-300">{selected.score.total}<span className="text-xs text-slate-500">/100</span></div>
              </div>
              <textarea value={editText || selected.text} onChange={(e) => setEditText(e.target.value)} rows={7} className="input leading-relaxed" aria-label="Draft editor" />
              <div className="flex justify-between mt-1.5 text-[11px] font-mono">
                <span className="text-slate-500">{selected.postingWindow}</span>
                <span className={over ? "text-rose-300" : "text-slate-400"}>{count}/280 {over ? "· OVER LIMIT" : ""}</span>
              </div>
              <div className="h-1.5 bg-[#141c30] mt-1 rounded-full overflow-hidden"><div className={`h-full ${over ? "bg-rose-400" : count > 240 ? "bg-amber-400" : "bg-cyan-400"}`} style={{ width: `${Math.min(100, (count / 280) * 100)}%` }} /></div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2 mt-4">
                <Meter label="TREND" value={selected.score.trendRelevance} /><Meter label="AUDIENCE" value={selected.score.audienceRelevance} />
                <Meter label="ORIGINALITY" value={selected.score.originality} /><Meter label="TIMELINESS" value={selected.score.timeliness} />
                <Meter label="DISCUSSION" value={selected.score.discussionPotential} /><Meter label="BRAND FIT" value={selected.score.brandAlignment} />
                <Meter label="EVIDENCE" value={selected.score.evidenceQuality} /><Meter label="SATURATION" value={selected.score.competitiveSaturation} invert />
              </div>

              <p className="text-xs text-slate-400 mt-4"><span className="text-slate-500 font-mono text-[10px] tracking-widest">WHY THIS DRAFT </span>{selected.recommendationReason}</p>
              {selected.sourceUrl && <a href={selected.sourceUrl} target="_blank" rel="noreferrer" className="text-xs text-cyan-300 inline-flex items-center gap-1 mt-1 hover:underline">Research reference: {selected.trendTopic} <ExternalLink size={11} /></a>}

              <div className="flex flex-wrap gap-2 mt-5">
                <button onClick={() => { const t = editText || selected.text; const nt = shortenDraft(t); setEditText(nt); save({ text: nt }); notify("Shortened."); }} className="btn-ghost px-3 py-2 text-[10px] flex items-center gap-1.5"><Scissors size={12} /> SHORTEN</button>
                <button onClick={() => { const nt = expandDraft(editText || selected.text); setEditText(nt); save({ text: nt }); notify("Expanded within the 280 limit."); }} className="btn-ghost px-3 py-2 text-[10px]">EXPAND</button>
                <button onClick={() => { const nt = improveHook(editText || selected.text); setEditText(nt); save({ text: nt }); notify("Hook improved."); }} className="btn-ghost px-3 py-2 text-[10px] flex items-center gap-1.5"><Wand2 size={12} /> IMPROVE HOOK</button>
                <button onClick={() => { const nt = changeTone(editText || selected.text, "contrarian"); setEditText(nt); save({ text: nt }); notify("Tone changed to contrarian."); }} className="btn-ghost px-3 py-2 text-[10px]">CHANGE TONE</button>
                <button onClick={() => { const nt = toThread(editText || selected.text); setEditText(nt); save({ text: nt, format: "Thread" }); notify("Converted to thread format."); }} className="btn-ghost px-3 py-2 text-[10px] flex items-center gap-1.5"><FileText size={12} /> CREATE THREAD</button>
                <button onClick={() => { const nt = editText || selected.text; save({ text: nt, status: "saved" }); notify("Saved edits."); }} className="btn-ghost px-3 py-2 text-[10px] flex items-center gap-1.5"><PenLine size={12} /> SAVE EDIT</button>
                <button onClick={() => { void copy(); }} className="btn-ghost px-3 py-2 text-[10px] flex items-center gap-1.5"><Copy size={12} /> COPY</button>
                <button onClick={() => { save({ text: editText || selected.text, status: "approved" }); pushActivity("Draft approved for manual posting. It has NOT been published.", "success"); notify("Approved for manual posting. Nothing was published automatically."); }} className="btn-primary px-3 py-2 text-[10px] flex items-center gap-1.5"><Check size={12} /> APPROVE FOR MANUAL POSTING</button>
                <button onClick={() => { save({ status: "archived" }); notify("Draft archived."); }} className="btn-ghost px-3 py-2 text-[10px] flex items-center gap-1.5"><Archive size={12} /> ARCHIVE</button>
                <button onClick={() => { removeDraft(selected.id); setEditText(""); notify("Draft deleted."); }} className="btn-ghost px-3 py-2 text-[10px] flex items-center gap-1.5 text-rose-300"><Trash2 size={12} /> DELETE</button>
              </div>
              <p className="text-[11px] text-slate-500 mt-3 flex items-center gap-1.5"><Users size={12} /> Target audience: {selected.audience}. Publishing remains fully manual — X GROWTH OS never posts on your behalf.</p>
            </div>
          )}
        </div>
      )}
      {toast && <div className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 panel px-4 py-3 text-xs text-cyan-100 border-cyan-400/40 shadow-glow max-w-[92vw]">{toast}</div>}
    </div>
  );
}
