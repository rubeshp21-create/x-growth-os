// Ctrl+K command palette (Phase 11C). Keyboard-first overlay: type to
// filter, arrows to move, Enter to run, Esc to close. Pure CSS/transform
// entrance only — no per-frame JS — and fully reduced-motion safe via the
// global CSS kill rules.
import { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { filterCommands, type FilterableCommand } from "../lib/palette";

export interface PaletteCommand extends FilterableCommand {
  id: string;
  action: () => void;
}

export function CommandPalette({ open, onClose, commands }: { open: boolean; onClose: () => void; commands: PaletteCommand[] }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const filtered = useMemo(() => filterCommands(commands, query), [commands, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
    const t = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(t);
  }, [open ]);

  useEffect(() => setActive(0), [query]);

  if (!open) return null;

  const runAt = (i: number) => {
    const cmd = filtered[i];
    if (!cmd) return;
    onClose();
    cmd.action();
  };

  return (
    <div
      className="fixed inset-0 z-[90] bg-black/70 backdrop-blur-sm flex items-start justify-center p-3 pt-[10vh]"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div role="dialog" aria-modal="true" aria-label="Command palette" className="panel w-full max-w-xl overflow-hidden">
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-white/[0.07]">
          <Search size={16} className="text-cyan-300 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, Math.max(filtered.length - 1, 0))); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
              else if (e.key === "Enter") { e.preventDefault(); runAt(active); }
              else if (e.key === "Escape") { e.preventDefault(); onClose(); }
            }}
            placeholder="Jump to a page or run an action…"
            className="w-full bg-transparent outline-none text-sm text-slate-100 placeholder:text-slate-500"
            aria-label="Filter commands"
          />
          <kbd className="text-[10px] font-mono text-slate-500 border border-white/10 rounded px-1.5 py-0.5 shrink-0">ESC</kbd>
        </div>
        <div className="max-h-[50vh] overflow-y-auto p-1.5" role="listbox" aria-label="Commands">
          {filtered.length === 0 && <p className="px-3 py-6 text-center text-xs text-slate-500">No commands match “{query}”.</p>}
          {filtered.map((cmd, i) => (
            <button
              key={cmd.id}
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setActive(i)}
              onClick={() => runAt(i)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors ${i === active ? "bg-cyan-400/10 text-slate-50" : "text-slate-300"}`}
            >
              <span className="flex-1 min-w-0">
                <span className="block text-[13px] font-medium truncate">{cmd.label}</span>
              </span>
              <span className="text-[10px] uppercase tracking-[0.14em] text-slate-500 shrink-0">{cmd.group}</span>
            </button>
          ))}
        </div>
        <div className="px-4 py-2.5 border-t border-white/[0.07] text-[10px] text-slate-500 flex gap-4">
          <span><kbd className="font-mono text-slate-400">↑↓</kbd> navigate</span>
          <span><kbd className="font-mono text-slate-400">↵</kbd> run</span>
          <span><kbd className="font-mono text-slate-400">esc</kbd> close</span>
          <span className="ml-auto font-mono">ctrl + k</span>
        </div>
      </div>
    </div>
  );
}
