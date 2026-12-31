import { useEffect, useRef, useState } from "react";
import { useStore } from "../store";

/**
 * Full-screen luxury intro (Phase 15). A cinematic brand scene — the
 * X GROWTH OS title reveals letter by letter over a quiet, dark stage
 * with a hairline frame — then moves into the next screen (login, or the
 * app when no sign-in is needed). All motion is CSS transform/opacity
 * (compositor-friendly, no per-frame JS, no canvas) and tap-to-skip works
 * anywhere. Reduced-motion users get a calm static title and a short hold.
 */
const TITLE = "X GROWTH OS";

export default function Intro({ onDone }: { onDone: () => void }) {
  const reduceMotion = useStore((s) => s.settings.reduceMotion);
  const [leaving, setLeaving] = useState(false);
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
    timersRef.current.push(window.setTimeout(() => setLeaving(true), showMs));
    timersRef.current.push(window.setTimeout(finish, showMs + exitMs));
    return () => { timersRef.current.forEach((t) => window.clearTimeout(t)); };
    // finish is ref-stable by design; re-running on parent renders would restart the scene.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  const skip = () => {
    if (leaving || firedRef.current) return;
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

      <main className="relative text-center px-6">
        <h1
          className="font-display font-black leading-none whitespace-nowrap text-[clamp(2.6rem,12.5vw,9.5rem)] tracking-[0.04em]"
          style={{ filter: "drop-shadow(0 0 36px rgba(34,211,238,0.20))" }}
          aria-label={TITLE}
        >
          {TITLE.split("").map((ch, i) => (
            <span key={i} aria-hidden="true" className="intro-letter text-gradient" style={{ animationDelay: `${0.15 + i * 0.07}s` }}>
              {ch === " " ? " " : ch}
            </span>
          ))}
        </h1>
        <div className="intro-line mx-auto mt-7 h-px w-56 bg-gradient-to-r from-transparent via-cyan-300/80 to-transparent" style={{ animationDelay: ".95s" }} />
        <p className="intro-fade mt-6 text-[11px] tracking-[0.55em] text-slate-400" style={{ animationDelay: "1.15s" }}>PRIVATE INTELLIGENCE SYSTEM</p>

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
