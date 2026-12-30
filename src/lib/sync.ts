// PC/Android synchronisation foundation (Phase 1).
// Source of truth when configured: Supabase Postgres (shared tables,
// owner-only RLS). Browsers/APK keep localStorage as an offline cache.
// This module currently syncs Drafts (the core owner-created content);
// trends/competitors/runs follow the same pattern in later phases.
//
// Conflict rule (single owner, last-write-wins): records are merged by id;
// the copy with the newer `updatedAt` wins. Diverged copies are never
// silently dropped — the loser is replaced only by a strictly newer record.
import type { AppSettings, AuthSession, Draft } from "../types";
import { restSelect, restUpsert, supabaseConfig } from "./supabase";

export interface SyncResult {
  ok: boolean;
  pushed: number;
  pulled: number;
  merged: number;
  error?: string;
}

function ts(d: Draft): number {
  const t = Date.parse(d.updatedAt || d.createdAt || "");
  return Number.isNaN(t) ? 0 : t;
}

/** Pure merge used by both the store and tests. Union by id, newer wins. */
export function mergeDrafts(local: Draft[], remote: Draft[]): Draft[] {
  const byId = new Map<string, Draft>();
  for (const d of local) byId.set(d.id, d);
  for (const r of remote) {
    const existing = byId.get(r.id);
    if (!existing || ts(r) >= ts(existing)) byId.set(r.id, r);
  }
  return [...byId.values()].sort((a, b) => ts(b) - ts(a));
}

interface DraftRow {
  client_id: string;
  payload: Draft;
  status: string;
  updated_at: string;
}

/** Push local drafts to Supabase and pull remote ones, returning the merge. */
export async function syncDrafts(
  settings: AppSettings,
  session: AuthSession,
  localDrafts: Draft[]
): Promise<{ result: SyncResult; merged: Draft[] }> {
  const cfg = supabaseConfig(settings);
  if (!cfg) return { result: { ok: false, pushed: 0, pulled: 0, merged: 0, error: "Supabase is not configured (Settings → Supabase)." }, merged: localDrafts };
  if (session.mode !== "supabase" || !session.accessToken) {
    return { result: { ok: false, pushed: 0, pulled: 0, merged: 0, error: "Sign in with Supabase to sync. Local sessions cannot sync." }, merged: localDrafts };
  }
  if (!session.userId) {
    return { result: { ok: false, pushed: 0, pulled: 0, merged: 0, error: "Session is missing the user id — please sign out and sign in again." }, merged: localDrafts };
  }
  const ownerId = session.userId;
  const nowIso = () => new Date().toISOString();

  const rows = localDrafts.map((d) => ({
    owner_id: ownerId,
    client_id: d.id,
    payload: d,
    status: d.status,
    updated_at: d.updatedAt || d.createdAt || nowIso(),
  }));
  await restUpsert(cfg, session.accessToken, "drafts", rows, "owner_id,client_id");

  const remoteRows = await restSelect<DraftRow>(
    cfg,
    session.accessToken,
    "drafts",
    `owner_id=eq.${ownerId}&select=client_id,payload,status,updated_at&order=updated_at.desc&limit=500`
  );
  const remoteDrafts = remoteRows
    .map((r) => r.payload)
    .filter((d): d is Draft => !!d && typeof d.id === "string" && typeof d.text === "string");

  const merged = mergeDrafts(localDrafts, remoteDrafts);
  return {
    result: { ok: true, pushed: rows.length, pulled: remoteDrafts.length, merged: merged.length },
    merged,
  };
}
