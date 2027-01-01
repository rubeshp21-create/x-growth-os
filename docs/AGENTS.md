# The 40 specialist agents — registry, orchestration, approvals

Source of truth: `engine/src/agents.rs` (`agent_registry()`). The TypeScript
mirror `src/agents/registry.ts` is generated from it (`engine agents --list`)
and parity-tested in `test/phase2.test.mjs`. Rust tests enforce: exactly 40
agents, 10 per department, unique ids, valid acyclic dependencies.

## Departments

| Dept | Range | Agents |
|---|---|---|
| 1 Research & Writing | 01–10 | Niche Researcher · News Radar · Trend Watcher · Competitor Watcher · Content Gap Finder · Idea Generator · Hook Lab · X Writer · Copy Humanizer · Thread & Article Builder |
| 2 Replies & Engagement | 11–20 | Reply Radar · Reply Scout · Reply Sorter · Mentions Watcher · DM Sorter · Hire-Post Catcher · Repurposer · Swipe File Keeper · X Link Intake · FAQ-to-Post |
| 3 Analytics & Strategy | 21–30 | Analytics Coach · Post-Mortem · X Analytics Reporter · Growth Experimenter · Content Calendar · Format Optimiser · X Algorithm Watcher · Hot Post Guard · Top Fans Finder · Follower Cleanup |
| 4 Money & Bot Team | 31–40 | Sponsorship Hunter · Campaign Radar · Pitch Drafter · Brief Checker · Invoice Chaser · Payout Tracker · Rate Card · Chief of Staff · Documentation Agent · Usage Bot |

## Running

- **App (Agent Control page):** Start Full Workflow, run a department, or run
  a single agent. Pause/Resume/Cancel act between agents. Duplicate runs are
  refused while one is active. Runs execute in dependency order.
- **Rust engine (preferred):** `POST /agents/run` (SSE), body
  `{ mode: "full" | "department" | "agent", department?: 1-4, agentId?: 1-40,
  trends?, competitors?, voice?, weights?, stageDelayMs? }`.
  Controls: `POST /agents/cancel | /agents/pause | /agents/resume`.
  `GET /agents`, `GET /agents/jobs`.
- **CLI:** `x-growth-os-engine agents --list` · `agents --fast` ·
  `agents --department 2` · `agents --agent 33 --output job.json`.
- **Static hosting fallback:** the identical contract runs in TypeScript
  (`src/lib/agentRunner.ts`) when no Rust engine is reachable (GitHub Pages).

## Approval rule (hard guarantee)

Seven agents prepare external actions — Reply Scout (12), Mentions Watcher
(14), DM Sorter (15), Hire-Post Catcher (16), Follower Cleanup (30),
Pitch Drafter (33), Invoice Chaser (35). They only create `pending`
approvals. `POST /approvals/decide { id, decision }` (or the UI buttons)
records the owner's decision exactly once; **approving never sends
anything** — the owner sends approved items manually. There is no code path
in the engine or UI that publishes, replies, DMs, follows, pitches, or
reminds on its own.

## Honesty rules

- Agents without a connected live source (news, mentions, DMs, account
  metrics, payouts…) finish **PARTIALLY COMPLETED** and say so; account
  metrics stay **UNAVAILABLE** — never invented (Phase 4 connects the
  official X API/RSS/AI adapters behind the same interfaces).
- Every result carries provenance (`DEMO DATA` while demo adapters feed the
  run). Rates, revenue, fans, and impressions are never fabricated.
- One agent failing marks only that agent FAILED; the run continues.
