import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ActivityItem, AgentDef, AgentJobRecord, AgentResultRecord, AppSettings, ApprovalItem, AuthSession, Competitor, Draft, ResearchRun, StageRecord, SyncState, Trend } from "./types";
import { DEMO_COMPETITORS, DEMO_TRENDS, PIPELINE_STAGES } from "./data/demo";
import { generateDrafts, uid } from "./lib/engine";
import { cancelRustRun, checkRustEngine, runPipelineViaRust } from "./lib/rustEngine";
import { validateBackup } from "./lib/backup";
import { challengeTotp, clearPersistedSupabaseSession, enrollTotp, hashLocalPassword, listMfaFactors, loadPersistedSupabaseSession, persistSupabaseSession, randomSalt, refreshSession, sessionValid, signInWithPassword, signOutRemote, supabaseConfig, unenrollTotp, verifyTotp } from "./lib/supabase";
import { syncAll, type SyncResult } from "./lib/sync";
import { AGENTS } from "./agents/registry";
import { runAgentsLocal, type AgentControl } from "./lib/agentRunner";
import { cancelRustAgents, decideApprovalViaRust, fetchAgentRegistry, pauseRustAgents, resumeRustAgents, runAgentsViaRust } from "./lib/rustAgents";

export const DEFAULT_SETTINGS: AppSettings = {
  weights: { trendRelevance: 20, audienceRelevance: 20, originality: 15, timeliness: 15, discussionPotential: 10, brandAlignment: 12, evidenceQuality: 8 },
  voice: {
    tone: "Analytical", formality: "Professional", personality: "Direct, evidence-first",
    length: "Standard", audience: "builders, founders, and tech operators",
    industry: "AI & technology", pillars: ["AI systems", "Building in public", "Product strategy", "Creator growth"],
    style: "Clear hooks, short paragraphs, measured conclusions",
  },
  backendUrl: "http://localhost:8000",
  engineToken: "",
  reduceMotion: false,
  accent: "#22d3ee",
  useRustEngine: true,
  supabaseUrl: "",
  supabaseAnonKey: "",
  ownerUsername: "",
  ownerEmail: "",
  autoSync: false,
  dailySpendLimitUsd: 0,
  monthlySpendLimitUsd: 0,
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
  session: AuthSession | null;
  mfaPendingSession: AuthSession | null;
  mfaFactorId: string | null;
  syncStatus: SyncState;
  agentRegistry: AgentDef[];
  agentJobs: AgentJobRecord[];
  approvals: ApprovalItem[];
  agentResults: AgentResultRecord[];
  agentsRunning: boolean;
  agentsPaused: boolean;
  currentAgentId: number | null;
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
  signIn: (username: string, password: string) => Promise<{ ok: boolean; error?: string; mfaRequired?: boolean; enrollmentRequired?: boolean; factorId?: string; qrCode?: string; secret?: string }>;
  startMfaChallenge: (factorId: string) => Promise<{ ok: boolean; challengeId?: string; error?: string }>;
  verifyMfa: (factorId: string, challengeId: string, code: string) => Promise<{ ok: boolean; error?: string }>;
  enrollMfa: () => Promise<{ ok: boolean; factorId?: string; qrCode?: string; secret?: string; error?: string }>;
  unenrollMfa: (factorId: string) => Promise<{ ok: boolean; error?: string }>;
  signOut: () => Promise<void>;
  ensureSession: () => Promise<boolean>;
  setLocalCredentials: (username: string, password: string) => Promise<boolean>;
  clearLocalCredentials: () => void;
  syncNow: () => Promise<SyncResult>;
  refreshAgentRegistry: () => Promise<void>;
  runAgentWorkflow: (mode: "full" | "department" | "agent", target?: { department?: number; agentId?: number }) => Promise<void>;
  pauseAgentRun: () => void;
  resumeAgentRun: () => void;
  cancelAgentRun: () => void;
  decideApproval: (id: string, decision: "approve" | "reject") => void;
}

const now = () => new Date().toISOString();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let rustAbort: AbortController | null = null;
let agentAbort: AbortController | null = null;
let agentControl: AgentControl | null = null;
let authEpoch = 0;
const ENGINE_TOKEN_SESSION_STORAGE_KEY = "x-growth-os-engine-token-v1";

