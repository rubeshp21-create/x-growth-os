import { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { ChevronRight, Radar, ShieldCheck, Sparkles, Play } from "lucide-react";
import { useStore } from "../store";

export default function Landing({ onEnter }: { onEnter: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduceMotion = useStore((s) => s.settings.reduceMotion);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    let w = 0, h = 0;
    const resize = () => { w = canvas.width = canvas.offsetWidth; h = canvas.height = canvas.offsetHeight; };
    resize();
    window.addEventListener("resize", resize);
    const reduced = reduceMotion || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Particle field with connecting data lines + slow parallax drift.
    const N = Math.min(120, Math.floor((window.innerWidth * window.innerHeight) / 16000));
    const pts = Array.from({ length: N }, () => ({
      x: Math.random(), y: Math.random(), z: Math.random() * 0.9 + 0.1,
      vx: (Math.random() - 0.5) * 0.00035, vy: (Math.random() - 0.5) * 0.00035,
    }));
    const mouse = { x: 0.5, y: 0.5 };
    const onMove = (e: MouseEvent) => { mouse.x = e.clientX / window.innerWidth; mouse.y = e.clientY / window.innerHeight; };
    window.addEventListener("mousemove", onMove);

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      // neon grid
      ctx.strokeStyle = "rgba(56,189,248,0.055)"; ctx.lineWidth = 1;
      const step = 56;
      ctx.beginPath();
      for (let x = 0; x < w; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
      for (let y = 0; y < h; y += step) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
      ctx.stroke();
      // links
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const a = pts[i], b = pts[j];
          const dx = (a.x - b.x) * w, dy = (a.y - b.y) * h;
          const d2 = dx * dx + dy * dy;
          if (d2 < 150 * 150) {
            ctx.strokeStyle = `rgba(34,211,238,${(1 - Math.sqrt(d2) / 150) * 0.16})`;
            ctx.beginPath(); ctx.moveTo(a.x * w, a.y * h); ctx.lineTo(b.x * w, b.y * h); ctx.stroke();
          }
        }
      }
      const px = (mouse.x - 0.5) * 14, py = (mouse.y - 0.5) * 14;
      pts.forEach((p) => {
        if (!reduced) { p.x += p.vx; p.y += p.vy; if (p.x < 0 || p.x > 1) p.vx *= -1; if (p.y < 0 || p.y > 1) p.vy *= -1; }
        const x = p.x * w + px * p.z, y = p.y * h + py * p.z;
        ctx.fillStyle = p.z > 0.7 ? "rgba(139,92,246,0.85)" : "rgba(34,211,238,0.8)";
        ctx.beginPath(); ctx.arc(x, y, p.z * 1.9, 0, Math.PI * 2); ctx.fill();
      });
      if (!reduced) raf = requestAnimationFrame(draw);
    };
    draw();
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", resize); window.removeEventListener("mousemove", onMove); };
  }, [reduceMotion]);

  return (
    <div className="relative min-h-screen overflow-hidden bg-obsidian scanline">
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" aria-hidden="true" />
      <div className="absolute inset-0 pointer-events-none" style={{ background: "radial-gradient(1000px 600px at 50% 30%, rgba(34,211,238,0.10), transparent 60%), radial-gradient(800px 500px at 80% 90%, rgba(139,92,246,0.10), transparent 60%)" }} />

      {/* top bar */}
      <header className="relative z-10 flex items-center justify-between px-5 md:px-10 py-5">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 border border-cyan-400/50 flex items-center justify-center font-display font-black text-cyan-300 shadow-glow text-sm">X</div>
          <div className="font-display tracking-[0.3em] text-xs text-slate-200">X GROWTH OS</div>
        </div>
        <div className="hidden md:flex items-center gap-2 text-[10px] font-mono tracking-[0.25em] text-emerald-300">
          <span className="w-2 h-2 rounded-full bg-emerald-400 blink" /> PRIVATE INTELLIGENCE SYSTEM · DEMO MODE
        </div>
      </header>

      <main className="relative z-10 flex flex-col items-center text-center px-5 pt-[8vh] md:pt-[10vh] pb-16">
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7 }} className="text-[10px] md:text-xs font-mono tracking-[0.5em] text-cyan-300/90 mb-5">
          PRIVATE AI-POWERED X GROWTH INTELLIGENCE COMMAND CENTER
        </motion.div>

        <motion.h1
          initial={{ opacity: 0, y: 24, letterSpacing: "0.1em" }} animate={{ opacity: 1, y: 0, letterSpacing: "0.02em" }} transition={{ duration: 0.9, delay: 0.1 }}
          className="font-display font-black text-gradient leading-none text-[13vw] sm:text-7xl md:text-8xl lg:text-9xl"
          style={{ textShadow: "0 0 60px rgba(34,211,238,0.35)" }}
        >
          X GROWTH <span className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 via-sky-400 to-violet-400">OS</span>
        </motion.h1>

        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.35 }} className="mt-6 md:mt-8 font-display text-base sm:text-2xl md:text-3xl tracking-[0.18em] text-slate-100 leading-relaxed">
          UNDERSTAND THE CONVERSATION.<br />
          <span className="text-cyan-300">OWN THE ATTENTION.</span>
        </motion.div>

        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.55 }} className="mt-5 max-w-xl text-slate-400 text-sm md:text-base leading-relaxed">
          Your personal intelligence engine for discovering trends, decoding competitors, and engineering your next growth opportunity.
        </motion.p>

        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.75 }} className="mt-9 flex flex-col sm:flex-row gap-4">
          <button onClick={onEnter} className="btn-primary px-8 py-4 text-xs flex items-center gap-2 justify-center">
            <Play size={14} /> INITIATE INTELLIGENCE <ChevronRight size={14} />
          </button>
          <button onClick={onEnter} className="btn-ghost px-8 py-4 text-xs flex items-center gap-2 justify-center">
            <Radar size={14} /> EXPLORE COMMAND CENTER
          </button>
        </motion.div>

        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.1, duration: 0.8 }} className="mt-14 grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-3xl w-full text-left">
          {[
            { icon: <Radar size={16} className="text-cyan-300" />, t: "TREND RADAR", d: "Emerging conversations, scored transparently with source attribution." },
            { icon: <Sparkles size={16} className="text-violet-300" />, t: "ONE-BUTTON ENGINE", d: "A 10-stage autonomous cycle: discovery → strategy → ranked drafts." },
            { icon: <ShieldCheck size={16} className="text-emerald-300" />, t: "YOU STAY IN CONTROL", d: "Research is autonomous. Publishing is always manual — by design." },
          ].map((c) => (
            <div key={c.t} className="panel panel-hover p-4">
              <div className="flex items-center gap-2 font-mono text-[10px] tracking-[0.25em] text-slate-200 mb-2">{c.icon}{c.t}</div>
              <p className="text-xs text-slate-400 leading-relaxed">{c.d}</p>
            </div>
          ))}
        </motion.div>

        <div className="mt-10 text-[10px] font-mono tracking-[0.3em] text-slate-600">DEMO DATA IS CLEARLY LABELED · NO AUTOMATED PUBLISHING · NO CREDENTIALS IN BROWSER</div>
      </main>
    </div>
  );
}
