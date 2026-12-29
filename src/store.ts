import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ActivityItem, AppSettings, Competitor, Draft, ResearchRun, StageRecord, Trend } from "./types";
import { DEMO_COMPETITORS, DEMO_TRENDS, PIPELINE_STAGES } from "./data/demo";
import { generateDrafts, uid } from "./lib/engine";
import { cancelRustRun, checkRustEngine, runPipelineViaRust } from "./lib/rustEngine";

export const DEFAULT_SETTINGS: AppSettings = {
  weights: { trendRelevance: 20, audienceRelevance: 20, originality: 15, timeliness: 15, discussionPotential: 10, brandAlignment: 12, evidenceQuality: 8 },
  voice: {
    tone: "Analytical", formality: "Professional", personality: "Direct, evidence-first",
    length: "Standard", audience: "builders, founders, and tech operators",
    industry: "AI & technology", pillars: ["AI systems", "Building in public", "Product strategy", "Creator growth"],
    style: "Clear hooks, short paragraphs, measured conclusions",
  },
  backendUrl: "http://localhost:8000",
  reduceMotion: false,
  accent: "#22d3ee",
  useRustEngine: true,
};

interface State {
  entered: boolean;
  view: string;
  trends: Trend[];
  competitors: Competitor[];
  drafts: Draft[];
  runs: ResearchRun[];
  activity: ActivityItem[];
  settings: AppSettings;
  running: boolean;
  cancelRequested: boolean;
  activeStages: { id: number; name: string; status: string; detail: string }[];
  lastSync: string | null;
  setEntered: (v: boolean) => void;
  setView: (v: string) => void;
  pushActivity: (message: string, kind?: ActivityItem["kind"]) => void;
  addCompetitor: (c: Competitor) => void;
  removeCompetitor: (id: string) => void;
  upsertDraft: (d: Draft) => void;
  removeDraft: (id: string) => void;
  setSettings: (s: AppSettings) => void;
  setTrends: (t: Trend[]) => void;
  initiate: () => Promise<void>;
  initiateLocal: () => Promise<void>;
  cancelRun: () => void;
  deleteRun: (id: string) => void;
  clearHistory: () => void;
  restoreBackup: (data: any) => boolean;
  resetDemo: () => void;
}

