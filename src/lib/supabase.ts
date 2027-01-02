// Supabase REST client (no SDK dependency — plain fetch against the
// PostgREST/Auth APIs). This keeps the bundle small for modest hardware
// and works identically in the browser, the PWA, and the Capacitor APK.
//
// Security model: the anon key is publishable by design; every table has
// Row Level Security restricting rows to the authenticated owner
// (auth.uid() = owner_id). The service-role key is NEVER used here.
import type { AppSettings, AuthSession } from "../types";

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

const SUPABASE_SESSION_STORAGE_KEY = "x-growth-os-supabase-session-v1";

function isLocalDevelopmentHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "::1") return true;
  return /^127(?:\.\d{1,3}){3}$/.test(host);
}

export function supabaseConfigError(settings: Pick<AppSettings, "supabaseUrl" | "supabaseAnonKey">): string | null {
  const url = (settings.supabaseUrl || "").trim().replace(/\/+$/, "");
  const anonKey = (settings.supabaseAnonKey || "").trim();
  if (!url || !anonKey) return "Supabase is not configured. Set a Project URL and publishable anon key.";
  try {
    const u = new URL(url);
    if (u.username || u.password) return "Invalid Supabase URL: credentials are not allowed.";
    if (u.search || u.hash) return "Invalid Supabase URL: query strings and fragments are not allowed.";
    if (u.pathname !== "" && u.pathname !== "/") return "Invalid Supabase URL: use the project origin only.";
    if (u.protocol === "https:") return null;
    if (u.protocol === "http:" && isLocalDevelopmentHostname(u.hostname)) return null;
    if (u.protocol === "http:") return "Insecure Supabase URL rejected. Remote projects must use HTTPS; HTTP is only allowed for localhost or loopback development.";
    return "Invalid Supabase URL: only HTTPS is accepted for remote projects.";
  } catch {
    return "Invalid Supabase URL.";
  }
}

export function supabaseConfig(settings: Pick<AppSettings, "supabaseUrl" | "supabaseAnonKey">): SupabaseConfig | null {
  if (supabaseConfigError(settings)) return null;
  const url = (settings.supabaseUrl || "").trim().replace(/\/+$/, "");
  const anonKey = (settings.supabaseAnonKey || "").trim();
  return { url, anonKey };
}

export function persistSupabaseSession(session: AuthSession): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(SUPABASE_SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // The app can continue in memory; browser storage may be unavailable.
  }
}

export function loadPersistedSupabaseSession(): AuthSession | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(SUPABASE_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as Partial<AuthSession>;
    if (
      session.mode !== "supabase"
      || typeof session.username !== "string"
      || typeof session.accessToken !== "string"
      || !session.accessToken
      || typeof session.expiresAt !== "number"
      || !Number.isFinite(session.expiresAt)
      || (session.refreshToken !== undefined && typeof session.refreshToken !== "string")
      || (session.userId !== undefined && typeof session.userId !== "string")
    ) return null;
    const validated = session as AuthSession;
    if (validated.mode === "supabase" && (validated.assuranceLevel !== "aal2" || validated.mfaVerified !== true)) return null;
    return validated;
  } catch {
    return null;
  }
}

export function clearPersistedSupabaseSession(): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.removeItem(SUPABASE_SESSION_STORAGE_KEY);
  } catch {
    // The in-memory session is cleared separately.
  }
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number; // seconds
  token_type?: string;
  user?: { id: string; email?: string };
}

export interface MfaFactor {
  id: string;
  friendly_name?: string;
  factor_type: "totp";
  status: "verified" | "unverified";
  created_at?: string;
  updated_at?: string;
}

export interface TotpEnrollment {
  id: string;
  totp: {
    qr_code: string;
    secret: string;
  };
}

export interface MfaChallenge {
  id: string;
  expires_at: number;
}

export function decodeAal(accessToken?: string): "aal1" | "aal2" | undefined {
  if (!accessToken) return undefined;
  try {
    const payload = accessToken.split(".")[1];
    if (!payload) return undefined;
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const json = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
    const claims = JSON.parse(json) as { aal?: unknown };
    return claims.aal === "aal2" ? "aal2" : claims.aal === "aal1" ? "aal1" : undefined;
  } catch {
    return undefined;
  }
}

