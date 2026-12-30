// Versioned backup export / restore with validation.
// Rules (Phase 1 requirements):
//  - Backups NEVER contain passwords, tokens, API keys, or session data.
//  - A backup is validated (parse + schema-version + shape checks) before
//    restore proceeds; invalid backups are rejected, never partially applied.
//  - v1 backups (flat shape from v1.0.0) remain restorable.
import type { AppSettings } from "../types";

export const BACKUP_APP = "x-growth-os";
export const BACKUP_SCHEMA_VERSION = 2;
export const SUPPORTED_BACKUP_VERSIONS: number[] = [1, 2];

const SECRET_KEY = /(password|passwd|secret|token|apikey|api_key|anonkey|anon_key|bearer|session|credential)/i;

/** Deep-copy a value dropping any key that looks like a credential. */
export function stripSecrets<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => stripSecrets(v)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY.test(k)) continue;
      out[k] = stripSecrets(v);
    }
    return out as T;
  }
  return value;
}

export function sanitizeSettings(settings: AppSettings): AppSettings {
  return stripSecrets(settings);
}

export interface BackupPayload {
  /** null when the backup file did not contain the section at all. */
  trends: unknown[] | null;
  competitors: unknown[] | null;
  drafts: unknown[] | null;
  runs: unknown[] | null;
  settings: AppSettings | null;
}

export interface BackupFile {
  app: typeof BACKUP_APP;
  schemaVersion: number;
  exportedAt: string;
  counts: { trends: number; competitors: number; drafts: number; runs: number };
  data: BackupPayload;
}

export function buildBackup(input: {
  trends: unknown[];
  competitors: unknown[];
  drafts: unknown[];
  runs: unknown[];
  settings: AppSettings;
}): BackupFile {
  const clean = stripSecrets(input);
  return {
    app: BACKUP_APP,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    counts: {
      trends: input.trends.length,
      competitors: input.competitors.length,
      drafts: input.drafts.length,
      runs: input.runs.length,
    },
    data: {
      trends: clean.trends,
      competitors: clean.competitors,
      drafts: clean.drafts,
      runs: clean.runs,
      settings: clean.settings,
    },
  };
}

export interface BackupValidation {
  ok: boolean;
  version: number | null;
  errors: string[];
  warnings: string[];
  /** Normalized payload when ok (secrets already stripped). */
  payload: BackupPayload | null;
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === "object" && !Array.isArray(x);
}

function checkDrafts(drafts: unknown[], errors: string[]) {
  drafts.forEach((d, i) => {
    if (!isRecord(d) || typeof d.id !== "string" || typeof d.text !== "string") {
      errors.push(`drafts[${i}] is missing required id/text fields`);
    }
  });
}

function checkTrends(trends: unknown[], errors: string[]) {
  trends.forEach((t, i) => {
    if (!isRecord(t) || typeof t.id !== "string" || typeof t.topic !== "string") {
      errors.push(`trends[${i}] is missing required id/topic fields`);
    }
  });
}

/**
 * Validate an unknown parsed-JSON backup. Accepts:
 *  - v2: { app, schemaVersion: 2, data: { trends, competitors, drafts, runs, settings } }
 *  - v1: { version: 1, trends, competitors, drafts, runs, settings } (flat, pre-agent-upgrade)
 */
export function validateBackup(input: unknown): BackupValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isRecord(input)) {
    return { ok: false, version: null, errors: ["Backup file is not a JSON object."], warnings, payload: null };
  }

  const rawVersion = typeof input.schemaVersion === "number" ? input.schemaVersion : typeof input.version === "number" ? input.version : null;
  if (rawVersion === null) {
    errors.push("Backup has no schema version (schemaVersion/version). Refusing to restore an unversioned file.");
    return { ok: false, version: null, errors, warnings, payload: null };
  }
  if (!SUPPORTED_BACKUP_VERSIONS.includes(rawVersion)) {
    errors.push(`Unsupported backup schema version ${rawVersion}. Supported: ${SUPPORTED_BACKUP_VERSIONS.join(", ")}.`);
    return { ok: false, version: rawVersion, errors, warnings, payload: null };
  }
  if (input.app !== undefined && input.app !== BACKUP_APP) {
    warnings.push(`Backup app marker is "${String(input.app)}" (expected "${BACKUP_APP}") — proceeding cautiously.`);
  }

  const src: Record<string, unknown> = rawVersion >= 2 && isRecord(input.data) ? input.data : input;

  const trends = Array.isArray(src.trends) ? src.trends : null;
  const competitors = Array.isArray(src.competitors) ? src.competitors : null;
  const drafts = Array.isArray(src.drafts) ? src.drafts : null;
  const runs = Array.isArray(src.runs) ? src.runs : null;
  if (src.trends !== undefined && !Array.isArray(src.trends)) errors.push("trends must be an array.");
  if (src.drafts !== undefined && !Array.isArray(src.drafts)) errors.push("drafts must be an array.");
  if (src.competitors !== undefined && !Array.isArray(src.competitors)) errors.push("competitors must be an array.");
  if (src.runs !== undefined && !Array.isArray(src.runs)) errors.push("runs must be an array.");
  checkDrafts(drafts ?? [], errors);
  checkTrends(trends ?? [], errors);

  const settings = isRecord(src.settings) ? (stripSecrets(src.settings) as unknown as AppSettings) : null;

  if (errors.length) return { ok: false, version: rawVersion, errors, warnings, payload: null };
  return {
    ok: true,
    version: rawVersion,
    errors,
    warnings,
    payload: { trends, competitors, drafts, runs, settings },
  };
}

export function containsSecretMaterial(text: string): boolean {
  return SECRET_KEY.test(text);
}
