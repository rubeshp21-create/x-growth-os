import { useEffect, useRef, useState } from "react";
import { useStore } from "../store";

/**
 * Full-screen luxury intro (Phase 15; fit fix Phase 16). A cinematic
 * brand scene — the X GROWTH OS title reveals letter by letter over a
 * quiet, dark stage with a hairline frame — then moves into the next
 * screen (login, or the app when no sign-in is needed).
 *
 * The title is an SVG <text> stretched with textLength to a fixed share
 * of the viewBox, so it fits the screen width exactly on every display —
 * the previous HTML font-size approach could overflow/clip or under-fill
 * depending on the font metrics (Phase 16 fix). All motion is CSS
 * transform/opacity: no canvas, no per-frame JS. Skipping is enabled only
 * after the reveal has had a moment (900ms) so an eager first tap can't
 * blow straight past login; a 5s failsafe guarantees advancement.
 */
const TITLE = "X GROWTH OS";

/** Twinkling luxury dust around the title (Phase 20). */
const SPARKS = [
  { left: "8%", top: "22%", delay: "0s", color: "#a5f3fc" },
  { left: "18%", top: "58%", delay: ".7s", color: "#818cf8" },
  { left: "30%", top: "12%", delay: "1.3s", color: "#ffffff" },
  { left: "46%", top: "78%", delay: ".4s", color: "#67e8f9" },
  { left: "62%", top: "18%", delay: "1.8s", color: "#c4b5fd" },
  { left: "74%", top: "66%", delay: "1.1s", color: "#a5f3fc" },
  { left: "86%", top: "30%", delay: ".2s", color: "#ffffff" },
  { left: "92%", top: "72%", delay: "1.6s", color: "#818cf8" },
  { left: "55%", top: "8%", delay: ".9s", color: "#67e8f9" },
  { left: "24%", top: "84%", delay: "2.1s", color: "#c4b5fd" },
];

