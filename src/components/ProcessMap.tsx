import { useId } from "react";
import { BarChart3, Check, Crosshair, FileText, Flag, PenLine, Radio, ShieldCheck, Target, TrendingUp, Users, X, type LucideIcon } from "lucide-react";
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
 * complete, and status-coded journey medallions (completed / running
 * (pulsing) / partial / failed / pending), adapted from a customer-journey
 * road reference with one illustrated station per stage title (Phase 18).
 * While a stage is running, a stream of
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

/** One illustrated station icon per stage title (Phase 18 journey medallions). */
export const STAGE_ICONS: LucideIcon[] = [Radio, TrendingUp, Crosshair, Users, BarChart3, Target, PenLine, FileText, ShieldCheck, Flag];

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
    <div className="relative py-8" role="img" aria-label={summary}>
      <div className="relative w-full" style={{ aspectRatio: "100 / 44" }}>
        <svg className="absolute inset-0 w-full h-full" viewBox="0 0 100 44" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#22d3ee" />
              <stop offset="65%" stopColor="#818cf8" />
              <stop offset="100%" stopColor="#a78bfa" />
            </linearGradient>
          </defs>
          <path d={path} fill="none" stroke="#141f36" strokeWidth={5.5} vectorEffect="non-scaling-stroke" strokeLinecap="round" />
          <path d={path} fill="none" stroke="#42598a" strokeWidth={1.15} strokeDasharray="1.6 2.4" pathLength={100} vectorEffect="non-scaling-stroke" strokeLinecap="round" opacity={0.85} />
          <path
            d={path}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth={5.5}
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
            status === "COMPLETED" ? "border-transparent bg-gradient-to-br from-cyan-400 to-violet-500 text-white shadow-[0_0_18px_rgba(34,211,238,.5)]"
            : status === "RUNNING" ? "border-cyan-300 bg-[#0b1626] text-cyan-200 shadow-[0_0_16px_rgba(34,211,238,.45)]"
            : status === "PARTIALLY COMPLETED" ? "border-amber-300/80 bg-amber-400/10 text-amber-200"
            : status === "FAILED" ? "border-rose-400 bg-rose-500/15 text-rose-200"
            : "border-[#2a3752] bg-[#0a0f1e] text-slate-500";
          const sizeCls = compact ? "w-7 h-7" : "w-11 h-11";
          const Icon = STAGE_ICONS[i];
          return (
            <div key={i} className="absolute" style={{ left: `${pt.x}%`, top: `${(pt.y / 44) * 100}%`, transform: "translate(-50%,-50%)" }}>
              {!compact && (
                <span className={`absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] font-medium tracking-wide ${top ? "bottom-full mb-2" : "top-full mt-2"} ${status === "PENDING" ? "text-slate-600" : "text-slate-200"}`}>
                  {shortLabel(stage ?? ({ name: "" } as MapStage), i)}
                </span>
              )}
              <span className={`relative flex ${sizeCls} rounded-full border items-center justify-center font-mono ${nodeCls}`}>
                {status === "RUNNING" && <span className="node-pulse-ring absolute inset-0 rounded-full border border-cyan-300/80" aria-hidden="true" />}
                {status === "FAILED" ? <X size={compact ? 13 : 19} strokeWidth={2.5} />
                  : <Icon size={compact ? 13 : 19} strokeWidth={2} />}
                {!compact && status === "COMPLETED" && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-emerald-400 text-[#052e22] flex items-center justify-center border border-[#0a0f1e]" aria-hidden="true"><Check size={10} strokeWidth={3.5} /></span>
                )}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