function toSession(cfg: SupabaseConfig, mode: AuthSession["mode"], username: string, t: TokenResponse): AuthSession {
  void cfg;
  const assuranceLevel = decodeAal(t.access_token);
  return {
    mode,
    username,
    email: t.user?.email,
    userId: t.user?.id,
    accessToken: t.access_token,
    refreshToken: t.refresh_token,
    assuranceLevel,
    mfaVerified: assuranceLevel === "aal2",
    expiresAt: Date.now() + (t.expires_in ? t.expires_in * 1000 : 3600_000) - 30_000,
  };
}

async function authRequest(cfg: SupabaseConfig, path: string, body: unknown): Promise<TokenResponse> {
  const res = await fetch(`${cfg.url}/auth/v1/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: cfg.anonKey },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg = typeof data?.msg === "string" ? data.msg : typeof data?.message === "string" ? data.message : typeof data?.error_description === "string" ? data.error_description : `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data as unknown as TokenResponse;
}

/** Username sign-in. Supabase Auth is email/password, so the app maps the
 *  owner's username to the configured owner email (Settings → ownerEmail).
 *  Typing a full email address in the username field also works. */
export async function signInWithPassword(
  cfg: SupabaseConfig,
  settings: Pick<AppSettings, "ownerUsername" | "ownerEmail">,
  username: string,
  password: string
): Promise<AuthSession> {
  const u = username.trim();
  let email = u;
  if (!u.includes("@")) {
    const configuredUser = (settings.ownerUsername || "").trim();
    const configuredEmail = (settings.ownerEmail || "").trim();
    if (configuredUser && u.toLowerCase() !== configuredUser.toLowerCase()) {
      throw new Error("Unknown username. This instance has a single owner account — use the configured owner username (Settings) or the owner's email.");
    }
    if (!configuredEmail) {
      throw new Error("Owner email is not configured. In Settings, set the owner's Supabase email so the username can sign in.");
    }
    email = configuredEmail;
  }
  const t = await authRequest(cfg, "token?grant_type=password", { email, password });
  return toSession(cfg, "supabase", u.includes("@") ? (settings.ownerUsername || u) : u, t);
}

export async function refreshSession(cfg: SupabaseConfig, session: AuthSession): Promise<AuthSession> {
  if (!session.refreshToken) throw new Error("No refresh token available — please sign in again.");
  const t = await authRequest(cfg, "token?grant_type=refresh_token", { refresh_token: session.refreshToken });
  return toSession(cfg, "supabase", session.username, t);
}

async function mfaRequest<T>(
  cfg: SupabaseConfig,
  accessToken: string,
  path: string,
  method: "GET" | "POST" | "DELETE",
  body?: unknown
): Promise<T> {
  const res = await fetch(`${cfg.url}/auth/v1/${path}`, {
    method,
    headers: {
      apikey: cfg.anonKey,
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg = typeof data.msg === "string" ? data.msg : typeof data.message === "string" ? data.message : typeof data.error_description === "string" ? data.error_description : `MFA HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

export async function listMfaFactors(cfg: SupabaseConfig, accessToken: string): Promise<MfaFactor[]> {
  const data = await mfaRequest<{ all: MfaFactor[] }>(cfg, accessToken, "factors", "GET");
  return (data.all || []).filter((factor) => factor.factor_type === "totp");
}

export async function enrollTotp(cfg: SupabaseConfig, accessToken: string, friendlyName = "X Growth OS TOTP"): Promise<TotpEnrollment> {
  return mfaRequest<TotpEnrollment>(cfg, accessToken, "factors", "POST", {
    friendly_name: friendlyName,
    factor_type: "totp",
  });
}

export async function unenrollTotp(cfg: SupabaseConfig, accessToken: string, factorId: string): Promise<void> {
  await mfaRequest<unknown>(cfg, accessToken, `factors/${encodeURIComponent(factorId)}`, "DELETE");
}

export async function challengeTotp(cfg: SupabaseConfig, accessToken: string, factorId: string): Promise<MfaChallenge> {
  return mfaRequest<MfaChallenge>(cfg, accessToken, `factors/${encodeURIComponent(factorId)}/challenge`, "POST", {});
}

export async function verifyTotp(
  cfg: SupabaseConfig,
  accessToken: string,
  factorId: string,
  challengeId: string,
  code: string
): Promise<AuthSession> {
  const data = await mfaRequest<TokenResponse>(
    cfg,
    accessToken,
    `factors/${encodeURIComponent(factorId)}/verify`,
    "POST",
    { challenge_id: challengeId, code: code.trim() }
  );
  const result = toSession(cfg, "supabase", "", data);
  if (result.assuranceLevel !== "aal2") throw new Error("MFA verification completed, but the returned session is not AAL2.");
  return result;
}

export async function signOutRemote(
  cfg: SupabaseConfig,
  accessToken?: string,
  scope: "global" | "local" = "global"
): Promise<boolean> {
  if (!accessToken) return false;
  try {
    const path = scope === "local" ? "logout?scope=local" : "logout";
    const res = await fetch(`${cfg.url}/auth/v1/${path}`, {
      method: "POST",
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${accessToken}` },
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Lightweight reachability + key check: GET the OpenAPI root of PostgREST. */
export async function testSupabaseConnection(cfg: SupabaseConfig): Promise<boolean> {
  const res = await fetch(`${cfg.url}/rest/v1/`, { headers: { apikey: cfg.anonKey } });
  return res.ok;
}

function restHeaders(cfg: SupabaseConfig, accessToken?: string, extra?: Record<string, string>): Record<string, string> {
  return {
    apikey: cfg.anonKey,
    Authorization: `Bearer ${accessToken || cfg.anonKey}`,
    "Content-Type": "application/json",
    ...extra,
  };
}

export async function restUpsert(
  cfg: SupabaseConfig,
  accessToken: string,
  table: string,
  rows: Record<string, unknown>[],
  onConflict: string
): Promise<void> {
  if (!rows.length) return;
  const res = await fetch(`${cfg.url}/rest/v1/${table}?on_conflict=${encodeURIComponent(onConflict)}`, {
    method: "POST",
    headers: restHeaders(cfg, accessToken, { Prefer: "resolution=merge-duplicates,return=minimal" }),
    body: JSON.stringify(rows),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Sync push failed (HTTP ${res.status})${text ? `: ${text.slice(0, 200)}` : ""}`);
  }
}

export async function restSelect<T>(
  cfg: SupabaseConfig,
  accessToken: string,
  table: string,
  query: string
): Promise<T[]> {
  const res = await fetch(`${cfg.url}/rest/v1/${table}?${query}`, {
    headers: restHeaders(cfg, accessToken),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Sync pull failed (HTTP ${res.status})${text ? `: ${text.slice(0, 200)}` : ""}`);
  }
  return (await res.json()) as T[];
}

// ---- Local (offline) gate password hashing ----
// Salted SHA-256 via WebCrypto when available; a documented fallback hash
// for non-secure contexts. This is ONLY a casual-access lock for the
// unconfigured demo mode — real authentication is Supabase Auth above.

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomSalt(): string {
  const arr = new Uint8Array(16);
  (globalThis.crypto || ({} as Crypto)).getRandomValues?.(arr);
  if (!arr.some((b) => b !== 0)) {
    for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return bytesToHex(arr);
}

function fallbackHash(text: string): string {
  // cyrb53-style mixing — adequate for the local demo gate only.
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return ((h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0")).repeat(4);
}

export async function hashLocalPassword(password: string, salt: string): Promise<string> {
  const material = `${salt}:${password}`;
  try {
    if (globalThis.crypto?.subtle) {
      const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(material));
      return bytesToHex(new Uint8Array(digest));
    }
  } catch {
    /* fall through to fallback */
  }
  return fallbackHash(material);
}

/** True when any real login is configured (Supabase or local gate). When
 *  false the app keeps its original open demo behaviour — explicitly
 *  labeled, never presented as secured. */
export function authConfigured(settings: AppSettings): boolean {
  return !!supabaseConfig(settings) || !!(settings.localPasswordHash && settings.localUsername);
}

export function sessionValid(session: AuthSession | null, nowMs = Date.now()): boolean {
  if (!session || session.expiresAt <= nowMs) return false;
  if (session.mode === "supabase") {
    return session.assuranceLevel === "aal2" && session.mfaVerified === true;
  }
  return true;
}

/** Latest applied DB migration from public.schema_versions (Phase 6:
 *  shown in Settings so the owner can confirm pre/post-migration state). */
export async function fetchSchemaVersion(
  cfg: SupabaseConfig,
  accessToken: string
): Promise<{ version: number; name: string } | null> {
  try {
    const rows = await restSelect<{ version: number; name: string }>(
      cfg, accessToken, "schema_versions", "select=version,name&order=version.desc&limit=1"
    );
    return rows[0] ?? null;
  } catch {
    return null;
  }
}
