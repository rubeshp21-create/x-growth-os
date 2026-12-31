import { useId } from "react";
import { Check, X } from "lucide-react";
/** Structural stage shape (store pipeline stages and run.stages both fit). */
export interface MapStage {
  name: string;
  status: string;
  detail?: string;
}

/**
 * Animated pipeline process map (Phase 10B).
 *
 * The 10-stage intelligence cycle rendered as a serpentine journey path:
 * a dim track with a glowing gradient fill that advances as stages
 * complete, and status-coded nodes (completed / running (pulsing) /
 * partial / failed / pending). While a stage is running, a stream of
 * light packets flows along the path into the stages (Phase 17A):
 * CSS dash motion + SVG animateMotion, hidden under reduced motion.
 * Pure SVG + CSS — no canvas, no per-frame JS — so it stays smooth on
 * modest hardware, and the pulse is disabled under reduced motion
 * (see index.css `.node-pulse-ring` kill rules).
 */

export interface Pt {
  x: number;
  y: number;
}

/** Node positions in a 100×44 space, serpentine (left→right, then right→left). */
export const NODE_POINTS: Pt[] = [
  { x: 7, y: 13 }, { x: 26.5, y: 13 }, { x: 46, y: 13 }, { x: 65.5, y: 13 }, { x: 85, y: 13 },
  { x: 85, y: 31 }, { x: 65.5, y: 31 }, { x: 46, y: 31 }, { x: 26.5, y: 31 }, { x: 7, y: 31 },
];

/** Short node labels by pipeline index (full names live in stage.name). */
const SHORT_LABELS = [
  "Connectivity", "Trend", "Competitor", "Audience", "Account",
  "Opportunity", "Content", "Drafts", "Quality", "Final Report",
];

export function shortLabel(stage: MapStage, index: number): string {
  return SHORT_LABELS[index] ?? (stage.name.split(" ")[0] || stage.name);
}

/** Catmull-Rom → cubic Bézier smoothing through the given points. */
export function buildSmoothPath(points: Pt[]): string {
  if (!points.length) return "";
  const f = (n: number) => Math.round(n * 10) / 10;
  if (points.length === 1) return `M ${f(points[0].x)} ${f(points[0].y)}`;
  let d = `M ${f(points[0].x)} ${f(points[0].y)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${f(c1x)} ${f(c1y)}, ${f(c2x)} ${f(c2y)}, ${f(p2.x)} ${f(p2.y)}`;
  }
  return d;
}

/** Completion fraction in [0,1]: completed/partial = 1, running = 0.5. */
export function stageFraction(stages: MapStage[]): number {
  if (!stages.length) return 0;
  let sum = 0;
  for (const s of stages) {
    if (s.status === "COMPLETED" || s.status === "PARTIALLY COMPLETED") sum += 1;
    else if (s.status === "RUNNING") sum += 0.5;
  }
  return Math.min(1, sum / stages.length);
}

export function ProcessMap({ stages, compact = false }: { stages: MapStage[]; compact?: boolean }) {
  const gradId = useId().replace(/[^a-zA-Z0-9]/g, "");
  const path = buildSmoothPath(NODE_POINTS);
  const pct = stageFraction(stages);
  const done = stages.filter((s) => s.status === "COMPLETED" || s.status === "PARTIALLY COMPLETED").length;
  const running = stages.some((s) => s.status === "RUNNING");
  const summary = stages.length
    ? `Pipeline progress: ${done} of ${stages.length} stages complete`
    : "Pipeline not started";

  return (
    <div className="relative py-5" role="img" aria-label={summary}>
      <div className="relative w-full" style={{ aspectRatio: "100 / 44" }}>
        <svg className="absolute inset-0 w-full h-full" viewBox="0 0 100 44" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#22d3ee" />
              <stop offset="65%" stopColor="#818cf8" />
              <stop offset="100%" stopColor="#a78bfa" />
            </linearGradient>
          </defs>
          <path d={path} fill="none" stroke="#1e2a44" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinecap="round" />
          <path
            d={path}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth={2.5}
            vectorEffect="non-scaling-stroke"
            strokeLinecap="round"
            pathLength={100}
            strokeDasharray={`${Math.round(pct * 100)} 100`}
            style={{ filter: "drop-shadow(0 0 5px rgba(34,211,238,.75))", transition: "stroke-dasharray .7s ease" }}
          />
          {running && (
            <g className="process-flow">
              <path d={path} fill="none" pathLength={100} stroke="#67e8f9" strokeWidth={2.2} vectorEffect="non-scaling-stroke" strokeLinecap="round" className="flow-dash" />
              {[0, 1, 2].map((i) => (
                <circle key={i} r={1.3} fill="#cffafe" style={{ filter: "drop-shadow(0 0 3px rgba(103,232,249,.95))" }}>
                  <animateMotion dur="3s" begin={`${i}s`} repeatCount="indefinite" path={path} />
                  <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.07;0.93;1" dur="3s" begin={`${i}s`} repeatCount="indefinite" />
                </circle>
              ))}
            </g>
          )}
        </svg>

        {NODE_POINTS.map((pt, i) => {
          const stage = stages[i];
          const status = stage?.status ?? "PENDING";
          const top = i < 5;
          const nodeCls =
            status === "COMPLETED" ? "border-cyan-300 bg-cyan-400/25 text-cyan-100 shadow-[0_0_14px_rgba(34,211,238,.45)]"
            : status === "RUNNING" ? "border-cyan-300 bg-cyan-400/15 text-cyan-100"
            : status === "PARTIALLY COMPLETED" ? "border-amber-300 bg-amber-400/20 text-amber-100"
            : status === "FAILED" ? "border-rose-400 bg-rose-500/20 text-rose-100"
            : "border-[#2a3752] bg-[#0a0f1e] text-slate-500";
          const sizeCls = compact ? "w-5 h-5 text-[9px]" : "w-7 h-7 text-[10px]";
          return (
            <div key={i} className="absolute" style={{ left: `${pt.x}%`, top: `${(pt.y / 44) * 100}%`, transform: "translate(-50%,-50%)" }}>
              {!compact && (
                <span className={`absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-[9px] font-mono tracking-[0.14em] ${top ? "bottom-full mb-1.5" : "top-full mt-1.5"} ${status === "PENDING" ? "text-slate-600" : "text-slate-300"}`}>
                  {shortLabel(stage ?? ({ name: "" } as MapStage), i).toUpperCase()}
                </span>
              )}
              <span className={`relative flex ${sizeCls} rounded-full border items-center justify-center font-mono ${nodeCls}`}>
                {status === "RUNNING" && <span className="node-pulse-ring absolute inset-0 rounded-full border border-cyan-300/80" aria-hidden="true" />}
                {status === "COMPLETED" ? <Check size={compact ? 10 : 13} strokeWidth={3} />
                  : status === "FAILED" ? <X size={compact ? 10 : 13} strokeWidth={3} />
                  : status === "PARTIALLY COMPLETED" ? <span className="block w-1.5 h-1.5 rounded-full bg-amber-300" aria-hidden="true" />
                  : status === "RUNNING" ? <span className="block w-1.5 h-1.5 rounded-full bg-cyan-300" aria-hidden="true" />
                  : <span>{i + 1}</span>}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
