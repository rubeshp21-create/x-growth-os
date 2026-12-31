/**
 * Shared Rust-engine auth header (Phase 9A).
 *
 * When the engine runs with `XGROWTH_API_TOKEN` set in its environment,
 * every route except `GET /health` requires the `X-Growth-OS-Token`
 * header. The token comes from the device-only `settings.engineToken`
 * field (Settings → Engine access token): it is stripped from backups
 * and is never synced to Supabase.
 */
export function engineAuthHeaders(token?: string): Record<string, string> {
  const t = token?.trim();
  return t ? { "X-Growth-OS-Token": t } : {};
}