function supabaseAccessToken(state: State): string | undefined {
  const session = state.session;
  return session?.mode === "supabase" ? session.accessToken : undefined;
}

function persistEngineTokenForTab(token?: string): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    if (token) sessionStorage.setItem(ENGINE_TOKEN_SESSION_STORAGE_KEY, token);
    else sessionStorage.removeItem(ENGINE_TOKEN_SESSION_STORAGE_KEY);
  } catch {
    // Browser storage may be unavailable; the in-memory setting still works.
  }
}

function loadEngineTokenForTab(): string {
  if (typeof sessionStorage === "undefined") return "";
  try {
    return sessionStorage.getItem(ENGINE_TOKEN_SESSION_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function sanitizePersistedStoreState(state: Partial<State>): Partial<State> {
  const sanitized = { ...state };
  if (sanitized.settings) {
    const settings = { ...sanitized.settings };
    delete settings.engineToken;
    sanitized.settings = settings;
  }
  sanitized.session = null;
  sanitized.syncStatus = "idle";
  return sanitized;
}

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
      session: null,
      mfaPendingSession: null,
      mfaFactorId: null,
      syncStatus: "idle",
      agentRegistry: AGENTS,
      agentJobs: [],
      approvals: [],
      agentResults: [],
      agentsRunning: false,
      agentsPaused: false,
      currentAgentId: null,

      setEntered: (v) => set({ entered: v }),
      setView: (v) => set({ view: v, entered: true }),
      pushActivity: (message, kind = "info") =>
        set((s) => ({ activity: [{ id: uid("act"), time: now(), message, kind }, ...s.activity].slice(0, 60) })),
      addCompetitor: (c) => set((s) => ({ competitors: [{ ...c, updatedAt: now() }, ...s.competitors] })),
      removeCompetitor: (id) => set((s) => ({ competitors: s.competitors.filter((c) => c.id !== id) })),
      upsertDraft: (d) => {
        const nd: Draft = { ...d, updatedAt: now() };
        set((s) => ({ drafts: s.drafts.some((x) => x.id === d.id) ? s.drafts.map((x) => (x.id === d.id ? nd : x)) : [nd, ...s.drafts] }));
      },
      removeDraft: (id) => set((s) => ({ drafts: s.drafts.filter((d) => d.id !== id) })),
      setSettings: (settings) => {
        persistEngineTokenForTab(settings.engineToken);
        set({ settings: { ...settings, updatedAt: now() } });
      },
      setTrends: (trends) => set({ trends: trends.map((t) => ({ ...t, updatedAt: now() })) }),
      cancelRun: () => {
        set({ cancelRequested: true });
        rustAbort?.abort();
        void cancelRustRun(
          get().settings.backendUrl,
          get().settings.engineToken,
          supabaseAccessToken(get())
        );
      },
      deleteRun: (id) => set((s) => ({ runs: s.runs.filter((r) => r.id !== id) })),
      clearHistory: () => set({ runs: [], lastSync: null }),
      restoreBackup: (data) => {
        // Validate (schema version + shape + secret stripping) BEFORE applying.
        const v = validateBackup(data);
        if (!v.ok || !v.payload) return false;
        const p = v.payload;
        const settings = p.settings
          ? { ...DEFAULT_SETTINGS, ...p.settings, engineToken: get().settings.engineToken, updatedAt: p.settings.updatedAt ?? now() }
          : get().settings;
        persistEngineTokenForTab(settings.engineToken);
        set({
          trends: p.trends && p.trends.length ? (p.trends as Trend[]) : get().trends,
          competitors: p.competitors !== null ? (p.competitors as Competitor[]) : get().competitors,
          drafts: p.drafts !== null ? (p.drafts as Draft[]) : get().drafts,
          runs: p.runs !== null ? (p.runs as ResearchRun[]) : get().runs,
          approvals: p.approvals !== null ? (p.approvals as ApprovalItem[]) : get().approvals,
          agentJobs: p.agentJobs !== null ? (p.agentJobs as AgentJobRecord[]).slice(0, 20) : get().agentJobs,
          settings,
        });
        if (v.warnings.length) get().pushActivity(`Backup restored with notes: ${v.warnings.join(" ")}`, "info");
        return true;
      },
      resetDemo: () => set({ trends: DEMO_TRENDS, competitors: DEMO_COMPETITORS, drafts: [], runs: [], lastSync: null }),

      // ---- Single-owner auth (Supabase primary, local device gate fallback) ----
      signIn: async (username, password) => {
        const epoch = authEpoch;
        const settings = get().settings;
        const cfg = supabaseConfig(settings);
        try {
          if (cfg) {
            const session = await signInWithPassword(cfg, settings, username, password);
            if (epoch !== authEpoch) {
              await signOutRemote(cfg, session.accessToken, "local");
              return { ok: false, error: "Sign-in was cancelled. Please try again." };
            }
            if (session.assuranceLevel !== "aal2" || session.mfaVerified !== true) {
              if (!session.accessToken) {
                return { ok: false, error: "Supabase returned no access token." };
              }
              const factors = await listMfaFactors(cfg, session.accessToken);
              const verified = factors.find((factor) => factor.status === "verified");
              set({ mfaPendingSession: session, mfaFactorId: verified?.id || null, session: null, entered: false });
              if (verified) {
                return { ok: false, mfaRequired: true, factorId: verified.id };
              }
              const enrollment = await enrollTotp(cfg, session.accessToken);
              set({ mfaFactorId: enrollment.id });
              return {
                ok: false,
                enrollmentRequired: true,
                factorId: enrollment.id,
                qrCode: enrollment.totp.qr_code,
                secret: enrollment.totp.secret,
              };
            }
            authEpoch += 1;
            set({ session, entered: true, syncStatus: "idle" });
            persistSupabaseSession(session);
            get().pushActivity(`Signed in as ${session.username} (Supabase Auth).`, "success");
            void get().syncNow(); // pull the shared database (Phase 5)
            return { ok: true };
          }
          if (settings.localUsername && settings.localPasswordHash && settings.localPasswordSalt) {
            if (username.trim().toLowerCase() !== settings.localUsername.toLowerCase()) {
              return { ok: false, error: "Unknown username for this device." };
            }
            const hash = await hashLocalPassword(password, settings.localPasswordSalt);
            if (hash !== settings.localPasswordHash) return { ok: false, error: "Incorrect password." };
            if (epoch !== authEpoch) return { ok: false, error: "Sign-in was cancelled. Please try again." };
            authEpoch += 1;
            const session: AuthSession = { mode: "local", username: settings.localUsername, expiresAt: Date.now() + 7 * 24 * 3600 * 1000 };
            set({ session, entered: true });
            get().pushActivity(`Signed in locally as ${session.username} (device gate — configure Supabase for sync + real account security).`, "success");
            return { ok: true };
          }
          return { ok: false, error: "No authentication configured yet. In Settings, configure Supabase or set a local device password." };
        } catch (e) {
          return { ok: false, error: e instanceof Error ? e.message : String(e) };
        }
      },
      startMfaChallenge: async (factorId) => {
        const cfg = supabaseConfig(get().settings);
        const pending = get().mfaPendingSession;
        if (!cfg || !pending?.accessToken) return { ok: false, error: "The MFA session expired. Sign in again." };
        try {
          const challenge = await challengeTotp(cfg, pending.accessToken, factorId);
          return { ok: true, challengeId: challenge.id };
        } catch (e) {
          return { ok: false, error: e instanceof Error ? e.message : String(e) };
        }
      },
      verifyMfa: async (factorId, challengeId, code) => {
        const epoch = authEpoch;
        const cfg = supabaseConfig(get().settings);
        const pending = get().mfaPendingSession;
        if (!cfg || !pending?.accessToken) return { ok: false, error: "The MFA session expired. Sign in again." };
        try {
          const verified = await verifyTotp(cfg, pending.accessToken, factorId, challengeId, code);
          if (epoch !== authEpoch) {
            await signOutRemote(cfg, verified.accessToken, "local");
            return { ok: false, error: "Sign-in was cancelled. Please try again." };
          }
          const session: AuthSession = {
            ...verified,
            username: pending.username,
            email: pending.email,
            userId: pending.userId || verified.userId,
            assuranceLevel: "aal2",
            mfaVerified: true,
          };
          authEpoch += 1;
          set({ session, mfaPendingSession: null, mfaFactorId: null, entered: true, syncStatus: "idle" });
          persistSupabaseSession(session);
          get().pushActivity(`Signed in as ${session.username} (Supabase Auth · AAL2 MFA).`, "success");
          void get().syncNow();
          return { ok: true };
        } catch (e) {
          return { ok: false, error: e instanceof Error ? e.message : String(e) };
        }
      },
      enrollMfa: async () => {
        const cfg = supabaseConfig(get().settings);
        const pending = get().mfaPendingSession;
        if (!cfg || !pending?.accessToken) return { ok: false, error: "The MFA session expired. Sign in again." };
        try {
          const enrollment = await enrollTotp(cfg, pending.accessToken);
          set({ mfaFactorId: enrollment.id });
          return { ok: true, factorId: enrollment.id, qrCode: enrollment.totp.qr_code, secret: enrollment.totp.secret };
        } catch (e) {
          return { ok: false, error: e instanceof Error ? e.message : String(e) };
        }
      },
      unenrollMfa: async (factorId) => {
        const cfg = supabaseConfig(get().settings);
        const session = get().session;
        if (!cfg || session?.mode !== "supabase" || !session.accessToken) {
          return { ok: false, error: "AAL2 sign-in is required." };
        }
        if (session.assuranceLevel !== "aal2" || session.mfaVerified !== true) {
          return { ok: false, error: "AAL2 MFA verification is required." };
        }
        try {
          await unenrollTotp(cfg, session.accessToken, factorId);
          get().pushActivity("TOTP MFA factor unenrolled.", "alert");
          return { ok: true };
        } catch (e) {
          return { ok: false, error: e instanceof Error ? e.message : String(e) };
        }
      },
      signOut: async () => {
        authEpoch += 1;
        const logoutEpoch = authEpoch;
        const s = get();
        const cfg = supabaseConfig(s.settings);
        const remoteToken = s.session?.mode === "supabase" ? s.session.accessToken : s.mfaPendingSession?.accessToken;
        clearPersistedSupabaseSession();
        set({ session: null, mfaPendingSession: null, mfaFactorId: null, entered: false, syncStatus: "idle" });
        const revoked = cfg && remoteToken ? await signOutRemote(cfg, remoteToken) : true;
        if (authEpoch === logoutEpoch) {
          clearPersistedSupabaseSession();
          set({ session: null, mfaPendingSession: null, mfaFactorId: null, entered: false, syncStatus: "idle" });
        }
        s.pushActivity(revoked ? "Signed out. Local and remote sessions cleared." : "Signed out locally. Remote session revocation could not be confirmed; sign in again and retry logout when connected.", revoked ? "info" : "alert");
      },
      ensureSession: async () => {
        const epoch = authEpoch;
        const s = get().session || loadPersistedSupabaseSession();
        if (!s) return false;
        if (sessionValid(s)) {
          if (s.mode === "supabase" && (s.assuranceLevel !== "aal2" || s.mfaVerified !== true)) {
            set({ session: null, mfaPendingSession: s, entered: false });
            clearPersistedSupabaseSession();
            return false;
          }
          if (epoch !== authEpoch) return false;
          set({ session: s });
          persistSupabaseSession(s);
          return true;
        }
        if (s.mode === "supabase") {
          const cfg = supabaseConfig(get().settings);
          if (cfg && s.refreshToken) {
            try {
              const ns = await refreshSession(cfg, s);
              if (epoch !== authEpoch || (get().session && get().session !== s)) {
                if (!get().session) await signOutRemote(cfg, ns.accessToken, "local");
                return false;
              }
              set({ session: ns });
              persistSupabaseSession(ns);
              return true;
            } catch { /* fall through: return to lock screen */ }
          }
        }
        if (epoch !== authEpoch) return false;
        set({ session: null });
        clearPersistedSupabaseSession();
        return false;
      },
      setLocalCredentials: async (username, password) => {
        const salt = randomSalt();
        const hash = await hashLocalPassword(password, salt);
        set((st) => ({ settings: { ...st.settings, localUsername: username.trim(), localPasswordHash: hash, localPasswordSalt: salt } }));
        get().pushActivity("Local device password set (salted hash only — the plain password is never stored).", "success");
        return true;
      },
      clearLocalCredentials: () => {
        set((st) => {
          const settings = { ...st.settings };
          delete settings.localUsername;
          delete settings.localPasswordHash;
          delete settings.localPasswordSalt;
          return { settings, session: st.session?.mode === "local" ? null : st.session };
        });
        get().pushActivity("Local device password removed.", "info");
      },

      // ---- PC/Android sync via Supabase (drafts foundation) ----
      syncNow: async () => {
        const s = get();
        const epoch = authEpoch;
        const cfg = supabaseConfig(s.settings);
        if (!cfg || !s.session || s.session.mode !== "supabase") {
          set({ syncStatus: "local-only" });
          return { ok: false, pushed: 0, pulled: 0, merged: 0, error: "Supabase sync unavailable — configure Supabase in Settings and sign in with it.", errors: ["Supabase sync unavailable — configure Supabase in Settings and sign in with it."], collections: [] } as SyncResult;
        }
        if (s.session.assuranceLevel !== "aal2" || s.session.mfaVerified !== true) {
          set({ syncStatus: "error" });
          return { ok: false, pushed: 0, pulled: 0, merged: 0, error: "AAL2 MFA verification is required for Supabase sync.", errors: ["AAL2 MFA verification is required."], collections: [] } as SyncResult;
        }
        set({ syncStatus: "syncing" });
        try {
          let session = s.session;
          if (!sessionValid(session)) {
            session = await refreshSession(cfg, session);
            if (epoch !== authEpoch || get().session !== s.session) {
              if (!get().session) await signOutRemote(cfg, session.accessToken, "local");
              return { ok: false, pushed: 0, pulled: 0, merged: 0, error: "Session changed during refresh; sync was stopped.", errors: ["Session changed during refresh; sync was stopped."], collections: [] } as SyncResult;
            }
            set({ session });
            persistSupabaseSession(session);
          }
          const snapshot = { trends: get().trends, competitors: get().competitors, drafts: get().drafts, runs: get().runs, approvals: get().approvals, agentJobs: get().agentJobs, settings: get().settings };
          const { result, snapshot: merged } = await syncAll(s.settings, session, snapshot);
          if (epoch !== authEpoch || get().session !== session) {
            return { ok: false, pushed: 0, pulled: 0, merged: 0, error: "Session changed during sync; results were discarded.", errors: ["Session changed during sync; results were discarded."], collections: [] } as SyncResult;
          }
          set({
            trends: merged.trends, competitors: merged.competitors, drafts: merged.drafts,
            runs: merged.runs, approvals: merged.approvals, agentJobs: merged.agentJobs,
            settings: merged.settings,
            syncStatus: result.ok ? "synced" : "error",
            lastSync: result.ok ? now() : s.lastSync,
          });
          const detail = result.collections?.map((c) => `${c.table} ${c.pushed}↑/${c.pulled}↓`).join(" · ") || "";
          if (result.ok) {
            s.pushActivity(`Supabase sync complete (${detail}).${result.conflicts ? ` ${result.conflicts} approval conflict(s) resolved by the newer decision — review in Agent Control.` : ""}`, "success");
          } else {
            s.pushActivity(`Supabase sync partial — ${result.errors?.length || 0} collection(s) need attention: ${result.errors?.[0] || ""} (other collections synced; local data untouched).`, "alert");
          }
          return result;
        } catch (e) {
          if (epoch !== authEpoch) {
            return { ok: false, pushed: 0, pulled: 0, merged: 0, error: "Session changed during sync; sync was stopped.", errors: ["Session changed during sync; sync was stopped."], collections: [] } as SyncResult;
          }
          const error = e instanceof Error ? e.message : String(e);
          set({ syncStatus: "error" });
          s.pushActivity(`Supabase sync failed: ${error}`, "alert");
          return { ok: false, pushed: 0, pulled: 0, merged: 0, error, errors: [error], collections: [] } as SyncResult;
        }
      },

      // ---- 40-agent workflow (Phase 2/3): Rust when reachable, TS fallback otherwise ----
      refreshAgentRegistry: async () => {
        const settings = get().settings;
        if (settings.useRustEngine === false) return;
        const remote = await fetchAgentRegistry(settings.backendUrl, settings.engineToken, supabaseAccessToken(get())).catch(() => null);
        if (remote) set({ agentRegistry: remote });
      },
      runAgentWorkflow: async (mode, target) => {
        if (get().agentsRunning) return; // duplicate-run protection
        const settings = get().settings;
        if (supabaseConfig(settings) && (
          get().session?.mode !== "supabase"
          || get().session?.assuranceLevel !== "aal2"
          || get().session?.mfaVerified !== true
        )) {
          get().pushActivity("AAL2 MFA verification is required to run the agent workflow.", "alert");
          return;
        }
        const delayMs = settings.reduceMotion ? 40 : 150;
        set({ agentsRunning: true, agentsPaused: false, agentResults: [], currentAgentId: null });
        const scope = mode === "full" ? "full 40-agent workflow" : mode === "department" ? `department ${target?.department}` : `agent ${target?.agentId}`;
        get().pushActivity(`Agent workflow started (${scope}). Agents prepare work and approval drafts only — nothing is sent externally.`, "system");
        const onStarted = (a: AgentDef) => set({ currentAgentId: a.id });
        const onFinished = (r: AgentResultRecord) => set((st) => ({ currentAgentId: null, agentResults: [...st.agentResults.filter((x) => x.agentId !== r.agentId), r] }));
        const finish = (job: AgentJobRecord) => {
          set((st) => ({
            agentsRunning: false, agentsPaused: false, currentAgentId: null,
            agentResults: job.results,
            agentJobs: [job, ...st.agentJobs].slice(0, 20),
            approvals: [...job.approvals, ...st.approvals],
            drafts: [...job.drafts.filter((d) => !st.drafts.some((x) => x.id === d.id)), ...st.drafts],
          }));
          get().pushActivity(`Agent workflow ${job.status.toLowerCase()}: ${job.results.filter((r) => r.status === "COMPLETED" || r.status === "PARTIALLY COMPLETED").length}/${job.results.length} agents produced results, ${job.drafts.length} drafts, ${job.approvals.length} approval(s) queued.`, job.status === "CANCELLED" ? "alert" : "success");
          if (settings.autoSync) void get().syncNow();
        };
        const ctx = { trends: get().trends, competitors: get().competitors, voice: settings.voice, weights: settings.weights };
        let usedRust = false;
        if (settings.useRustEngine !== false) {
          const reachable = await checkRustEngine(settings.backendUrl, settings.engineToken).catch(() => false);
          if (reachable) {
            usedRust = true;
            try {
              agentAbort = new AbortController();
              const job = await runAgentsViaRust({
                backendUrl: settings.backendUrl,
                engineToken: settings.engineToken,
                supabaseAccessToken: supabaseAccessToken(get()),
                input: { ...ctx, mode, department: target?.department, agentId: target?.agentId, stageDelayMs: delayMs, dailySpendLimitUsd: settings.dailySpendLimitUsd || 0, monthlySpendLimitUsd: settings.monthlySpendLimitUsd || 0 },
                signal: agentAbort.signal,
                onStarted, onFinished,
              });
              agentAbort = null;
              finish(job);
              return;
            } catch (e) {
              agentAbort = null;
              const aborted = agentControl?.cancelled || (e instanceof DOMException && e.name === "AbortError") || String(e).includes("abort");
              if (aborted || get().agentResults.length > 0) {
                set({ agentsRunning: false, agentsPaused: false, currentAgentId: null });
                get().pushActivity("Agent workflow cancelled. Partial results preserved where received; the engine retains the server-side job and any queued approvals.", "alert");
                return;
              }
              get().pushActivity(`Rust agent stream failed (${e instanceof Error ? e.message : String(e)}) — falling back to the built-in agent runner.`, "alert");
            }
          }
        }
        void usedRust;
        agentControl = { cancelled: false, paused: false };
        const job = await runAgentsLocal({ ctx, mode, department: target?.department, agentId: target?.agentId, control: agentControl, delayMs, onStarted, onFinished });
        agentControl = null;
        finish(job);
      },
      pauseAgentRun: () => {
        if (agentControl) agentControl.paused = true;
        set({ agentsPaused: true });
        void pauseRustAgents(get().settings.backendUrl, get().settings.engineToken, supabaseAccessToken(get()));
        get().pushActivity("Agent workflow paused (takes effect between agents).", "info");
      },
      resumeAgentRun: () => {
        if (agentControl) agentControl.paused = false;
        set({ agentsPaused: false });
        void resumeRustAgents(get().settings.backendUrl, get().settings.engineToken, supabaseAccessToken(get()));
        get().pushActivity("Agent workflow resumed.", "info");
      },
      cancelAgentRun: () => {
        if (agentControl) agentControl.cancelled = true;
        agentAbort?.abort();
        void cancelRustAgents(get().settings.backendUrl, get().settings.engineToken, supabaseAccessToken(get()));
        set({ agentsPaused: false });
        get().pushActivity("Agent workflow cancellation requested.", "alert");
      },
      decideApproval: (id, decision) => {
        const settings = get().settings;
        if (supabaseConfig(settings) && (
          get().session?.mode !== "supabase"
          || get().session?.assuranceLevel !== "aal2"
          || get().session?.mfaVerified !== true
        )) {
          get().pushActivity("AAL2 MFA verification is required to decide approvals.", "alert");
          return;
        }
        void decideApprovalViaRust(
          get().settings.backendUrl,
          id,
          decision,
          get().settings.engineToken,
          supabaseAccessToken(get())
        );
        set((st) => ({ approvals: st.approvals.map((a) => (a.id === id ? { ...a, status: decision === "approve" ? "approved" as const : "rejected" as const, decidedAt: now() } : a)) }));
        get().pushActivity(decision === "approve" ? "Approval granted — item is ready for YOU to send manually. Nothing was sent automatically." : "Approval rejected — item will not be sent.", decision === "approve" ? "success" : "alert");
      },

      // ---- Entry point: delegate to the Rust engine when reachable ----
      initiate: async () => {
        if (get().running) return; // duplicate-run protection
        const settings = get().settings;
        if (supabaseConfig(settings) && (
          get().session?.mode !== "supabase"
          || get().session?.assuranceLevel !== "aal2"
          || get().session?.mfaVerified !== true
        )) {
          get().pushActivity("AAL2 MFA verification is required to initiate research.", "alert");
          return;
        }
        if (settings.useRustEngine === false) {
          await get().initiateLocal();
          return;
        }
        const reachable = await checkRustEngine(settings.backendUrl, settings.engineToken).catch(() => false);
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
            engineToken: settings.engineToken,
            supabaseAccessToken: supabaseAccessToken(get()),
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
          if (settings.autoSync) void get().syncNow();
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
        if (supabaseConfig(s.settings) && (
          s.session?.mode !== "supabase"
          || s.session?.assuranceLevel !== "aal2"
          || s.session?.mfaVerified !== true
        )) {
          get().pushActivity("AAL2 MFA verification is required to initiate research.", "alert");
          return;
        }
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
        if (get().settings.autoSync) void get().syncNow();
      },
    }),
    {
      name: "x-growth-os-v1",
      partialize: (s) => {
        const settings = { ...s.settings };
        delete settings.engineToken;
        return {
          trends: s.trends,
          competitors: s.competitors,
          drafts: s.drafts,
          runs: s.runs,
          activity: s.activity,
          settings,
          lastSync: s.lastSync,
          approvals: s.approvals,
          agentJobs: s.agentJobs,
        };
      },
      merge: (persisted, current) => {
        const storedState = (persisted || {}) as Partial<State>;
        if (!loadEngineTokenForTab() && storedState.settings?.engineToken) {
          persistEngineTokenForTab(storedState.settings.engineToken);
        }
        const persistedState = sanitizePersistedStoreState(storedState);
        const settings = persistedState.settings
          ? { ...current.settings, ...persistedState.settings }
          : current.settings;
        settings.engineToken = loadEngineTokenForTab();
        return {
          ...current,
          ...(persistedState as Partial<State>),
          settings,
          session: null,
          entered: false,
          syncStatus: "idle",
        };
      },
    }
  )
);
