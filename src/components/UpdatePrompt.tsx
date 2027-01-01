import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { currentBuildId, fetchLatestBuildId } from "../lib/versionCheck";

/**
 * "New version ready" prompt (Phase 17B). Polls index.html every 45s
 * (and on window focus / tab re-show) and compares the deployed bundle
 * hash with the one this tab loaded. On mismatch it quietly offers a
 * refresh — never auto-reloads, because that would destroy in-flight
 * work. Dismissing is remembered per build hash for the session.
 * Production builds only; any fetch failure simply means no prompt.
 */
export default function UpdatePrompt() {
  const [updateHash, setUpdateHash] = useState<string | null>(null);

  useEffect(() => {
    if (!import.meta.env.PROD) return;
    let cancelled = false;
    const check = async () => {
      const latest = await fetchLatestBuildId();
      if (cancelled || !latest) return;
      const current = currentBuildId();
      if (current && latest !== current) {
        let dismissed: string | null = null;
        try { dismissed = sessionStorage.getItem("xg-update-dismissed"); } catch { dismissed = null; }
        if (dismissed !== latest) setUpdateHash(latest);
      }
    };
    void check();
    const iv = window.setInterval(check, 45000);
    const onFocus = () => void check();
    const onVisible = () => { if (document.visibilityState === "visible") void check(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(iv);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  if (!updateHash) return null;

  const refresh = () => {
    const url = new URL(window.location.href);
    url.searchParams.set("v", updateHash);
    window.location.href = url.toString();
  };
  const dismiss = () => {
    try { sessionStorage.setItem("xg-update-dismissed", updateHash); } catch { /* session-only memory is enough */ }
    setUpdateHash(null);
  };

  return (
    <div className="fixed bottom-4 inset-x-0 z-[120] flex justify-center px-3 pointer-events-none" role="status" aria-live="polite">
      <div className="panel pointer-events-auto flex items-center gap-3 px-4 py-3 border-cyan-400/40 shadow-glow max-w-[94vw]">
        <RefreshCw size={16} className="text-cyan-300 shrink-0" />
        <div className="min-w-0">
          <div className="text-sm font-semibold text-white">New version ready</div>
          <div className="text-[11px] text-slate-400">Refresh to see the latest changes. Your work is saved locally.</div>
        </div>
        <button onClick={refresh} className="btn-primary px-4 py-2 text-xs shrink-0">Refresh</button>
        <button onClick={dismiss} className="btn-ghost px-3 py-2 text-xs shrink-0">Later</button>
      </div>
    </div>
  );
}
