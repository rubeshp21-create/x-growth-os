// PC/Android synchronisation (Phase 1 drafts foundation → Phase 5 full).
//
// Source of truth when Supabase is configured: shared Postgres tables
// (owner-only RLS). Browsers/APK keep localStorage as an offline cache;
// sync merges both ways on demand (Settings/Integrations "Sync now",
// after sign-in, and optionally after each completed agent/pipeline run
// when autoSync is on).
//
// Collections synced: drafts, trends, competitors, research runs,
// approvals, agent jobs, and (sanitized) settings.
// Conflict rules (single owner):
//  * Versioned records (drafts/trends/competitors): newer `updatedAt` wins.
//  * Immutable records (runs, agent jobs): union by id.
//  * Approvals: a decided record beats a pending one; if both devices
//    decided differently, the newer decision wins and the conflict is
//    COUNTED and surfaced in the sync result/activity log — never silent.
//  * Settings: whole-object last-write-wins by `settings.updatedAt`;
//    device fields (Supabase URL/key, local gate credentials) always stay
//    on the local device and are never uploaded.
// A collection whose table is missing (e.g. migration 0002 not yet run)
// fails independently — other collections still sync, and the error is
// reported in the result instead of aborting the whole sync.
import type {
  AgentJobRecord, AppSettings, ApprovalItem, AuthSession, Competitor,
  Draft, ResearchRun, Trend,
} from "../types";
import { restSelect, restUpsert, supabaseConfig, type SupabaseConfig } from "./supabase";
import { stripSecrets } from "./backup";

export interface SyncResult {
  ok: boolean;
  pushed: number;
  pulled: number;
  merged: number;
  error?: string;
  conflicts?: number;
  errors?: string[];
  collections?: CollectionSyncResult[];
}

export interface CollectionSyncResult {
  table: string;
  pushed: number;
  pulled: number;
  merged: number;
  conflicts: number;
  error?: string;
}

function parseTs(v?: string): number {
  const t = v ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? 0 : t;
}

const draftTs = (d: Draft) => parseTs(d.updatedAt) || parseTs(d.createdAt);
const trendTs = (t: Trend) => parseTs(t.updatedAt) || parseTs(t.discoveredAt);
const competitorTs = (c: Competitor) => parseTs(c.updatedAt) || parseTs(c.addedAt);

/** Union by id; the copy with the newer timestamp (per `tsOf`) wins. */
export function mergeVersioned<T extends { id: string }>(local: T[], remote: T[], tsOf: (item: T) => number): T[] {
  const byId = new Map<string, T>();
  for (const item of local) byId.set(item.id, item);
  for (const item of remote) {
    const existing = byId.get(item.id);
    if (!existing || tsOf(item) >= tsOf(existing)) byId.set(item.id, item);
  }
  return [...byId.values()];
}

/** Drafts merge (newer updatedAt wins) — kept from Phase 1, sorted newest first. */
export function mergeDrafts(local: Draft[], remote: Draft[]): Draft[] {
  return mergeVersioned(local, remote, draftTs).sort((a, b) => draftTs(b) - draftTs(a));
}

/** Union by id for immutable records (runs, agent jobs); local copy wins ties. */
export function mergeById<T extends { id: string }>(local: T[], remote: T[]): T[] {
  const byId = new Map<string, T>();
  for (const item of remote) byId.set(item.id, item);
  for (const item of local) byId.set(item.id, item);
  return [...byId.values()];
}

/**
 * Approvals merge with conflict surfacing:
 * decided beats pending; differing decisions conflict (newer decidedAt wins).
 */
export function mergeApprovals(local: ApprovalItem[], remote: ApprovalItem[]): { merged: ApprovalItem[]; conflicts: number } {
  let conflicts = 0;
  const byId = new Map<string, ApprovalItem>();
  for (const item of local) byId.set(item.id, item);
  for (const item of remote) {
    const existing = byId.get(item.id);
    if (!existing) { byId.set(item.id, item); continue; }
    if (existing.status === item.status) {
      if (parseTs(item.decidedAt) > parseTs(existing.decidedAt)) byId.set(item.id, item);
      continue;
    }
    if (existing.status === "pending") { byId.set(item.id, item); continue; }
    if (item.status === "pending") continue;
    // Both decided, differently: a real conflict — newer decision wins, counted.
    conflicts++;
    if (parseTs(item.decidedAt) >= parseTs(existing.decidedAt)) byId.set(item.id, item);
  }
  return { merged: [...byId.values()], conflicts };
}

