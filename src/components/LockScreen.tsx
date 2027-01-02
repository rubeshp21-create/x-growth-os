import { FormEvent, KeyboardEvent as ReactKeyboardEvent, useState } from "react";
import { motion } from "framer-motion";
import { AlertCircle, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { useStore } from "../store";
import { authConfigured, supabaseConfig } from "../lib/supabase";

/**
 * Single-owner sign-in — and, on a fresh install with nothing configured,
 * one-time account setup (Phase 13). Before Phase 13, a user with no
 * credentials configured never saw a login screen at all: the app just
 * opened. Now the very first launch asks them to create a username and
 * password for this device (stored only as a salted hash, via the same
 * local gate Settings uses), with a quiet "Skip for now" escape that applies
 * to this visit only. Once credentials exist, this screen is pure
 * sign-in — no registration, no guest path. Supabase-configured installs
 * always land here in sign-in mode.
 */
export default function LockScreen({ onSkip }: { onSkip?: () => void }) {
  const { settings, signIn, setLocalCredentials, setEntered, startMfaChallenge, verifyMfa } = useStore();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mfaStep, setMfaStep] = useState<"challenge" | "enroll" | null>(null);
  const [mfaFactorId, setMfaFactorId] = useState("");
  const [mfaChallengeId, setMfaChallengeId] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [mfaQrCode, setMfaQrCode] = useState("");
  const [mfaSecret, setMfaSecret] = useState("");
  const [storageBlocked] = useState(() => { try { localStorage.setItem("__xg_probe", "1"); localStorage.removeItem("__xg_probe"); return false; } catch { return true; } });

  const configured = authConfigured(settings);
  const setupMode = !configured;
  const viaSupabase = !!supabaseConfig(settings);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    if (mfaStep) {
      if (!/^\d{6}$/.test(mfaCode.trim())) {
        setBusy(false);
        setError("Enter the 6-digit code from your authenticator app.");
        return;
      }
      const result = await verifyMfa(mfaFactorId, mfaChallengeId, mfaCode);
      setBusy(false);
      if (!result.ok) setError(result.error || "MFA verification failed.");
      else {
        setPassword("");
        setConfirm("");
        setMfaCode("");
        setMfaStep(null);
      }
      return;
    }
    if (setupMode) {
      if (password.length < 6) { setBusy(false); setError("Use at least 6 characters for your password."); return; }
      if (password !== confirm) { setBusy(false); setError("Passwords do not match — please re-enter both."); return; }
      await setLocalCredentials(username.trim(), password);
    }
    const res = await signIn(username.trim(), password);
    setBusy(false);
    if (res.mfaRequired && res.factorId) {
      setMfaStep("challenge");
      setMfaFactorId(res.factorId);
      setBusy(true);
      const challenge = await startMfaChallenge(res.factorId);
      setBusy(false);
      if (challenge.ok && challenge.challengeId) setMfaChallengeId(challenge.challengeId);
      else setError(challenge.error || "Could not start the MFA challenge.");
    } else if (res.enrollmentRequired && res.factorId) {
      setMfaStep("enroll");
      setMfaFactorId(res.factorId);
      setMfaQrCode(res.qrCode || "");
      setMfaSecret(res.secret || "");
      setBusy(true);
      const challenge = await startMfaChallenge(res.factorId);
      setBusy(false);
      if (challenge.ok && challenge.challengeId) setMfaChallengeId(challenge.challengeId);
      else setError(challenge.error || "Could not start the MFA challenge. Re-open enrollment.");
    } else if (!res.ok) setError(res.error || (setupMode ? "Account created, but sign-in failed — try signing in." : "Sign-in failed. Check your username and password."));
    else { setPassword(""); setConfirm(""); }
  };

  const skip = () => {
    onSkip?.();
    setEntered(true);
  };

  const caps = (e: ReactKeyboardEvent) => setCapsLock(e.getModifierState?.("CapsLock") ?? false);

  return (
    <div className="min-h-[100dvh] bg-obsidian flex justify-center p-4 overflow-y-auto relative">
      <div className="absolute inset-0 pointer-events-none" style={{ background: "radial-gradient(70% 55% at 50% 0%, rgba(34,211,238,0.12), transparent 70%), radial-gradient(50% 40% at 85% 100%, rgba(139,92,246,0.10), transparent 70%)" }} />
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: "easeOut" }} className="panel panel-primary w-full max-w-sm p-8 relative my-auto">
        <div className="flex flex-col items-center text-center">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-cyan-400 via-fuchsia-500 to-pink-500 flex items-center justify-center font-display font-black text-white text-xl shadow-glow">X</div>
          <h1 className="font-display text-2xl mt-4 text-white">{mfaStep === "enroll" ? "Set up TOTP MFA" : mfaStep === "challenge" ? "Verify MFA" : setupMode ? "Set a device password" : "Welcome back"}</h1>
          <p className="text-sm text-slate-400 mt-1.5">
            {mfaStep === "enroll"
              ? "Scan the QR code or enter the manual secret, then enter the 6-digit code."
              : mfaStep === "challenge"
              ? "Enter the current 6-digit code from your authenticator app."
              : setupMode
              ? "This convenience lock is not account security. Configure Supabase Auth to protect shared account data."
              : viaSupabase ? "Sign in securely with your owner account." : "Sign in to continue on this device."}
          </p>
        </div>

        <form onSubmit={submit} className="mt-7 space-y-4">
          {mfaStep ? (
            <div className="space-y-3">
              {mfaStep === "enroll" && mfaQrCode && (
                <div className="flex justify-center">
                  <img src={mfaQrCode} alt="TOTP QR provisioning code" className="w-44 h-44 rounded-lg bg-white p-2" />
                </div>
              )}
              {mfaStep === "enroll" && mfaSecret && (
                <div>
                  <label className="lbl">Manual setup secret</label>
                  <input readOnly value={mfaSecret} className="input font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
                  <p className="text-[11px] text-slate-500 mt-1.5">Add this secret to your authenticator only if QR setup is unavailable.</p>
                </div>
              )}
              <div>
                <label className="lbl" htmlFor="xg-mfa-code">Authenticator code</label>
                <input id="xg-mfa-code" className="input text-center font-mono tracking-[0.35em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={mfaCode} onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="000000" required />
              </div>
            </div>
          ) : (
          <>
          <div>
            <label className="lbl" htmlFor="xg-username">Username</label>
            <input id="xg-username" className="input" autoComplete={setupMode ? "username" : "username"} autoFocus value={username} onChange={(e) => setUsername(e.target.value)} placeholder={setupMode ? "Choose a username" : viaSupabase ? "Owner username or email" : "Your username"} required />
          </div>
          <div>
            <label className="lbl" htmlFor="xg-password">Password</label>
            <div className="relative">
              <input
                id="xg-password"
                type={showPassword ? "text" : "password"}
                className="input pr-11"
                autoComplete={setupMode ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={caps}
                onKeyUp={caps}
                onBlur={() => setCapsLock(false)}
                placeholder={setupMode ? "At least 6 characters" : "Your password"}
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200 transition-colors"
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            {capsLock && <p className="text-[11px] text-amber-300 mt-1.5">Caps Lock is on</p>}
          </div>
          {setupMode && (
            <div>
              <label className="lbl" htmlFor="xg-confirm">Confirm password</label>
              <input id="xg-confirm" type={showPassword ? "text" : "password"} className="input" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Re-enter your password" required />
            </div>
          )}
          </>
          )}
          {error && (
            <div role="alert" className="flex items-start gap-2 p-3 rounded-[10px] border border-rose-400/40 bg-rose-500/10 text-xs text-rose-200 leading-relaxed">
              <AlertCircle size={14} className="shrink-0 mt-0.5" /> <span>{error}</span>
            </div>
          )}
          <button type="submit" disabled={busy} className="btn-primary w-full px-5 py-3.5 text-sm">
            {busy
              ? (mfaStep ? "Verifying…" : setupMode ? "Saving…" : "Signing in…")
              : mfaStep
              ? "Verify and continue"
              : setupMode
              ? "Set device password"
              : "Sign in"}
          </button>
        </form>

        {setupMode && (
          <>
            <button onClick={skip} className="w-full text-center text-xs text-slate-500 hover:text-slate-300 mt-4 underline-offset-4 hover:underline">
              Skip for now
            </button>
            <p className="text-center text-[11px] text-amber-200/80 mt-3 leading-relaxed">
              Local mode is a convenience gate, not account security. Use Supabase Auth before storing sensitive data.
            </p>
          </>
        )}
        {setupMode && storageBlocked && (
          <p className="text-center text-[11px] text-amber-200/80 mt-3 leading-relaxed">This preview can't save between reloads — in the deployed/installed app your account stays saved and you'll go straight to login.</p>
        )}

        <div className="flex items-center justify-center gap-2 mt-6 text-[11px] text-slate-500">
          <ShieldCheck size={13} className="text-emerald-300 shrink-0" />
          <span>{viaSupabase ? "Supabase Auth controls shared data — nothing publishes without your approval." : "Local device lock only; app data remains accessible in this browser."}</span>
        </div>
      </motion.div>
    </div>
  );
}
