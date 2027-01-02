import { lazy, Suspense, useEffect, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import {
  BarChart3, BrainCircuit, Check, ClipboardList, Crosshair, Home, LayoutDashboard, Lock, Plug2, Radar,
  Rocket, Settings as SettingsIcon, Swords, Target, Users, X, ChevronLeft, ChevronRight, Square, LogOut, Bot,
} from "lucide-react";
import { useStore } from "./store";
import Intro from "./components/Intro";
import UpdatePrompt from "./components/UpdatePrompt";
import AndroidMajorUpdatePrompt from "./components/AndroidMajorUpdatePrompt";
import LockScreen from "./components/LockScreen";
import { ProcessMap, STAGE_ICONS } from "./components/ProcessMap";
import { CommandPalette, type PaletteCommand } from "./components/CommandPalette";
import { isPaletteChord } from "./lib/palette";
import { buildBackup } from "./lib/backup";
import { downloadFile, draftsToCsv } from "./lib/engine";
import { authConfigured } from "./lib/supabase";
import { Overview } from "./pages/Pages";

// Lazy per-module chunks (Phase 9D): first paint loads only the shell +
// Overview; each secondary module downloads on first visit. Named-export
// adapters satisfy React.lazy's default-export contract.
const RadarPage = lazy(() => import("./pages/Pages").then((m) => ({ default: m.Radar })));
const Competitors = lazy(() => import("./pages/Pages").then((m) => ({ default: m.Competitors })));
const Content = lazy(() => import("./pages/Pages").then((m) => ({ default: m.Content })));
const DraftStudio = lazy(() => import("./pages/Pages").then((m) => ({ default: m.DraftStudio })));
const Analytics = lazy(() => import("./pages/Pages2").then((m) => ({ default: m.Analytics })));
const Strategy = lazy(() => import("./pages/Pages2").then((m) => ({ default: m.Strategy })));
const History = lazy(() => import("./pages/Pages2").then((m) => ({ default: m.History })));
const Integrations = lazy(() => import("./pages/Pages2").then((m) => ({ default: m.Integrations })));
const Settings = lazy(() => import("./pages/Pages2").then((m) => ({ default: m.Settings })));
const Agents = lazy(() => import("./pages/Agents").then((m) => ({ default: m.Agents })));

// Grouped navigation (Phase 10A simplification): 11 modules in 4 tiers so
// the shell reads as Command -> Create -> Insight -> System at a glance.
const NAV_GROUPS = [
  { label: "COMMAND", items: [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "agents", label: "Agent Control", icon: Bot },
  ]},
  { label: "CREATE", items: [
    { id: "radar", label: "Trend Radar", icon: Radar },
    { id: "drafts", label: "Draft Studio", icon: Rocket },
    { id: "content", label: "Content Intelligence", icon: BrainCircuit },
  ]},
  { label: "INSIGHT", items: [
    { id: "competitors", label: "Competitor Intelligence", icon: Users },
    { id: "analytics", label: "Analytics", icon: BarChart3 },
    { id: "strategy", label: "Growth Strategy", icon: Target },
  ]},
  { label: "SYSTEM", items: [
    { id: "history", label: "Research History", icon: ClipboardList },
    { id: "integrations", label: "Integrations", icon: Plug2 },
    { id: "settings", label: "Settings", icon: SettingsIcon },
  ]},
];
const NAV = NAV_GROUPS.flatMap((g) => g.items);
const byId = (id: string) => NAV.find((n) => n.id === id)!;