const DEVICE_SETTING_FIELDS = ["supabaseUrl", "supabaseAnonKey", "localUsername", "localPasswordHash", "localPasswordSalt", "engineToken"] as const;

/** Settings subset that may leave the device: secrets stripped, device fields removed. */
export function sanitizeSyncSettings(settings: AppSettings): AppSettings {
  const clean = stripSecrets(settings) as AppSettings;
  const out: AppSettings = { ...clean };
  for (const f of DEVICE_SETTING_FIELDS) delete (out as unknown as Record<string, unknown>)[f];
  return out;
}

/** Last-write-wins settings merge; device fields always come from local. */
export function mergeSettings(local: AppSettings, remote: AppSettings | null): AppSettings {
  if (!remote) return local;
  const lt = parseTs(local.updatedAt);
  const rt = parseTs(remote.updatedAt);
  const base: AppSettings = rt > lt ? { ...sanitizeSyncSettings(remote) } : { ...local };
  const fromLocal = local as unknown as Record<string, unknown>;
  const into = base as unknown as Record<string, unknown>;
  for (const f of DEVICE_SETTING_FIELDS) {
    if (fromLocal[f] !== undefined) into[f] = fromLocal[f];
    else delete into[f];
  }
  return base;
}

interface Row {
  client_id: string;
  payload: unknown;
  status: string | null;
  updated_at: string;
}

interface CollectionOpts<T extends { id: string }> {
  table: string;
  tsOf: (item: T) => number;
  statusOf?: (item: T) => string | undefined;
  merge: (local: T[], remote: T[]) => { merged: T[]; conflicts: number };
}

const isoOf = (ms: number) => (ms > 0 ? new Date(ms).toISOString() : new Date().toISOString());

async function syncCollection<T extends { id: string }>(
  cfg: SupabaseConfig,
  token: string,
  ownerId: string,
  localItems: T[],
  opts: CollectionOpts<T>
): Promise<{ result: CollectionSyncResult; merged: T[] }> {
  const nowIso = new Date().toISOString();
  const rows = localItems.map((item) => ({
    owner_id: ownerId,
    client_id: item.id,
    payload: item,
    status: opts.statusOf?.(item) ?? null,
    updated_at: isoOf(opts.tsOf(item)) === nowIso ? nowIso : isoOf(opts.tsOf(item)),
  }));
  // Push in chunks to keep request payloads modest on slow connections.
  for (let i = 0; i < rows.length; i += 100) {
    await restUpsert(cfg, token, opts.table, rows.slice(i, i + 100), "owner_id,client_id");
  }
  const remoteRows = await restSelect<Row>(
    cfg,
    token,
    opts.table,
    `owner_id=eq.${encodeURIComponent(ownerId)}&select=client_id,payload,status,updated_at&order=updated_at.desc&limit=1000`
  );
  const remoteItems = remoteRows
    .map((r) => r.payload)
    .filter((x): x is T => !!x && typeof x === "object" && typeof (x as { id?: unknown }).id === "string");
  const { merged, conflicts } = opts.merge(localItems, remoteItems);
  return {
    result: { table: opts.table, pushed: rows.length, pulled: remoteItems.length, merged: merged.length, conflicts },
    merged,
  };
}

export interface SyncSnapshot {
  trends: Trend[];
  competitors: Competitor[];
  drafts: Draft[];
  runs: ResearchRun[];
  approvals: ApprovalItem[];
  agentJobs: AgentJobRecord[];
  settings: AppSettings;
}

function guard(settings: AppSettings, session: AuthSession): string | null {
  if (!supabaseConfig(settings)) return "Supabase is not configured (Settings → Supabase).";
  if (session.mode !== "supabase" || !session.accessToken) return "Sign in with Supabase to sync. Local sessions cannot sync.";
  if (session.assuranceLevel !== "aal2" || session.mfaVerified !== true) return "AAL2 MFA verification is required for Supabase sync.";
  if (!session.userId) return "Session is missing the user id — please sign out and sign in again.";
  return null;
}