export default function Intro({ onDone }: { onDone: () => void }) {
  const reduceMotion = useStore((s) => s.settings.reduceMotion);
  const [leaving, setLeaving] = useState(false);
  const [canSkip, setCanSkip] = useState(false);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const firedRef = useRef(false);
  const timersRef = useRef<number[]>([]);
  const reduced = reduceMotion || (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  const finish = () => {
    if (firedRef.current) return;
    firedRef.current = true;
    doneRef.current();
  };

  useEffect(() => {
    const showMs = reduced ? 650 : 2450;
    const exitMs = reduced ? 180 : 550;
    timersRef.current.push(window.setTimeout(() => setCanSkip(true), reduced ? 0 : 900));
    timersRef.current.push(window.setTimeout(() => setLeaving(true), showMs));
    timersRef.current.push(window.setTimeout(finish, showMs + exitMs));
    timersRef.current.push(window.setTimeout(finish, 5000)); // failsafe: always advance
    return () => { timersRef.current.forEach((t) => window.clearTimeout(t)); };
    // finish is ref-stable by design; re-running on parent renders would restart the scene.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  const skip = () => {
    if (leaving || firedRef.current || !canSkip) return;
    timersRef.current.forEach((t) => window.clearTimeout(t));
    setLeaving(true);
    window.setTimeout(finish, reduced ? 180 : 480);
  };

  return (
    <div
      onClick={skip}
      role="button"
      aria-label="Continue"
      className={`fixed inset-0 z-[100] bg-obsidian overflow-hidden flex items-center justify-center cursor-pointer select-none ${leaving ? "intro-exit" : ""}`}
    >
      <div className="absolute inset-0 pointer-events-none" style={{ background: "radial-gradient(900px 600px at 50% 38%, rgba(34,211,238,0.10), transparent 62%), radial-gradient(700px 500px at 78% 88%, rgba(139,92,246,0.12), transparent 65%), radial-gradient(600px 400px at 18% 90%, rgba(34,211,238,0.05), transparent 60%)" }} />
      <div className="intro-frame absolute inset-4 md:inset-6 border border-white/[0.09] rounded-[4px] pointer-events-none" />
      <div className="intro-frame absolute inset-5 md:inset-7 border border-white/[0.04] rounded-[3px] pointer-events-none" style={{ animationDelay: ".35s" }} />

      <main className="relative text-center px-4 w-full">
        <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
          {SPARKS.map((s, i) => (
            <span key={i} className="intro-spark absolute w-[3px] h-[3px] rounded-full" style={{ left: s.left, top: s.top, backgroundColor: s.color, boxShadow: `0 0 8px ${s.color}`, animationDelay: s.delay }} />
          ))}
        </div>
        <svg
          viewBox="0 0 1000 190"
          className="w-[min(94vw,1500px)] h-auto mx-auto"
          style={{ filter: "drop-shadow(0 0 18px rgba(34,211,238,.55)) drop-shadow(0 0 52px rgba(232,121,249,.35))" }}
          role="img"
          aria-label={TITLE}
        >
          <defs>
            {/* Faceted vice-chrome gradient (Phase 21): bright facet bands
                cyan -> violet -> hot pink. Inspired by premium game-title
                energy; original typography only — no copied artwork. */}
            <linearGradient id="introGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#a5f3fc" />
              <stop offset="18%" stopColor="#ffffff" />
              <stop offset="34%" stopColor="#22d3ee" />
              <stop offset="55%" stopColor="#6366f1" />
              <stop offset="71%" stopColor="#e879f9" />
              <stop offset="86%" stopColor="#f0abfc" />
              <stop offset="100%" stopColor="#f472b6" />
            </linearGradient>
          </defs>
          <g transform="skewX(-6)">
          <text x="50%" y="70%" textAnchor="middle" textLength="920" lengthAdjust="spacingAndGlyphs" fontSize="148" letterSpacing="2" className="font-display font-black intro-halo" fill="#22d3ee" aria-hidden="true">X GROWTH OS</text>
          <text x="50%" y="70%" textAnchor="middle" textLength="920" lengthAdjust="spacingAndGlyphs" fontSize="148" letterSpacing="2" className="font-display font-black" fill="#22d3ee" opacity={0.4} transform="translate(-3 0)" aria-hidden="true">X GROWTH OS</text>
          <text x="50%" y="70%" textAnchor="middle" textLength="920" lengthAdjust="spacingAndGlyphs" fontSize="148" letterSpacing="2" className="font-display font-black" fill="#f472b6" opacity={0.4} transform="translate(3 0)" aria-hidden="true">X GROWTH OS</text>
          <text x="50%" y="70%" textAnchor="middle" textLength="920" lengthAdjust="spacingAndGlyphs" fontSize="148" letterSpacing="2" className="font-display font-black" fill="url(#introGrad)">
            {TITLE.split("").map((ch, i) => (
              <tspan key={i} className="intro-letter" style={{ animationDelay: `${0.15 + i * 0.07}s` }}>{ch === " " ? "\u00A0" : ch}</tspan>
            ))}
          </text>
          </g>
        </svg>
        <div className="intro-line mx-auto mt-7 h-px w-56 bg-gradient-to-r from-transparent via-cyan-300/80 to-transparent shadow-[0_0_14px_rgba(34,211,238,.55)]" style={{ animationDelay: ".95s" }} />
        <p className="intro-fade mt-6 text-[11px] tracking-[0.55em] text-slate-300" style={{ animationDelay: "1.15s", textShadow: "0 0 18px rgba(34,211,238,.35)" }}>PRIVATE INTELLIGENCE SYSTEM</p>

        <div className="mt-14 flex flex-col items-center gap-3">
          <div className="w-40 h-px bg-white/10 overflow-hidden rounded-full">
            <div className="intro-progress h-full bg-gradient-to-r from-cyan-300 to-violet-400" />
          </div>
          <p className="intro-fade text-[10px] tracking-[0.3em] text-slate-600" style={{ animationDelay: "1.5s" }}>TAP TO CONTINUE</p>
        </div>
      </main>
    </div>
  );
}
