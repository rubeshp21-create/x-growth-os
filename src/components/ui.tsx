import { useEffect, useRef, useState, type ReactNode } from "react";
import type { DataProvenance } from "../types";

export function ProvenanceBadge({ value }: { value: DataProvenance }) {
  const color: Record<DataProvenance, string> = {
    "VERIFIED DATA": "text-emerald-300 border-emerald-400/40 bg-emerald-400/10",
    "ESTIMATED ANALYSIS": "text-amber-300 border-amber-400/40 bg-amber-400/10",
    "AI INTERPRETATION": "text-violet-300 border-violet-400/40 bg-violet-400/10",
    "DEMO DATA": "text-cyan-300 border-cyan-400/40 bg-cyan-400/10",
  };
  return <span className={`inline-block px-2 py-0.5 text-[9px] font-mono tracking-[0.15em] border rounded-sm ${color[value]}`}>{value}</span>;
}

export function CategoryBadge({ value }: { value: string }) {
  const map: Record<string, string> = {
    Breaking: "text-rose-300 border-rose-400/50 bg-rose-500/10",
    Emerging: "text-cyan-300 border-cyan-400/40 bg-cyan-400/10",
    Accelerating: "text-emerald-300 border-emerald-400/40 bg-emerald-400/10",
    Mainstream: "text-sky-300 border-sky-400/40 bg-sky-400/10",
    Declining: "text-zinc-400 border-zinc-500/40 bg-zinc-500/10",
    Evergreen: "text-amber-300 border-amber-400/40 bg-amber-400/10",
  };
  return <span className={`inline-block px-2 py-0.5 text-[9px] font-mono tracking-[0.15em] border rounded-sm ${map[value] || "text-slate-300 border-slate-500/40"}`}>{value.toUpperCase()}</span>;
}

export function Counter({ value, suffix = "" }: { value: number; suffix?: string }) {
  const [display, setDisplay] = useState(0);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) { setDisplay(value); return; }
    const start = performance.now();
    const dur = 1100;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / dur);
      setDisplay(Math.round(value * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span ref={ref}>{display.toLocaleString()}{suffix}</span>;
}

export function Meter({ value, label, invert = false }: { value: number; label?: string; invert?: boolean }) {
  const v = Math.max(0, Math.min(100, value));
  const tone = invert ? (v > 60 ? "bg-rose-400" : v > 35 ? "bg-amber-400" : "bg-emerald-400") : v >= 70 ? "bg-cyan-400" : v >= 45 ? "bg-sky-400" : "bg-slate-500";
  return (
    <div>
      {label && <div className="flex justify-between text-[10px] font-mono tracking-widest text-slate-400 mb-1"><span>{label}</span><span>{Math.round(v)}</span></div>}
      <div className="h-1.5 bg-[#141c30] rounded-full overflow-hidden"><div className={`h-full ${tone} transition-all duration-700`} style={{ width: `${v}%` }} /></div>
    </div>
  );
}

export function SectionTitle({ kicker, title, right }: { kicker: string; title: string; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
      <div>
        <div className="text-[10px] font-mono tracking-[0.35em] text-cyan-300/80 mb-1">{kicker}</div>
        <h1 className="font-display text-2xl md:text-3xl font-bold tracking-wide text-white">{title}</h1>
        <div className="h-px w-24 bg-gradient-to-r from-cyan-400 to-transparent mt-2" />
      </div>
      {right}
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="panel p-8 text-center">
      <div className="font-display tracking-[0.25em] text-slate-300 text-sm mb-2">{title}</div>
      <p className="text-slate-400 text-sm max-w-md mx-auto">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function LineChart({ labels, series, colors, height = 180 }: { labels: string[]; series: number[][]; colors: string[]; height?: number }) {
  const width = 640;
  const max = Math.max(...series.flat()) * 1.1;
  const min = Math.min(...series.flat()) * 0.9;
  const x = (i: number, n: number) => 12 + (i * (width - 24)) / Math.max(1, n - 1);
  const y = (v: number) => height - 18 - ((v - min) / Math.max(1, max - min)) * (height - 36);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label="Line chart">
      {[0.25, 0.5, 0.75].map((f) => <line key={f} x1="0" x2={width} y1={height * f} y2={height * f} stroke="#16203a" strokeWidth="1" />)}
      {series.map((s, si) => (
        <g key={si}>
          <polyline fill="none" stroke={colors[si] || "#22d3ee"} strokeWidth="2.5" points={s.map((v, i) => `${x(i, s.length)},${y(v)}`).join(" ")} />
          {s.map((v, i) => <circle key={i} cx={x(i, s.length)} cy={y(v)} r="3" fill={colors[si] || "#22d3ee"} />)}
        </g>
      ))}
      {labels.map((l, i) => <text key={i} x={x(i, labels.length)} y={height - 2} fill="#7d8cab" fontSize="11" textAnchor="middle">{l}</text>)}
    </svg>
  );
}

export function BarList({ items }: { items: { label: string; value: number; max?: number }[] }) {
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <div className="space-y-3">
      {items.map((it) => (
        <div key={it.label}>
          <div className="flex justify-between text-xs mb-1"><span className="text-slate-300">{it.label}</span><span className="font-mono text-cyan-300">{it.value.toLocaleString()}</span></div>
          <div className="h-2 bg-[#141c30] rounded-full overflow-hidden"><div className="h-full bg-gradient-to-r from-cyan-500 to-blue-500 transition-all duration-700" style={{ width: `${(it.value / max) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

export function fmtDate(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "—" : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