/** Full PC/Android sync across all collections (Phase 5). */
export async function syncAll(
  settings: AppSettings,
  session: AuthSession,
  snap: SyncSnapshot
): Promise<{ result: SyncResult; snapshot: SyncSnapshot }> {
  const cfg = supabaseConfig(settings);
  const problem = guard(settings, session);
  if (!cfg || problem || !session.accessToken || !session.userId) {
    return {
      result: { ok: false, pushed: 0, pulled: 0, merged: 0, error: problem || "Supabase sync unavailable.", errors: problem ? [problem] : [], collections: [] },
      snapshot: snap,
    };
  }
  const token = session.accessToken;
  const ownerId = session.userId;
  const collections: CollectionSyncResult[] = [];
  const errors: string[] = [];
  const out: SyncSnapshot = { ...snap };

  const run = async <T extends { id: string }>(opts: CollectionOpts<T>, local: T[], apply: (merged: T[]) => void) => {
    try {
      const { result, merged } = await syncCollection(cfg, token, ownerId, local, opts);
      collections.push(result);
      apply(merged);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      collections.push({ table: opts.table, pushed: 0, pulled: 0, merged: local.length, conflicts: 0, error: msg });
      errors.push(`${opts.table}: ${msg}`);
    }
  };

  await run<Draft>(
    { table: "drafts", tsOf: draftTs, statusOf: (d) => d.status, merge: (l, r) => ({ merged: mergeDrafts(l, r), conflicts: 0 }) },
    snap.drafts,
    (merged) => { out.drafts = merged; }
  );
  await run<Trend>(
    { table: "trends", tsOf: trendTs, statusOf: (t) => t.category, merge: (l, r) => ({ merged: mergeVersioned(l, r, trendTs), conflicts: 0 }) },
    snap.trends,
    (merged) => { out.trends = merged; }
  );
  await run<Competitor>(
    { table: "competitors", tsOf: competitorTs, statusOf: undefined, merge: (l, r) => ({ merged: mergeVersioned(l, r, competitorTs), conflicts: 0 }) },
    snap.competitors,
    (merged) => { out.competitors = merged; }
  );
  await run<ResearchRun>(
    { table: "content_history", tsOf: (r) => parseTs(r.completedAt) || parseTs(r.startedAt), statusOf: (r) => r.status, merge: (l, r) => ({ merged: mergeById(l, r), conflicts: 0 }) },
    snap.runs,
    (merged) => { out.runs = merged; }
  );
  await run<ApprovalItem>(
    { table: "approvals", tsOf: (a) => parseTs(a.decidedAt) || parseTs(a.createdAt), statusOf: (a) => a.status, merge: mergeApprovals },
    snap.approvals,
    (merged) => { out.approvals = merged; }
  );
  await run<AgentJobRecord>(
    { table: "agent_jobs", tsOf: (j) => parseTs(j.completedAt) || parseTs(j.startedAt), statusOf: (j) => j.status, merge: (l, r) => ({ merged: mergeById(l, r), conflicts: 0 }) },
    snap.agentJobs,
    (merged) => { out.agentJobs = merged; }
  );

  // Settings (sanitized; requires migration 0002 — fails independently).
  try {
    const clean = sanitizeSyncSettings(snap.settings);
    await restUpsert(cfg, token, "settings", [{
      owner_id: ownerId,
      client_id: "owner-settings",
      payload: clean,
      status: null,
      updated_at: isoOf(parseTs(snap.settings.updatedAt)),
    }], "owner_id,client_id");
    const rows = await restSelect<Row>(cfg, token, "settings", `owner_id=eq.${encodeURIComponent(ownerId)}&client_id=eq.owner-settings&select=client_id,payload,status,updated_at&limit=1`);
    const remoteSettings = (rows[0]?.payload ?? null) as AppSettings | null;
    out.settings = mergeSettings(snap.settings, remoteSettings);
    collections.push({ table: "settings", pushed: 1, pulled: rows.length ? 1 : 0, merged: 1, conflicts: 0 });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    collections.push({ table: "settings", pushed: 0, pulled: 0, merged: 1, conflicts: 0, error: msg });
    errors.push(`settings: ${msg}`);
  }

  const pushed = collections.reduce((n, c) => n + c.pushed, 0);
  const pulled = collections.reduce((n, c) => n + c.pulled, 0);
  const conflicts = collections.reduce((n, c) => n + c.conflicts, 0);
  return {
    result: {
      ok: errors.length === 0,
      pushed,
      pulled,
      merged: out.drafts.length,
      conflicts,
      errors,
      collections,
      error: errors[0],
    },
    snapshot: out,
  };
}

/** Drafts-only sync (Phase 1 API retained for compatibility). */
export async function syncDrafts(
  settings: AppSettings,
  session: AuthSession,
  localDrafts: Draft[],
  snap?: SyncSnapshot
): Promise<{ result: SyncResult; merged: Draft[] }> {
  const full: SyncSnapshot = snap ?? {
    trends: [], competitors: [], drafts: localDrafts, runs: [], approvals: [], agentJobs: [], settings,
  };
  const { result, snapshot } = await syncAll(settings, session, full);
  return { result, merged: snapshot.drafts };
}