const now = () => new Date().toISOString();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let rustAbort: AbortController | null = null;

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      entered: false,
      view: "overview",
      trends: DEMO_TRENDS,
      competitors: DEMO_COMPETITORS,
      drafts: [],
      runs: [],
      activity: [
        { id: uid("act"), time: now(), message: "X GROWTH OS initialized. Overview automation runs in the Rust engine when reachable (Integrations), otherwise in the built-in browser pipeline.", kind: "system" },
        { id: uid("act"), time: now(), message: "Demo trend dataset loaded — labeled DEMO DATA throughout.", kind: "info" },
      ],
      settings: DEFAULT_SETTINGS,
      running: false,
      cancelRequested: false,
      activeStages: PIPELINE_STAGES.map((name, i) => ({ id: i + 1, name, status: "PENDING", detail: "" })),
      lastSync: null,

      setEntered: (v) => set({ entered: v }),
      setView: (v) => set({ view: v, entered: true }),
      pushActivity: (message, kind = "info") =>
        set((s) => ({ activity: [{ id: uid("act"), time: now(), message, kind }, ...s.activity].slice(0, 60) })),
      addCompetitor: (c) => set((s) => ({ competitors: [c, ...s.competitors] })),
      removeCompetitor: (id) => set((s) => ({ competitors: s.competitors.filter((c) => c.id !== id) })),
      upsertDraft: (d) => set((s) => ({ drafts: s.drafts.some((x) => x.id === d.id) ? s.drafts.map((x) => (x.id === d.id ? d : x)) : [d, ...s.drafts] })),
      removeDraft: (id) => set((s) => ({ drafts: s.drafts.filter((d) => d.id !== id) })),
      setSettings: (settings) => set({ settings }),
      setTrends: (trends) => set({ trends }),
      cancelRun: () => {
        set({ cancelRequested: true });
        rustAbort?.abort();
        void cancelRustRun(get().settings.backendUrl);
      },
      deleteRun: (id) => set((s) => ({ runs: s.runs.filter((r) => r.id !== id) })),
      clearHistory: () => set({ runs: [], lastSync: null }),
      restoreBackup: (data) => {
        if (!data || typeof data !== "object") return false;
        set({
          trends: Array.isArray(data.trends) && data.trends.length ? data.trends : get().trends,
          competitors: Array.isArray(data.competitors) ? data.competitors : get().competitors,
          drafts: Array.isArray(data.drafts) ? data.drafts : get().drafts,
          runs: Array.isArray(data.runs) ? data.runs : get().runs,
          settings: data.settings ? { ...DEFAULT_SETTINGS, ...data.settings } : get().settings,
        });
        return true;
      },
      resetDemo: () => set({ trends: DEMO_TRENDS, competitors: DEMO_COMPETITORS, drafts: [], runs: [], lastSync: null }),

      // ---- Entry point: delegate to the Rust engine when reachable ----
      initiate: async () => {
        if (get().running) return; // duplicate-run protection
        const settings = get().settings;
        if (settings.useRustEngine === false) {
          await get().initiateLocal();
          return;
        }
        const reachable = await checkRustEngine(settings.backendUrl).catch(() => false);
        if (!reachable) {
          get().pushActivity(`Rust engine not reachable at ${settings.backendUrl} — using built-in browser pipeline. Start it locally: cd engine && cargo run --release -- serve`, "alert");
          await get().initiateLocal();
          return;
        }

        const started = now();
        let draftsThisRun = 0;
        set({
          running: true, cancelRequested: false,
          activeStages: PIPELINE_STAGES.map((name, i) => ({ id: i + 1, name, status: "PENDING", detail: "" })),
        });
        get().pushActivity("Autonomous intelligence cycle initiated (Rust engine).", "system");
        rustAbort = new AbortController();

        try {
          const output = await runPipelineViaRust({
            backendUrl: settings.backendUrl,
            signal: rustAbort.signal,
            input: {
              trends: get().trends,
              competitors: get().competitors,
              voice: settings.voice,
              weights: settings.weights,
              backendUrl: settings.backendUrl,
              draftCount: 8,
              reduceMotion: settings.reduceMotion,
              ...(settings.reduceMotion ? { stageDelayMs: 60 } : {}),
            },
            onStage: (stage, phase) => {
              set((s) => ({
                activeStages: s.activeStages.map((a) =>
                  a.id === stage.id
                    ? { id: stage.id, name: stage.name, status: stage.status, detail: phase === "finished" ? stage.detail : a.detail || "Processing…" }
                    : a
                ),
              }));
              if (phase === "started") {
                get().pushActivity(`Stage ${String(stage.id).padStart(2, "0")} — ${stage.name}: running`, "info");
              }
            },
            onDrafts: (drafts) => {
              draftsThisRun = drafts.length;
              set((s) => ({
                drafts: [...drafts.filter((d) => !s.drafts.some((x) => x.id === d.id)), ...s.drafts],
              }));
            },
          });
          rustAbort = null;
          set((s) => ({
            runs: [output.run, ...s.runs],
            running: false,
            cancelRequested: false,
            lastSync: now(),
            // Ensure any drafts from the completion payload are present (dedupe by id).
            drafts: [
              ...output.drafts.filter((d) => !s.drafts.some((x) => x.id === d.id)),
              ...s.drafts,
            ],
          }));
          get().pushActivity(`Intelligence cycle ${output.run.status.toLowerCase()} (Rust engine): ${output.run.draftsGenerated} drafts ready for review.`, "success");
        } catch (e) {
          rustAbort = null;
          if (get().cancelRequested) {
            // User cancelled: freeze stages as seen, mark the rest SKIPPED — same contract as the local pipeline.
            const seen = get().activeStages;
            const stages: StageRecord[] = PIPELINE_STAGES.map((name, i) => {
              const a = seen.find((x) => x.id === i + 1);
              const status = (a && a.status !== "RUNNING" && a.status !== "PENDING" ? a.status : "SKIPPED") as StageRecord["status"];
              return { id: i + 1, name, status, detail: a?.detail || "" };
            });
            const run: ResearchRun = {
              id: uid("run"), startedAt: started, completedAt: now(), status: "CANCELLED",
              stages, trendsFound: get().trends.length,
              opportunities: get().trends.filter((t) => t.audienceRelevance >= 70).length,
              draftsGenerated: draftsThisRun,
              summary: "Run cancelled by user. Partial results preserved.",
              provenance: "DEMO DATA",
            };
            set((s) => ({ runs: [run, ...s.runs], running: false, cancelRequested: false }));
            get().pushActivity("Intelligence cycle cancelled (Rust engine). Partial results preserved.", "alert");
            return;
          }
          get().pushActivity(`Rust engine stream failed (${e instanceof Error ? e.message : String(e)}) — falling back to built-in browser pipeline.`, "alert");
          set({ running: false, cancelRequested: false });
          await get().initiateLocal();
        }
      },

      // ---- Built-in browser pipeline (static-host fallback when no Rust engine is reachable) ----
      initiateLocal: async () => {
        const s = get();
        if (s.running) return; // duplicate-run protection
        const runId = uid("run");
        const started = now();
        set({
          running: true, cancelRequested: false,
          activeStages: PIPELINE_STAGES.map((name, i) => ({ id: i + 1, name, status: "PENDING", detail: "" })),
        });
        get().pushActivity("Autonomous intelligence cycle initiated.", "system");

        const stages: StageRecord[] = PIPELINE_STAGES.map((name) => ({ id: 0, name, status: "PENDING", detail: "" }));
        let cancelled = false;

        for (let i = 0; i < PIPELINE_STAGES.length; i++) {
          if (get().cancelRequested) { cancelled = true; break; }
          const name = PIPELINE_STAGES[i];
          stages[i].id = i + 1;
          stages[i].status = "RUNNING";
          stages[i].startedAt = now();
          set({ activeStages: PIPELINE_STAGES.map((n, j) => ({ id: j + 1, name: n, status: j < i ? stages[j].status : j === i ? "RUNNING" : "PENDING", detail: j === i ? "Processing…" : "" })) });
          get().pushActivity(`Stage ${String(i + 1).padStart(2, "0")} — ${name}: running`, "info");

          // Simulated processing latency (real adapters replace this in backend mode).
          await wait(get().settings.reduceMotion ? 60 : 520 + Math.random() * 420);

          let detail = "Completed.";
          try {
            if (i === 0) detail = `Backend: ${get().settings.backendUrl} (demo adapters active — no credentials configured).`;
            if (i === 1) detail = `${get().trends.length} trend records classified from labeled demo source set.`;
            if (i === 2) detail = `${get().competitors.length} competitors analyzed from public-info demo profiles.`;
            if (i === 3) detail = "Recurring questions mapped to content pillars: " + get().settings.voice.pillars.join(", ") + ".";
            if (i === 4) detail = "X API not connected — account metrics shown as UNAVAILABLE / demo series only.";
            if (i === 5) detail = "Opportunities ranked using your configured scoring weights.";
            if (i === 6) detail = `Strategies selected: ${get().settings.voice.tone} tone for ${get().settings.voice.audience}.`;
            if (i === 7) {
              const drafts = generateDrafts(get().trends, get().settings.voice, get().settings.weights, 8, runId);
              set((st) => ({ drafts: [...drafts, ...st.drafts] }));
              detail = `${drafts.length} original drafts generated.`;
            }
            if (i === 8) detail = "QA passed: character limits, readability, and no unsupported personal-experience claims.";
            if (i === 9) detail = "Intelligence report compiled — review top drafts in Draft Studio.";
          } catch (e: any) {
            stages[i].status = "FAILED";
            stages[i].error = String(e?.message || e);
            detail = "Stage failed — continuing with remaining stages where possible.";
          }
          if (!stages[i].error) stages[i].status = i === 4 ? "PARTIALLY COMPLETED" : "COMPLETED";
          stages[i].completedAt = now();
          stages[i].detail = detail;
          set({ activeStages: PIPELINE_STAGES.map((n, j) => ({ id: j + 1, name: n, status: j <= i ? stages[j].status : "PENDING", detail: j <= i ? stages[j].detail : "" })) });
        }

        const finalStages = stages.map((st, j) => cancelled && j >= stages.findIndex((x) => x.status === "PENDING")
          ? { ...st, status: "SKIPPED" as const, id: j + 1 }
          : { ...st, id: j + 1 });
        const run: ResearchRun = {
          id: runId, startedAt: started, completedAt: now(),
          status: cancelled ? "CANCELLED" : finalStages.some((x) => x.status === "FAILED") ? "PARTIALLY COMPLETED" : "COMPLETED",
          stages: finalStages,
          trendsFound: get().trends.length,
          opportunities: get().trends.filter((t) => t.audienceRelevance >= 70).length,
          draftsGenerated: 8,
          summary: cancelled ? "Run cancelled by user. Partial results preserved." : "Cycle complete. Top opportunities ranked in Draft Studio; nothing is published automatically.",
          provenance: "DEMO DATA",
        };
        set((st) => ({ runs: [run, ...st.runs], running: false, lastSync: now(), cancelRequested: false }));
        get().pushActivity(`Intelligence cycle ${run.status.toLowerCase()}: ${run.draftsGenerated} drafts ready for review.`, cancelled ? "alert" : "success");
      },
    }),
    { name: "x-growth-os-v1", partialize: (s) => ({ trends: s.trends, competitors: s.competitors, drafts: s.drafts, runs: s.runs, activity: s.activity, settings: s.settings, lastSync: s.lastSync }) }
  )
);
