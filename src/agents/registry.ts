// GENERATED from the Rust registry (`engine agents --list`, source of
// truth: engine/src/agents.rs `agent_registry()`). Regenerate after any
// registry change: cargo run --quiet -- agents --list > agents.json, then
// re-emit this file. Parity (ids/names/departments/deps/external flags) is
// covered by test/phase2.test.mjs.
import type { AgentDef } from "../types";

export const AGENTS: AgentDef[] = [
  {
    "id": 1,
    "code": "01",
    "name": "Niche Researcher",
    "department": "Research & Writing",
    "departmentIndex": 1,
    "description": "Maps the owner's niche from trends, pillars, and stored research.",
    "inputs": [
      "trends",
      "voice pillars"
    ],
    "outputs": [
      "niche map"
    ],
    "dependsOn": [],
    "externalAction": false
  },
  {
    "id": 2,
    "code": "02",
    "name": "News Radar",
    "department": "Research & Writing",
    "departmentIndex": 1,
    "description": "Scans permitted news/RSS sources for fresh items in the niche.",
    "inputs": [
      "rss feeds",
      "niche map"
    ],
    "outputs": [
      "news items"
    ],
    "dependsOn": [
      1
    ],
    "externalAction": false
  },
  {
    "id": 3,
    "code": "03",
    "name": "Trend Watcher",
    "department": "Research & Writing",
    "departmentIndex": 1,
    "description": "Discovers and classifies trending topics from connected sources.",
    "inputs": [
      "trend sources"
    ],
    "outputs": [
      "ranked trends"
    ],
    "dependsOn": [
      1,
      2
    ],
    "externalAction": false
  },
  {
    "id": 4,
    "code": "04",
    "name": "Competitor Watcher",
    "department": "Research & Writing",
    "departmentIndex": 1,
    "description": "Tracks public competitor profiles, themes, and formats.",
    "inputs": [
      "competitor profiles"
    ],
    "outputs": [
      "competitor snapshots"
    ],
    "dependsOn": [],
    "externalAction": false
  },
  {
    "id": 5,
    "code": "05",
    "name": "Content Gap Finder",
    "department": "Research & Writing",
    "departmentIndex": 1,
    "description": "Finds underserved questions competitors rarely answer well.",
    "inputs": [
      "trends",
      "competitors"
    ],
    "outputs": [
      "content gaps"
    ],
    "dependsOn": [
      3,
      4
    ],
    "externalAction": false
  },
  {
    "id": 6,
    "code": "06",
    "name": "Idea Generator",
    "department": "Research & Writing",
    "departmentIndex": 1,
    "description": "Turns gaps and trends into ranked post ideas.",
    "inputs": [
      "content gaps",
      "pillars"
    ],
    "outputs": [
      "ideas"
    ],
    "dependsOn": [
      1,
      5
    ],
    "externalAction": false
  },
  {
    "id": 7,
    "code": "07",
    "name": "Hook Lab",
    "department": "Research & Writing",
    "departmentIndex": 1,
    "description": "Crafts and improves opening hooks for top ideas.",
    "inputs": [
      "ideas"
    ],
    "outputs": [
      "hooks"
    ],
    "dependsOn": [
      6
    ],
    "externalAction": false
  },
  {
    "id": 8,
    "code": "08",
    "name": "X Writer",
    "department": "Research & Writing",
    "departmentIndex": 1,
    "description": "Writes original posts and threads from ideas and hooks.",
    "inputs": [
      "ideas",
      "hooks",
      "voice"
    ],
    "outputs": [
      "drafts"
    ],
    "dependsOn": [
      6,
      7
    ],
    "externalAction": false
  },
  {
    "id": 9,
    "code": "09",
    "name": "Copy Humanizer",
    "department": "Research & Writing",
    "departmentIndex": 1,
    "description": "Rewrites mechanical phrasing into natural human copy.",
    "inputs": [
      "drafts"
    ],
    "outputs": [
      "humanized drafts"
    ],
    "dependsOn": [
      8
    ],
    "externalAction": false
  },
  {
    "id": 10,
    "code": "10",
    "name": "Thread & Article Builder",
    "department": "Research & Writing",
    "departmentIndex": 1,
    "description": "Assembles multi-post threads and long-form articles.",
    "inputs": [
      "drafts"
    ],
    "outputs": [
      "threads"
    ],
    "dependsOn": [
      8
    ],
    "externalAction": false
  },
  {
    "id": 11,
    "code": "11",
    "name": "Reply Radar",
    "department": "Replies & Engagement",
    "departmentIndex": 2,
    "description": "Finds public conversations worth joining in the niche.",
    "inputs": [
      "trend sources",
      "mentions"
    ],
    "outputs": [
      "reply candidates"
    ],
    "dependsOn": [
      3
    ],
    "externalAction": false
  },
  {
    "id": 12,
    "code": "12",
    "name": "Reply Scout",
    "department": "Replies & Engagement",
    "departmentIndex": 2,
    "description": "Drafts thoughtful replies for owner review.",
    "inputs": [
      "reply candidates",
      "voice"
    ],
    "outputs": [
      "reply drafts"
    ],
    "dependsOn": [
      11
    ],
    "externalAction": true
  },
  {
    "id": 13,
    "code": "13",
    "name": "Reply Sorter",
    "department": "Replies & Engagement",
    "departmentIndex": 2,
    "description": "Ranks drafted replies by relevance and risk.",
    "inputs": [
      "reply drafts"
    ],
    "outputs": [
      "ranked replies"
    ],
    "dependsOn": [
      12
    ],
    "externalAction": false
  },
  {
    "id": 14,
    "code": "14",
    "name": "Mentions Watcher",
    "department": "Replies & Engagement",
    "departmentIndex": 2,
    "description": "Watches mentions and prepares response drafts.",
    "inputs": [
      "mentions"
    ],
    "outputs": [
      "mention replies"
    ],
    "dependsOn": [
      11
    ],
    "externalAction": true
  },
  {
    "id": 15,
    "code": "15",
    "name": "DM Sorter",
    "department": "Replies & Engagement",
    "departmentIndex": 2,
    "description": "Sorts DM conversations and drafts responses for approval.",
    "inputs": [
      "dm threads"
    ],
    "outputs": [
      "sorted dms",
      "dm drafts"
    ],
    "dependsOn": [
      14
    ],
    "externalAction": true
  },
  {
    "id": 16,
    "code": "16",
    "name": "Hire-Post Catcher",
    "department": "Replies & Engagement",
    "departmentIndex": 2,
    "description": "Spots hiring posts matching the owner's skills.",
    "inputs": [
      "trend sources",
      "pillars"
    ],
    "outputs": [
      "opportunities",
      "application drafts"
    ],
    "dependsOn": [
      3
    ],
    "externalAction": true
  },
  {
    "id": 17,
    "code": "17",
    "name": "Repurposer",
    "department": "Replies & Engagement",
    "departmentIndex": 2,
    "description": "Adapts past posts into fresh formats and angles.",
    "inputs": [
      "content history"
    ],
    "outputs": [
      "repurposed drafts"
    ],
    "dependsOn": [
      9
    ],
    "externalAction": false
  },
  {
    "id": 18,
    "code": "18",
    "name": "Swipe File Keeper",
    "department": "Replies & Engagement",
    "departmentIndex": 2,
    "description": "Curates proven hooks and structures for reuse.",
    "inputs": [
      "hooks",
      "top drafts"
    ],
    "outputs": [
      "swipe entries"
    ],
    "dependsOn": [
      7
    ],
    "externalAction": false
  },
  {
    "id": 19,
    "code": "19",
    "name": "X Link Intake",
    "department": "Replies & Engagement",
    "departmentIndex": 2,
    "description": "Collects and labels links shared in the niche feed.",
    "inputs": [
      "trend sources"
    ],
    "outputs": [
      "link queue"
    ],
    "dependsOn": [
      3
    ],
    "externalAction": false
  },
  {
    "id": 20,
    "code": "20",
    "name": "FAQ-to-Post",
    "department": "Replies & Engagement",
    "departmentIndex": 2,
    "description": "Converts recurring audience questions into posts.",
    "inputs": [
      "pillars",
      "content gaps"
    ],
    "outputs": [
      "faq posts"
    ],
    "dependsOn": [
      6
    ],
    "externalAction": false
  },
  {
    "id": 21,
    "code": "21",
    "name": "Analytics Coach",
    "department": "Analytics & Strategy",
    "departmentIndex": 3,
    "description": "Recommends weight and cadence changes from available metrics.",
    "inputs": [
      "drafts",
      "analytics"
    ],
    "outputs": [
      "coaching notes"
    ],
    "dependsOn": [
      8
    ],
    "externalAction": false
  },
  {
    "id": 22,
    "code": "22",
    "name": "Post-Mortem",
    "department": "Analytics & Strategy",
    "departmentIndex": 3,
    "description": "Explains what worked and what did not in past posts.",
    "inputs": [
      "content history",
      "analytics"
    ],
    "outputs": [
      "post-mortems"
    ],
    "dependsOn": [
      21
    ],
    "externalAction": false
  },
  {
    "id": 23,
    "code": "23",
    "name": "X Analytics Reporter",
    "department": "Analytics & Strategy",
    "departmentIndex": 3,
    "description": "Compiles account performance reports from real metrics.",
    "inputs": [
      "x api metrics"
    ],
    "outputs": [
      "performance report"
    ],
    "dependsOn": [
      21
    ],
    "externalAction": false
  },
  {
    "id": 24,
    "code": "24",
    "name": "Growth Experimenter",
    "department": "Analytics & Strategy",
    "departmentIndex": 3,
    "description": "Designs controlled growth experiments (format, hook, cadence).",
    "inputs": [
      "post-mortems"
    ],
    "outputs": [
      "experiment plans"
    ],
    "dependsOn": [
      22
    ],
    "externalAction": false
  },
  {
    "id": 25,
    "code": "25",
    "name": "Content Calendar",
    "department": "Analytics & Strategy",
    "departmentIndex": 3,
    "description": "Schedules approved drafts into a realistic posting calendar.",
    "inputs": [
      "drafts",
      "experiments"
    ],
    "outputs": [
      "calendar items"
    ],
    "dependsOn": [
      8,
      24
    ],
    "externalAction": false
  },
  {
    "id": 26,
    "code": "26",
    "name": "Format Optimiser",
    "department": "Analytics & Strategy",
    "departmentIndex": 3,
    "description": "Recommends format mix from performance evidence.",
    "inputs": [
      "analytics",
      "drafts"
    ],
    "outputs": [
      "format plan"
    ],
    "dependsOn": [
      22
    ],
    "externalAction": false
  },
  {
    "id": 27,
    "code": "27",
    "name": "X Algorithm Watcher",
    "department": "Analytics & Strategy",
    "departmentIndex": 3,
    "description": "Tracks public guidance on X ranking and reach mechanics.",
    "inputs": [
      "public sources"
    ],
    "outputs": [
      "algorithm notes"
    ],
    "dependsOn": [
      8
    ],
    "externalAction": false
  },
  {
    "id": 28,
    "code": "28",
    "name": "Hot Post Guard",
    "department": "Analytics & Strategy",
    "departmentIndex": 3,
    "description": "Flags breakout posts early so momentum can be supported.",
    "inputs": [
      "live metrics"
    ],
    "outputs": [
      "hot-post alerts"
    ],
    "dependsOn": [
      23
    ],
    "externalAction": false
  },
  {
    "id": 29,
    "code": "29",
    "name": "Top Fans Finder",
    "department": "Analytics & Strategy",
    "departmentIndex": 3,
    "description": "Identifies most supportive audience members from real data.",
    "inputs": [
      "x api engagement"
    ],
    "outputs": [
      "top fans"
    ],
    "dependsOn": [
      23
    ],
    "externalAction": false
  },
  {
    "id": 30,
    "code": "30",
    "name": "Follower Cleanup",
    "department": "Analytics & Strategy",
    "departmentIndex": 3,
    "description": "Recommends follow/unfollow changes — owner approval required.",
    "inputs": [
      "top fans",
      "follower list"
    ],
    "outputs": [
      "cleanup recommendations"
    ],
    "dependsOn": [
      29
    ],
    "externalAction": true
  },
  {
    "id": 31,
    "code": "31",
    "name": "Sponsorship Hunter",
    "department": "Money & Bot Team",
    "departmentIndex": 4,
    "description": "Finds brands that fit the niche for sponsorships.",
    "inputs": [
      "niche map",
      "content gaps"
    ],
    "outputs": [
      "brand leads"
    ],
    "dependsOn": [
      5
    ],
    "externalAction": false
  },
  {
    "id": 32,
    "code": "32",
    "name": "Campaign Radar",
    "department": "Money & Bot Team",
    "departmentIndex": 4,
    "description": "Tracks active and upcoming campaign opportunities.",
    "inputs": [
      "brand leads"
    ],
    "outputs": [
      "campaigns"
    ],
    "dependsOn": [
      31
    ],
    "externalAction": false
  },
  {
    "id": 33,
    "code": "33",
    "name": "Pitch Drafter",
    "department": "Money & Bot Team",
    "departmentIndex": 4,
    "description": "Drafts sponsorship pitches for owner approval.",
    "inputs": [
      "campaigns",
      "rate card"
    ],
    "outputs": [
      "pitch drafts"
    ],
    "dependsOn": [
      32
    ],
    "externalAction": true
  },
  {
    "id": 34,
    "code": "34",
    "name": "Brief Checker",
    "department": "Money & Bot Team",
    "departmentIndex": 4,
    "description": "Checks campaign briefs for deliverables, rights, and red flags.",
    "inputs": [
      "pitch drafts",
      "campaigns"
    ],
    "outputs": [
      "checklist"
    ],
    "dependsOn": [
      33
    ],
    "externalAction": false
  },
  {
    "id": 35,
    "code": "35",
    "name": "Invoice Chaser",
    "department": "Money & Bot Team",
    "departmentIndex": 4,
    "description": "Prepares polite invoice reminders — sending requires approval.",
    "inputs": [
      "invoices"
    ],
    "outputs": [
      "reminder drafts"
    ],
    "dependsOn": [
      34
    ],
    "externalAction": true
  },
  {
    "id": 36,
    "code": "36",
    "name": "Payout Tracker",
    "department": "Money & Bot Team",
    "departmentIndex": 4,
    "description": "Tracks expected and received payouts from connected records.",
    "inputs": [
      "campaigns",
      "invoices"
    ],
    "outputs": [
      "payout status"
    ],
    "dependsOn": [
      32
    ],
    "externalAction": false
  },
  {
    "id": 37,
    "code": "37",
    "name": "Rate Card",
    "department": "Money & Bot Team",
    "departmentIndex": 4,
    "description": "Maintains the owner's published rate card (owner-defined rates).",
    "inputs": [
      "campaigns"
    ],
    "outputs": [
      "rate card"
    ],
    "dependsOn": [
      31
    ],
    "externalAction": false
  },
  {
    "id": 38,
    "code": "38",
    "name": "Chief of Staff",
    "department": "Money & Bot Team",
    "departmentIndex": 4,
    "description": "Rolls up the whole run into one owner briefing.",
    "inputs": [
      "all agent results",
      "approvals"
    ],
    "outputs": [
      "owner briefing"
    ],
    "dependsOn": [
      25,
      33,
      35
    ],
    "externalAction": false
  },
  {
    "id": 39,
    "code": "39",
    "name": "Documentation Agent",
    "department": "Money & Bot Team",
    "departmentIndex": 4,
    "description": "Keeps runbooks and agent docs current after each run.",
    "inputs": [
      "owner briefing"
    ],
    "outputs": [
      "doc updates"
    ],
    "dependsOn": [
      38
    ],
    "externalAction": false
  },
  {
    "id": 40,
    "code": "40",
    "name": "Usage Bot",
    "department": "Money & Bot Team",
    "departmentIndex": 4,
    "description": "Reports agent activity, API usage, and spend against caps.",
    "inputs": [
      "agent jobs",
      "api usage"
    ],
    "outputs": [
      "usage report"
    ],
    "dependsOn": [
      38
    ],
    "externalAction": false
  }
];