function PipelineOverlay() {
  const { running, activeStages, cancelRun, setView, setEntered } = useStore();
  const done = activeStages.filter((s) => s.status === "COMPLETED" || s.status === "PARTIALLY COMPLETED").length;
  const activeStage = activeStages.find((s) => s.status === "RUNNING") ?? [...activeStages].reverse().find((s) => s.detail);
  const ActiveIcon = STAGE_ICONS[Math.max(0, Math.min(9, (activeStage?.id ?? 1) - 1))];
  if (!running) return null;
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-3">
      <motion.div initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="panel panel-primary w-full max-w-3xl max-h-[88vh] overflow-auto p-5 shadow-glow">
        <div className="flex justify-between items-start gap-3">
          <div>
            <div className="text-[11px] text-cyan-300">Your research cycle is running</div>
            <div className="font-display text-lg mt-1">Research cycle</div>
          </div>
          <button onClick={cancelRun} className="btn-ghost px-3 py-2 text-[10px] flex items-center gap-1.5 text-rose-300"><Square size={11} /> Cancel</button>
        </div>
        <ProcessMap stages={activeStages} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] font-mono text-slate-400 -mt-1">
          <span><span className="text-cyan-300">●</span> {done}/10 stages complete</span>
          <span className="text-slate-600">duplicate runs blocked while active</span>
          <span className="ml-auto flex gap-3">
            <span><span className="text-cyan-300">●</span> COMPLETE</span>
            <span><span className="text-amber-300">●</span> PARTIAL</span>
            <span><span className="text-rose-400">●</span> FAILED</span>
          </span>
        </div>
        {activeStage?.detail && (
          <div className="mt-4 border border-[#22304e] rounded-[10px] px-3.5 py-3 bg-[#0a0f1e]/80 flex items-center gap-3">
            <span className="w-10 h-10 shrink-0 rounded-full bg-gradient-to-br from-cyan-400/25 to-violet-500/25 border border-cyan-300/50 text-cyan-200 flex items-center justify-center"><ActiveIcon size={18} /></span>
            <div className="min-w-0">
              <span className="text-xs font-semibold capitalize text-cyan-200">{activeStage.name} · {activeStage.status.toLowerCase()}</span>
              <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">{activeStage.detail}</p>
            </div>
          </div>
        )}
        <p className="text-[11px] text-slate-500 mt-4">If one source fails, the cycle continues with available sources. Results persist to Research History automatically.</p>
        <button onClick={() => { setView("drafts"); setEntered(true); }} className="btn-ghost px-4 py-2.5 text-xs mt-2">Go to Draft Studio</button>
      </motion.div>
    </motion.div>
  );
}

/** Guided next-step strip (Phase 10A): Run -> Review -> Approve -> Publish
 *  (always manual). Derived from live store state; purely navigational. */
