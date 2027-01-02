import { useCallback, useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Download, RefreshCw, X } from "lucide-react";
import { AndroidApkUpdate } from "../lib/androidApkUpdate";
import {
  ANDROID_PACKAGE_ID,
  fetchLatestApprovedAndroidRelease,
  type AndroidRelease,
} from "../lib/androidRelease";
import { useStore } from "../store";

type UpdateState = "idle" | "downloading" | "verified" | "opening-installer";

function errorCode(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}

export default function AndroidMajorUpdatePrompt() {
  const busy = useStore((state) => state.running || state.agentsRunning);
  const [release, setRelease] = useState<AndroidRelease | null>(null);
  const [currentVersion, setCurrentVersion] = useState<string | null>(null);
  const [state, setState] = useState<UpdateState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [permissionMessage, setPermissionMessage] = useState(false);

  const check = useCallback(async () => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") return;
    try {
      const installed = await AndroidApkUpdate.getInstalledAppInfo();
      if (installed.packageId !== ANDROID_PACKAGE_ID) return;
      setCurrentVersion(installed.versionName);
      const latest = await fetchLatestApprovedAndroidRelease(installed.versionName);
      const dismissed = latest ? sessionStorage.getItem(`xgos-android-update-later-${latest.version}`) : null;
      setRelease(dismissed ? null : latest);
    } catch {
      // Update checks are public, optional and fail closed without touching auth state.
    }
  }, []);

  useEffect(() => {
    void check();
    const onVisible = () => { if (document.visibilityState === "visible") void check(); };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void check(); }, 6 * 60 * 60 * 1000);
    return () => {
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [check]);

  const download = async () => {
    if (!release || busy || state !== "idle") return;
    setError(null);
    setPermissionMessage(false);
    setState("downloading");
    try {
      await AndroidApkUpdate.downloadAndVerifyRelease({
        version: release.version,
        packageId: ANDROID_PACKAGE_ID,
        downloadUrl: release.apkUrl,
        sha256: release.sha256,
      });
      setState("verified");
    } catch (cause) {
      setState("idle");
      const code = errorCode(cause);
      setError(code === "DOWNLOAD_CANCELLED" ? "Download cancelled." : cause instanceof Error ? cause.message : "The APK could not be verified. No installation was started.");
    }
  };

  const cancelDownload = async () => {
    try { await AndroidApkUpdate.cancelDownload(); } catch { /* the native download reports its own failure */ }
  };

  const install = async () => {
    if (!release || busy || state !== "verified") return;
    setError(null);
    setState("opening-installer");
    try {
      const result = await AndroidApkUpdate.installVerifiedApk();
      if (result.status === "cancelled") {
        setError("Installation cancelled. The verified APK was removed.");
        setState("idle");
        return;
      }
      setState("idle");
      void check();
    } catch (cause) {
      if (errorCode(cause) === "INSTALL_PERMISSION_REQUIRED") {
        setPermissionMessage(true);
        try {
          const result = await AndroidApkUpdate.openInstallPermissionSettings();
          if (result.granted) setError("Permission enabled. Tap Install update to continue.");
          else setError("Android installation permission was not enabled. The verified APK is still available for this session.");
        } catch {
          setError("Android settings could not be opened. Enable Install unknown apps for X GROWTH OS, then return here.");
        }
        return;
      }
      setError(cause instanceof Error ? cause.message : "Android could not open the package installer.");
      setState("idle");
    }
  };

  const later = () => {
    if (state === "verified") void AndroidApkUpdate.discardVerifiedApk();
    if (release) {
      try { sessionStorage.setItem(`xgos-android-update-later-${release.version}`, "1"); } catch { /* dismissal is session-only */ }
    }
    setRelease(null);
  };

  if (!release || !currentVersion) return null;
  return (
    <aside className="fixed bottom-4 inset-x-0 z-[125] flex justify-center px-3 pointer-events-none" role="status" aria-live="polite">
      <div className="panel pointer-events-auto w-full max-w-xl border border-cyan-400/40 px-4 py-4 shadow-glow">
        <div className="flex items-start gap-3">
          <RefreshCw size={17} className="mt-1 shrink-0 text-cyan-300" />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-white">Major update available — Version {release.version}</div>
            <div className="mt-1 text-[11px] text-slate-400">Installed version {currentVersion}</div>
            {release.notes && <p className="mt-2 max-h-20 overflow-auto whitespace-pre-wrap text-xs leading-relaxed text-slate-300">{release.notes}</p>}
            <p className="mt-2 text-[10px] text-slate-500">The APK is verified before Android’s installer opens. Android will ask you to confirm installation.</p>
            {error && <p className="mt-2 text-xs text-amber-300" role="alert">{error}</p>}
            {permissionMessage && <p className="mt-1 text-[10px] text-slate-400">Return to X GROWTH OS and tap Install update after changing permission.</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {state === "verified" ? (
                <button onClick={() => void install()} disabled={busy} className="btn-primary px-4 py-2 text-xs disabled:opacity-50">
                  {busy ? "Finish the active operation first" : `Install version ${release.version}`}
                </button>
              ) : state === "downloading" ? (
                <button onClick={() => void cancelDownload()} className="btn-ghost px-4 py-2 text-xs"><X size={12} className="mr-1 inline" /> Cancel download</button>
              ) : state === "opening-installer" ? (
                <button disabled className="btn-ghost px-4 py-2 text-xs">Waiting for Android…</button>
              ) : (
                <button onClick={() => void download()} disabled={busy} className="btn-primary px-4 py-2 text-xs disabled:opacity-50">
                  <Download size={12} className="mr-1 inline" /> {busy ? "Finish the active operation first" : "Update"}
                </button>
              )}
              <button onClick={later} disabled={state === "downloading" || state === "opening-installer"} className="btn-ghost px-3 py-2 text-xs disabled:opacity-50">Later</button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
