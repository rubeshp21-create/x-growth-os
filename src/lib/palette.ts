// Command-palette matching (Phase 11C). Pure and framework-free so the
// ranking rules are unit-testable without rendering. Ranking: label
// prefix matches first, then label substring, then keyword/group hits;
// original order is preserved within a rank (stable sort).
export interface FilterableCommand {
  label: string;
  group: string;
  keywords?: string;
}

export function filterCommands<T extends FilterableCommand>(commands: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...commands];
  const scored: Array<{ cmd: T; rank: number }> = [];
  for (const cmd of commands) {
    const label = cmd.label.toLowerCase();
    const haystack = `${label} ${(cmd.keywords ?? "").toLowerCase()} ${cmd.group.toLowerCase()}`;
    let rank = -1;
    if (label.startsWith(q)) rank = 0;
    else if (label.includes(q)) rank = 1;
    else if (haystack.includes(q)) rank = 2;
    if (rank >= 0) scored.push({ cmd, rank });
  }
  scored.sort((a, b) => a.rank - b.rank);
  return scored.map((s) => s.cmd);
}

/** Ctrl/Cmd+K chord test, shared by the shell listener and tests. */
export function isPaletteChord(e: { ctrlKey?: boolean; metaKey?: boolean; key?: string }): boolean {
  return Boolean((e.ctrlKey || e.metaKey) && typeof e.key === "string" && e.key.toLowerCase() === "k");
}