function JourneyBar() {
  const { runs, drafts, approvals, setView } = useStore();
  const pending = approvals.filter((a) => a.status === "pending").length;
  const steps = [
    { label: "Run cycle", hint: runs.length ? `${runs.length} run${runs.length > 1 ? "s" : ""}` : "one tap", view: "overview", done: runs.length > 0 },
    { label: "Review drafts", hint: drafts.length ? `${drafts.length} ready` : "auto-generated", view: "drafts", done: runs.length > 0 && drafts.length > 0 },
    { label: "Check approvals", hint: pending ? `${pending} waiting` : "owner queue", view: "agents", done: approvals.length > 0 && pending === 0 },
    { label: "Publish manually", hint: "always you", view: "drafts", done: false },
  ];
  const current = Math.max(0, steps.findIndex((s) => !s.done));
  return (
    <ol className="glass rounded-md px-4 py-3 mb-5 flex items-center gap-2 sm:gap-3" aria-label="Your workflow journey">
      {steps.map((s, i) => (
        <li key={s.label} className="flex items-center gap-2 sm:gap-3">
          {i > 0 && <span className={`h-px w-4 sm:w-10 ${steps[i - 1].done ? "bg-gradient-to-r from-cyan-400/70 to-violet-400/70" : "bg-[#22304e]"}`} aria-hidden="true" />}
          <button onClick={() => setView(s.view)} aria-current={i === current ? "step" : undefined} className="flex items-center gap-2 group">
            <span className={`relative w-6 h-6 rounded-full border flex items-center justify-center text-[10px] font-mono transition-all ${s.done ? "border-cyan-300 bg-cyan-400/20 text-cyan-200" : i === current ? "border-cyan-300 text-cyan-200" : "border-[#2a3752] text-slate-500"}`}>
              {i === current && !s.done && <span className="node-pulse-ring absolute inset-0 rounded-full border border-cyan-300/70" aria-hidden="true" />}
              {s.done ? <Check size={12} /> : i === steps.length - 1 ? <Lock size={11} /> : <span>{i + 1}</span>}
            </span>
            <span className="text-left hidden xs:block sm:block">
              <span className={`block text-[11px] font-semibold tracking-wide ${i === current ? "text-white" : s.done ? "text-cyan-100" : "text-slate-400"}`}>{s.label}</span>
              <span className="block text-[9px] font-mono text-slate-500">{s.hint}</span>
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

export default function App() {
  const { entered, setEntered, view, setView, running, initiate, settings, drafts, session, signOut, ensureSession, syncStatus } = useStore();
  const [collapsed, setCollapsed] = useState(false);
  const [showPipeline, setShowPipeline] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle("reduce-motion", !!settings.reduceMotion);
  }, [settings.reduceMotion]);

  // Refresh an expired Supabase session on launch; clears to the lock
  // screen if the refresh token is no longer valid (session-expiry handling).
  useEffect(() => { void ensureSession(); }, []);

  useEffect(() => {
    if (running) setShowPipeline(true);
    else { const t = setTimeout(() => setShowPipeline(false), 1400); return () => clearTimeout(t); }
  }, [running]);

  const startCycle = () => { setEntered(true); void initiate(); };

  // Ctrl+K command palette (Phase 11C): toggle from anywhere in the shell.
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [setupDismissed, setSetupDismissed] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isPaletteChord(e) && useStore.getState().entered) { e.preventDefault(); setPaletteOpen((v) => !v); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const paletteCommands: PaletteCommand[] = [
    ...NAV_GROUPS.flatMap((g) => g.items.map((item) => ({ id: `nav-${item.id}`, label: item.label, group: g.label, keywords: item.id, action: () => setView(item.id) }))),
    { id: "act-run", label: "Run research cycle", group: "Actions", keywords: "pipeline run cycle initiate", action: () => { if (!useStore.getState().running) void useStore.getState().initiate(); } },
    { id: "act-approve", label: "Approve next pending approval", group: "Actions", keywords: "approve pending approval decide", action: () => { const st = useStore.getState(); const next = st.approvals.find((a) => a.status === "pending"); if (next) st.decideApproval(next.id, "approve"); } },
    { id: "act-backup", label: "Export backup JSON", group: "Actions", keywords: "backup export download json", action: () => { const st = useStore.getState(); downloadFile(`x-growth-os-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(buildBackup({ trends: st.trends, competitors: st.competitors, drafts: st.drafts, runs: st.runs, approvals: st.approvals, agentJobs: st.agentJobs, settings: st.settings }), null, 2)); } },
    { id: "act-drafts", label: "Export drafts CSV", group: "Actions", keywords: "drafts csv export download", action: () => downloadFile("x-growth-os-drafts.csv", draftsToCsv(useStore.getState().drafts), "text/csv") },
    { id: "act-lock", label: "Lock screen", group: "Actions", keywords: "lock exit", action: () => setEntered(false) },
  ];

  // Login-first (Phase 12/13, hardened Phase 19): with authentication
  // configured (Supabase or local password), username/password follows
  // the intro. With nothing configured yet, show the account-setup screen
  // instead of silently opening the app. Dismissing setup lasts only for
  // this visit (in-memory state, never persisted) — login/setup always
  // appears until an account actually exists.
  const needsAuth = !session && (authConfigured(settings) || !setupDismissed);

  // Flow (Phase 15): a full-screen X GROWTH OS intro scene plays first,
  // then moves into login when authentication is configured (or account
  // setup is still pending) — sign-out returns to the intro, so the loop
  // is intro -> login -> app every time.
  if (!entered) return <MotionConfig reducedMotion={settings.reduceMotion ? "always" : "user"}><><Intro onDone={() => setEntered(true)} /><UpdatePrompt /><AndroidMajorUpdatePrompt /></></MotionConfig>;

  if (needsAuth) return <MotionConfig reducedMotion={settings.reduceMotion ? "always" : "user"}><><LockScreen onSkip={() => setSetupDismissed(true)} /><UpdatePrompt /><AndroidMajorUpdatePrompt /></></MotionConfig>;

  const Page = view === "overview" ? Overview : view === "radar" ? RadarPage : view === "competitors" ? Competitors
    : view === "content" ? Content : view === "drafts" ? DraftStudio : view === "analytics" ? Analytics
    : view === "strategy" ? Strategy : view === "history" ? History : view === "integrations" ? Integrations : view === "agents" ? Agents : Settings;

  return (
    <MotionConfig reducedMotion={settings.reduceMotion ? "always" : "user"}>
    <div className="min-h-screen bg-obsidian grid-bg">
      <a href="#main-content" className="skip-link">Skip to content</a>
      {/* Sidebar (desktop) */}
      <aside className={`hidden lg:flex flex-col fixed inset-y-0 left-0 z-40 border-r border-line bg-[#070a13]/95 backdrop-blur transition-all ${collapsed ? "w-[68px]" : "w-64"}`}>
        <div className="flex items-center gap-3 px-4 h-16 border-b border-line">
          <div className="w-9 h-9 shrink-0 rounded-[10px] bg-gradient-to-br from-cyan-400 via-fuchsia-500 to-pink-500 flex items-center justify-center font-display font-black text-white shadow-[0_0_18px_rgba(34,211,238,.5)]">X</div>
          {!collapsed && <div><div className="font-display tracking-[0.22em] text-sm brand-text">X GROWTH OS</div><div className="text-[11px] text-slate-500">Intelligence command center</div></div>}
          <button onClick={() => setCollapsed(!collapsed)} className="ml-auto text-slate-500 hover:text-white" aria-label="Toggle sidebar">{collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}</button>
        </div>
        <nav className="flex-1 overflow-y-auto p-3 space-y-1" aria-label="Primary">
          {NAV_GROUPS.map((g) => (
            <div key={g.label} className="mb-2">
              {!collapsed && <div className="px-3 pt-3 pb-1.5 text-[10px] font-semibold tracking-[0.18em] text-slate-500">{g.label}</div>}
              {collapsed && <div className="mx-3 my-2 border-t border-[#1c2740]" aria-hidden="true" />}
              {g.items.map((n) => {
                const Icon = n.icon;
                const active = view === n.id;
                return (
                  <button key={n.id} onClick={() => setView(n.id)} aria-label={n.label} title={n.label} aria-current={active ? "page" : undefined} className={`relative w-full flex items-center gap-3 px-3 py-2.5 text-left text-[13px] rounded-sm border mb-0.5 transition-all ${active ? "border-cyan-400/50 bg-cyan-400/10 text-white shadow-glow" : "border-transparent text-slate-400 hover:text-white hover:bg-white/5 hover:translate-x-0.5"}`}>
                    {active && <span className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-0.5 bg-gradient-to-b from-cyan-300 to-violet-400 rounded-full" aria-hidden="true" />}
                    <Icon size={17} className={active ? "text-cyan-300" : ""} />
                    {!collapsed && <span className="flex-1">{n.label}</span>}
                    {!collapsed && n.id === "drafts" && drafts.length > 0 && <span className="text-[10px] font-mono bg-cyan-400/20 text-cyan-200 px-1.5 py-0.5 rounded-sm">{drafts.filter((d) => d.status === "draft").length}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="p-3 border-t border-line">
          <button disabled={running} onClick={startCycle} className="btn-primary w-full px-3 py-3 text-xs flex items-center justify-center gap-2">
            <Crosshair size={14} /> {collapsed ? "Run" : running ? "Running…" : "Run research cycle"}
          </button>
          {!collapsed && <div className="text-[9px] font-mono text-slate-600 text-center mt-2 tracking-widest">RUST ENGINE · PUBLISHING ALWAYS MANUAL</div>}
        </div>
      </aside>

      {/* Main */}
      <div className={`lg:pl-64 ${collapsed ? "lg:!pl-[68px]" : ""} transition-all`}>
        <header className="sticky top-0 z-30 h-16 border-b border-line bg-[#060913]/90 backdrop-blur flex items-center gap-3 px-4 md:px-6">
          <div className="lg:hidden flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-400 via-fuchsia-500 to-pink-500 flex items-center justify-center font-display font-black text-white text-sm shadow-[0_0_14px_rgba(34,211,238,.5)]">X</div>
            <span className="font-display tracking-[0.2em] text-xs brand-text">X GROWTH OS</span>
          </div>
          <div className="hidden lg:block text-[10px] font-mono tracking-[0.3em] text-slate-500">
            {NAV.find((n) => n.id === view)?.label.toUpperCase()} <span className="text-slate-700 mx-2">/</span> <span className="text-emerald-300">●</span> RUST ENGINE · DEMO ADAPTERS
          </div>
          <div className="ml-auto flex items-center gap-2">
            {session ? (
              <span className="hidden md:inline-flex items-center gap-2 text-[10px] font-mono text-slate-400">
                <span className="text-emerald-300">●</span> {session.username.toUpperCase()} · {session.mode === "supabase" ? (syncStatus === "synced" ? "SUPABASE SYNCED" : syncStatus === "syncing" ? "SYNCING…" : "SUPABASE") : "LOCAL SESSION"}
              </span>
            ) : (
              <span className="hidden md:inline-flex items-center gap-1.5 text-[10px] font-mono text-amber-300 border border-amber-400/30 bg-amber-400/5 px-2 py-1 rounded-sm" title="Open Settings → Owner Authentication to protect this app with a login">
                LOCAL DEMO · NO LOGIN CONFIGURED
              </span>
            )}
            {session && (
              <button onClick={() => void signOut()} className="btn-ghost px-3 py-2 text-[10px] flex items-center gap-1.5" title="Secure logout"><LogOut size={12} /> LOGOUT</button>
            )}
            <button onClick={() => setShowPipeline(true)} disabled={!running} className="btn-ghost px-3 py-2 text-[10px] hidden sm:flex items-center gap-1.5"><Swords size={12} /> PIPELINE</button>
            <button disabled={running} onClick={startCycle} className="btn-primary px-4 py-2.5 text-[10px] flex items-center gap-2"><Rocket size={13} /> {running ? "RUNNING…" : "INITIATE GROWTH INTELLIGENCE"}</button>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="p-4 md:p-6 pb-28 lg:pb-10 max-w-[1400px] mx-auto outline-none">
          <JourneyBar />
          <AnimatePresence mode="wait">
            <motion.div key={view} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25 }}>
              <Suspense fallback={<div className="py-16 text-center text-[11px] font-mono text-slate-500 tracking-[0.3em]">LOADING MODULE…</div>}>
                <Page />
              </Suspense>
            </motion.div>
          </AnimatePresence>
          <footer className="mt-10 text-center text-[10px] font-mono tracking-[0.25em] text-slate-600">
            <span className="brand-text font-display">X GROWTH OS</span> · UNDERSTAND THE CONVERSATION. OWN THE ATTENTION. · NO AUTOMATED PUBLISHING
          </footer>
        </main>
      </div>

      {/* Mobile bottom nav */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-line bg-[#060913]/97 backdrop-blur pb-[env(safe-area-inset-bottom)]">
        <div className="grid grid-cols-5">
          {["overview", "radar", "content", "drafts", "integrations"].map((id) => { const n = byId(id);
            const Icon = n.icon; const active = view === n.id;
            return <button key={n.id} onClick={() => setView(n.id)} className={`flex flex-col items-center gap-0.5 py-2.5 text-[9px] font-mono tracking-wider ${active ? "text-cyan-300" : "text-slate-500"}`}><Icon size={18} /><span>{n.label.split(" ")[0].toUpperCase()}</span></button>;
          })}
        </div>
        <div className="flex justify-around border-t border-line/60 py-1.5">
          {NAV.filter((n) => ["analytics", "strategy", "history", "agents", "settings"].includes(n.id)).map((n) => {
            const Icon = n.icon; const active = view === n.id;
            return <button key={n.id} onClick={() => setView(n.id)} className={`flex items-center gap-1 px-2 py-1 text-[9px] font-mono ${active ? "text-cyan-300" : "text-slate-500"}`}><Icon size={13} />{n.label.split(" ")[0].toUpperCase()}</button>;
          })}
          <button onClick={startCycle} disabled={running} className="text-[9px] font-mono text-cyan-300 flex items-center gap-1 px-2"><Home size={13} />{running ? "Running" : "Run cycle"}</button>
        </div>
      </nav>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={paletteCommands} />
      <UpdatePrompt />
      <AndroidMajorUpdatePrompt />
      {(running && showPipeline) && <PipelineOverlay />}
      {running && !showPipeline && (
        <button onClick={() => setShowPipeline(true)} className="fixed bottom-32 lg:bottom-6 right-4 z-[60] btn-primary w-12 h-12 rounded-full flex items-center justify-center pulse-glow" aria-label="Show pipeline"><Crosshair size={18} /></button>
      )}
      <div className="hidden"><X /></div>
    </div>
    </MotionConfig>
  );
}
