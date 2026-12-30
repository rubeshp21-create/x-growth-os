import { FormEvent, useState } from "react";
import { motion } from "framer-motion";
import { ArrowLeft, KeyRound, Lock, ShieldCheck } from "lucide-react";
import { useStore } from "../store";
import { authConfigured, supabaseConfig } from "../lib/supabase";

/**
 * Single-owner sign-in gate. Shown whenever authentication is configured
 * (Supabase or local gate) and there is no valid session. There is no
 * registration and no guest path — by design.
 */
export default function LockScreen() {
  const { settings, signIn, setEntered } = useStore();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const viaSupabase = !!supabaseConfig(settings);
  const configured = authConfigured(settings);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await signIn(username.trim(), password);
    setBusy(false);
    if (!res.ok) setError(res.error || "Sign-in failed. Check your username and password.");
    else setPassword("");
  };

  return (
    <div className="min-h-screen bg-obsidian grid-bg flex items-center justify-center p-4 relative overflow-hidden">
      <div className="absolute inset-0 pointer-events-none" style={{ background: "radial-gradient(60% 50% at 50% 0%, rgba(34,211,238,0.12), transparent 70%)" }} />
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }} className="panel w-full max-w-md p-7 relative">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 border border-cyan-400/50 flex items-center justify-center font-display font-black text-xl text-cyan-300 shadow-glow">X</div>
          <div>
            <div className="font-display tracking-[0.22em] text-base">X GROWTH OS</div>
            <div className="text-[9px] font-mono tracking-[0.3em] text-slate-500">OWNER ACCESS · SINGLE ACCOUNT</div>
          </div>
        </div>

        <div className="flex items-center gap-2 mt-7 text-cyan-200">
          <Lock size={15} />
          <span className="font-display tracking-widest text-sm">SIGN IN</span>
        </div>
        <p className="text-xs text-slate-400 mt-2 leading-relaxed">
          {viaSupabase
            ? "Secure sign-in via Supabase Auth. Use your owner username and password."
            : "Local device sign-in (offline gate). Configure Supabase in Settings for account-grade security and PC/Android sync."}
        </p>

        <form onSubmit={submit} className="mt-5 space-y-4">
          <div>
            <label className="lbl" htmlFor="xg-username">USERNAME</label>
            <input id="xg-username" className="input" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder={viaSupabase ? "owner username (or owner email)" : "local username"} required />
          </div>
          <div>
            <label className="lbl" htmlFor="xg-password">PASSWORD</label>
            <input id="xg-password" type="password" className="input" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••••" required />
          </div>
          {error && (
            <div className="p-3 border border-rose-400/40 bg-rose-500/10 text-xs text-rose-200 leading-relaxed">{error}</div>
          )}
          <button type="submit" disabled={busy || !configured} className="btn-primary w-full px-5 py-3.5 text-[11px] flex items-center justify-center gap-2">
            <KeyRound size={14} /> {busy ? "VERIFYING…" : "SIGN IN"}
          </button>
        </form>

        <div className="flex items-start gap-2 mt-5 text-[11px] text-slate-500 leading-relaxed">
          <ShieldCheck size={14} className="shrink-0 mt-0.5 text-emerald-300" />
          <span>No public registration and no guest access. Your password is verified by {viaSupabase ? "Supabase Auth over HTTPS and is never stored by this app" : "a salted hash on this device"}.
          Nothing is published automatically — every external action stays behind your approval.</span>
        </div>

        <button onClick={() => setEntered(false)} className="btn-ghost px-3 py-2 text-[11px] mt-5 flex items-center gap-1.5">
          <ArrowLeft size={12} /> BACK TO LANDING
        </button>
      </motion.div>
    </div>
  );
}
