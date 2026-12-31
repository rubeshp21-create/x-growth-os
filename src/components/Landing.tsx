import { useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight, Radar, ShieldCheck, Sparkles } from "lucide-react";

/**
 * Calm welcome screen (Phase 12). The pre-Phase-12 version ran a canvas
 * particle field with mouse parallax and staggered, letter-spacing text
 * animations — the "abnormal transition" users felt on load. This version
 * is fully static CSS (zero per-frame JS): one gentle fade-up on mount and
 * a short fade-out when entering, transform/opacity only.
 */
export default function Landing({ onEnter, ctaLabel = "Enter X Growth OS" }: { onEnter: () => void; ctaLabel?: string }) {
  const [leaving, setLeaving] = useState(false);
  const enter = () => {
    if (leaving) return;
    setLeaving(true);
    window.setTimeout(onEnter, 260);
  };

  return (
    <div className={`relative min-h-screen overflow-hidden bg-obsidian flex flex-col transition-opacity duration-300 ${leaving ? "opacity-0" : "opacity-100"}`}>
      <div className="absolute inset-0 pointer-events-none" style={{ background: "radial-gradient(1000px 600px at 50% 28%, rgba(34,211,238,0.10), transparent 60%), radial-gradient(800px 500px at 80% 92%, rgba(139,92,246,0.10), transparent 60%)" }} />

      <header className="relative z-10 flex items-center justify-between px-5 md:px-10 py-5">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-cyan-400 to-violet-500 flex items-center justify-center font-display font-black text-white text-sm">X</div>
          <div className="font-display tracking-[0.18em] text-xs text-slate-200">X GROWTH OS</div>
        </div>
        <div className="hidden md:flex items-center gap-2 text-[11px] text-slate-400">
          <span className="w-2 h-2 rounded-full bg-emerald-400" /> Private intelligence system · Demo mode
        </div>
      </header>

      <motion.main
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: "easeOut" }}
        className="relative z-10 flex-1 flex flex-col items-center justify-center text-center px-5 pb-20"
      >
        <h1 className="font-display font-black text-gradient leading-none whitespace-nowrap text-[clamp(2.4rem,9vw,6.5rem)]">X GROWTH OS</h1>
        <p className="mt-6 font-display text-xl md:text-2xl text-slate-100">Understand the conversation. <span className="text-cyan-300">Own the attention.</span></p>
        <p className="mt-4 max-w-xl text-slate-400 text-sm md:text-base leading-relaxed">
          Your personal intelligence engine for discovering trends, decoding competitors, and engineering your next growth opportunity.
        </p>

        <button onClick={enter} className="btn-primary px-8 py-4 mt-9 text-sm flex items-center gap-2">
          {ctaLabel} <ArrowRight size={16} />
        </button>

        <div className="mt-12 flex flex-wrap items-center justify-center gap-x-8 gap-y-3 text-xs text-slate-400">
          <span className="flex items-center gap-2"><Radar size={14} className="text-cyan-300" /> Trend radar, scored transparently</span>
          <span className="flex items-center gap-2"><Sparkles size={14} className="text-violet-300" /> One-button research cycle</span>
          <span className="flex items-center gap-2"><ShieldCheck size={14} className="text-emerald-300" /> You approve every action</span>
        </div>

        <p className="mt-10 text-[11px] text-slate-600">Demo data is clearly labeled · Nothing is published automatically</p>
      </motion.main>
    </div>
  );
}
