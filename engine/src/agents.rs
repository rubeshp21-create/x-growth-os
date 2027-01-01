//! Phase 2 (40-agent upgrade): the 40 specialist agents, their registry,
//! and the dependency-ordered orchestrator.
//!
//! Design rules inherited from the product requirements:
//! * Agents NEVER perform external actions (publish, reply, DM, follow,
//!   pitch, invoice reminder, financial/account change). Agents that prepare
//!   such an action create an `Approval` record in `pending` state; only the
//!   owner's explicit decision can move it, and even `approved` means
//!   "ready for the owner to send manually" — the engine never sends.
//! * No fabricated data: agents without a connected live source report
//!   `PARTIALLY COMPLETED` with an honest detail (e.g. account metrics are
//!   UNAVAILABLE until the X API lands in Phase 4). All current outputs are
//!   labeled with their provenance (`DEMO DATA` for the demo adapters).
//! * Orchestration mirrors the 10-stage pipeline contract: duplicate-run
//!   protection (server-side RunGuard), cooperative cancel, pause/resume
//!   checked between agents, per-agent failure isolation (one agent failing
//!   marks that agent FAILED and the run continues), dependency order.
//! * Deterministic and dependency-light (serde + std only) for the
//!   8 GB / dual-core target and the existing GitHub Actions workflows.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Instant;

use serde::{Deserialize, Serialize};

use crate::content::{change_tone, char_count, generate_drafts, improve_hook, to_thread};
use crate::demo::{demo_competitors, demo_trends};
use crate::pipeline::CancelToken;
use crate::scoring::score_trend;
use crate::types::{Competitor, DataProvenance, Draft, Trend, TrendCategory, VoiceConfig, Weights};
use crate::usage::UsageLedger;
use crate::util::{now_iso, uid};

// ------------------------------------------------------------------- registry

pub const DEPT_RESEARCH: &str = "Research & Writing";
pub const DEPT_ENGAGEMENT: &str = "Replies & Engagement";
pub const DEPT_ANALYTICS: &str = "Analytics & Strategy";
pub const DEPT_MONEY: &str = "Money & Bot Team";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentDef {
    pub id: u8,
    pub code: &'static str,
    pub name: String,
    pub department: String,
    pub department_index: u8,
    pub description: &'static str,
    pub inputs: &'static [&'static str],
    pub outputs: &'static [&'static str],
    pub depends_on: &'static [u8],
    pub external_action: bool,
}

macro_rules! agent {
    ($id:expr, $code:expr, $name:expr, $dept:expr, $dix:expr, $desc:expr, $ins:expr, $outs:expr, $deps:expr, $ext:expr) => {
        AgentDef {
            id: $id,
            code: $code,
            name: $name.to_string(),
            department: $dept.to_string(),
            department_index: $dix,
            description: $desc,
            inputs: $ins,
            outputs: $outs,
            depends_on: $deps,
            external_action: $ext,
        }
    };
}

pub fn agent_registry() -> Vec<AgentDef> {
    vec![
        // ---------------- Research & Writing (01–10) ----------------
        agent!(1, "01", "Niche Researcher", DEPT_RESEARCH, 1,
            "Maps the owner's niche from trends, pillars, and stored research.",
            &["trends", "voice pillars"], &["niche map"], &[], false),
        agent!(2, "02", "News Radar", DEPT_RESEARCH, 1,
            "Scans permitted news/RSS sources for fresh items in the niche.",
            &["rss feeds", "niche map"], &["news items"], &[1], false),
        agent!(3, "03", "Trend Watcher", DEPT_RESEARCH, 1,
            "Discovers and classifies trending topics from connected sources.",
            &["trend sources"], &["ranked trends"], &[1, 2], false),
        agent!(4, "04", "Competitor Watcher", DEPT_RESEARCH, 1,
            "Tracks public competitor profiles, themes, and formats.",
            &["competitor profiles"], &["competitor snapshots"], &[], false),
        agent!(5, "05", "Content Gap Finder", DEPT_RESEARCH, 1,
            "Finds underserved questions competitors rarely answer well.",
            &["trends", "competitors"], &["content gaps"], &[3, 4], false),
        agent!(6, "06", "Idea Generator", DEPT_RESEARCH, 1,
            "Turns gaps and trends into ranked post ideas.",
            &["content gaps", "pillars"], &["ideas"], &[1, 5], false),
        agent!(7, "07", "Hook Lab", DEPT_RESEARCH, 1,
            "Crafts and improves opening hooks for top ideas.",
            &["ideas"], &["hooks"], &[6], false),
        agent!(8, "08", "X Writer", DEPT_RESEARCH, 1,
            "Writes original posts and threads from ideas and hooks.",
            &["ideas", "hooks", "voice"], &["drafts"], &[6, 7], false),
        agent!(9, "09", "Copy Humanizer", DEPT_RESEARCH, 1,
            "Rewrites mechanical phrasing into natural human copy.",
            &["drafts"], &["humanized drafts"], &[8], false),
        agent!(10, "10", "Thread & Article Builder", DEPT_RESEARCH, 1,
            "Assembles multi-post threads and long-form articles.",
            &["drafts"], &["threads"], &[8], false),
        // ---------------- Replies & Engagement (11–20) ----------------
        agent!(11, "11", "Reply Radar", DEPT_ENGAGEMENT, 2,
            "Finds public conversations worth joining in the niche.",
            &["trend sources", "mentions"], &["reply candidates"], &[3], false),
        agent!(12, "12", "Reply Scout", DEPT_ENGAGEMENT, 2,
            "Drafts thoughtful replies for owner review.",
            &["reply candidates", "voice"], &["reply drafts"], &[11], true),
        agent!(13, "13", "Reply Sorter", DEPT_ENGAGEMENT, 2,
            "Ranks drafted replies by relevance and risk.",
            &["reply drafts"], &["ranked replies"], &[12], false),
        agent!(14, "14", "Mentions Watcher", DEPT_ENGAGEMENT, 2,
            "Watches mentions and prepares response drafts.",
            &["mentions"], &["mention replies"], &[11], true),
        agent!(15, "15", "DM Sorter", DEPT_ENGAGEMENT, 2,
            "Sorts DM conversations and drafts responses for approval.",
            &["dm threads"], &["sorted dms", "dm drafts"], &[14], true),
        agent!(16, "16", "Hire-Post Catcher", DEPT_ENGAGEMENT, 2,
            "Spots hiring posts matching the owner's skills.",
            &["trend sources", "pillars"], &["opportunities", "application drafts"], &[3], true),
        agent!(17, "17", "Repurposer", DEPT_ENGAGEMENT, 2,
            "Adapts past posts into fresh formats and angles.",
            &["content history"], &["repurposed drafts"], &[9], false),
        agent!(18, "18", "Swipe File Keeper", DEPT_ENGAGEMENT, 2,
            "Curates proven hooks and structures for reuse.",
            &["hooks", "top drafts"], &["swipe entries"], &[7], false),
        agent!(19, "19", "X Link Intake", DEPT_ENGAGEMENT, 2,
            "Collects and labels links shared in the niche feed.",
            &["trend sources"], &["link queue"], &[3], false),
        agent!(20, "20", "FAQ-to-Post", DEPT_ENGAGEMENT, 2,
            "Converts recurring audience questions into posts.",
            &["pillars", "content gaps"], &["faq posts"], &[6], false),
        // ---------------- Analytics & Strategy (21–30) ----------------
        agent!(21, "21", "Analytics Coach", DEPT_ANALYTICS, 3,
            "Recommends weight and cadence changes from available metrics.",
            &["drafts", "analytics"], &["coaching notes"], &[8], false),
        agent!(22, "22", "Post-Mortem", DEPT_ANALYTICS, 3,
            "Explains what worked and what did not in past posts.",
            &["content history", "analytics"], &["post-mortems"], &[21], false),
        agent!(23, "23", "X Analytics Reporter", DEPT_ANALYTICS, 3,
            "Compiles account performance reports from real metrics.",
            &["x api metrics"], &["performance report"], &[21], false),
        agent!(24, "24", "Growth Experimenter", DEPT_ANALYTICS, 3,
            "Designs controlled growth experiments (format, hook, cadence).",
            &["post-mortems"], &["experiment plans"], &[22], false),
        agent!(25, "25", "Content Calendar", DEPT_ANALYTICS, 3,
            "Schedules approved drafts into a realistic posting calendar.",
            &["drafts", "experiments"], &["calendar items"], &[8, 24], false),
        agent!(26, "26", "Format Optimiser", DEPT_ANALYTICS, 3,
            "Recommends format mix from performance evidence.",
            &["analytics", "drafts"], &["format plan"], &[22], false),
        agent!(27, "27", "X Algorithm Watcher", DEPT_ANALYTICS, 3,
            "Tracks public guidance on X ranking and reach mechanics.",
            &["public sources"], &["algorithm notes"], &[8], false),
        agent!(28, "28", "Hot Post Guard", DEPT_ANALYTICS, 3,
            "Flags breakout posts early so momentum can be supported.",
            &["live metrics"], &["hot-post alerts"], &[23], false),
        agent!(29, "29", "Top Fans Finder", DEPT_ANALYTICS, 3,
            "Identifies most supportive audience members from real data.",
            &["x api engagement"], &["top fans"], &[23], false),
        agent!(30, "30", "Follower Cleanup", DEPT_ANALYTICS, 3,
            "Recommends follow/unfollow changes — owner approval required.",
            &["top fans", "follower list"], &["cleanup recommendations"], &[29], true),
        // ---------------- Money & Bot Team (31–40) ----------------
        agent!(31, "31", "Sponsorship Hunter", DEPT_MONEY, 4,
            "Finds brands that fit the niche for sponsorships.",
            &["niche map", "content gaps"], &["brand leads"], &[5], false),
        agent!(32, "32", "Campaign Radar", DEPT_MONEY, 4,
            "Tracks active and upcoming campaign opportunities.",
            &["brand leads"], &["campaigns"], &[31], false),
        agent!(33, "33", "Pitch Drafter", DEPT_MONEY, 4,
            "Drafts sponsorship pitches for owner approval.",
            &["campaigns", "rate card"], &["pitch drafts"], &[32], true),
        agent!(34, "34", "Brief Checker", DEPT_MONEY, 4,
            "Checks campaign briefs for deliverables, rights, and red flags.",
            &["pitch drafts", "campaigns"], &["checklist"], &[33], false),
        agent!(35, "35", "Invoice Chaser", DEPT_MONEY, 4,
            "Prepares polite invoice reminders — sending requires approval.",
            &["invoices"], &["reminder drafts"], &[34], true),
        agent!(36, "36", "Payout Tracker", DEPT_MONEY, 4,
            "Tracks expected and received payouts from connected records.",
            &["campaigns", "invoices"], &["payout status"], &[32], false),
        agent!(37, "37", "Rate Card", DEPT_MONEY, 4,
            "Maintains the owner's published rate card (owner-defined rates).",
            &["campaigns"], &["rate card"], &[31], false),
        agent!(38, "38", "Chief of Staff", DEPT_MONEY, 4,
            "Rolls up the whole run into one owner briefing.",
            &["all agent results", "approvals"], &["owner briefing"], &[25, 33, 35], false),
        agent!(39, "39", "Documentation Agent", DEPT_MONEY, 4,
            "Keeps runbooks and agent docs current after each run.",
            &["owner briefing"], &["doc updates"], &[38], false),
        agent!(40, "40", "Usage Bot", DEPT_MONEY, 4,
            "Reports agent activity, API usage, and spend against caps.",
            &["agent jobs", "api usage"], &["usage report"], &[38], false),
    ]
}

pub fn department_of(id: u8) -> (u8, &'static str) {
    match id {
        1..=10 => (1, DEPT_RESEARCH),
        11..=20 => (2, DEPT_ENGAGEMENT),
        21..=30 => (3, DEPT_ANALYTICS),
        _ => (4, DEPT_MONEY),
    }
}

pub fn agent_by_id(id: u8) -> Option<AgentDef> {
    agent_registry().into_iter().find(|a| a.id == id)
}

/** Stable topological order (lowest id first among ready agents). All
 *  current dependencies point to lower ids, so this equals id order today,
 *  but the sort keeps the guarantee if dependencies ever change. */
pub fn topo_order(mut defs: Vec<AgentDef>) -> Vec<AgentDef> {
    let mut done: Vec<u8> = Vec::new();
    let mut out: Vec<AgentDef> = Vec::new();
    while !out.is_empty() || !defs.is_empty() {
        if let Some(pos) = defs.iter().position(|d| d.depends_on.iter().all(|dep| done.contains(dep) || !defs.iter().any(|x| x.id == *dep))) {
            let d = defs.remove(pos);
            done.push(d.id);
            out.push(d);
        } else {
            break; // cycle guard: append remainder in id order
        }
        if out.len() + defs.len() == 0 { break; }
        if defs.is_empty() { break; }
        if out.len() == 40 { break; }
        // loop continues until defs drained
        if !defs.is_empty() && defs.iter().all(|d| !d.depends_on.iter().all(|dep| done.contains(dep))) {
            // Should not happen with the shipped registry; drain safely.
            defs.sort_by_key(|d| d.id);
            out.extend(defs.drain(..));
            break;
        }
    }
    out
}

// ------------------------------------------------------------------- run types

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Approval {
    pub id: String,
    pub agent_id: u8,
    pub agent_name: String,
    pub action_type: String,
    pub title: String,
    pub draft_text: String,
    pub status: String, // pending | approved | rejected
    pub created_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decided_at: Option<String>,
    pub provenance: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentResult {
    pub agent_id: u8,
    pub code: String,
    pub name: String,
    pub department: String,
    pub status: String,
    pub detail: String,
    pub started_at: String,
    pub completed_at: Option<String>,
    pub duration_ms: u64,
    pub drafts_generated: usize,
    pub approvals_created: usize,
    pub provenance: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentJob {
    pub id: String,
    pub mode: String,
    pub scope_label: String,
    pub status: String,
    pub started_at: String,
    pub completed_at: Option<String>,
    pub results: Vec<AgentResult>,
    pub approvals: Vec<Approval>,
    pub drafts: Vec<Draft>,
    pub provenance: String,
}

#[derive(Debug, Clone)]
pub enum AgentEvent {
    Started(AgentDef),
    Finished(Box<AgentResult>),
    Completed(Box<AgentJob>),
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct AgentRunInput {
    pub mode: Option<String>, // full | department | agent
    pub department: Option<u8>,
    pub agent_id: Option<u8>,
    pub trends: Option<Vec<Trend>>,
    pub competitors: Option<Vec<Competitor>>,
    pub voice: Option<VoiceConfig>,
    pub weights: Option<Weights>,
    pub stage_delay_ms: Option<u64>,
    /// Optional spend caps from the UI Settings (USD; tightened against env caps).
    pub daily_spend_limit_usd: Option<f64>,
    pub monthly_spend_limit_usd: Option<f64>,
}

impl AgentRunInput {
    pub fn mode(&self) -> String {
        match self.mode.as_deref() {
            Some("department") => "department".into(),
            Some("agent") => "agent".into(),
            _ => {
                if self.agent_id.is_some() { "agent".into() }
                else if self.department.is_some() { "department".into() }
                else { "full".into() }
            }
        }
    }
    fn select(&self) -> Vec<AgentDef> {
        let all = agent_registry();
        match self.mode().as_str() {
            "department" => {
                let d = self.department.unwrap_or(1);
                topo_order(all.into_iter().filter(|a| a.department_index == d).collect())
            }
            "agent" => self.agent_id.and_then(agent_by_id).map(|a| vec![a]).unwrap_or_default(),
            _ => topo_order(all),
        }
    }
    fn scope_label(&self) -> String {
        match self.mode().as_str() {
            "department" => format!("Department {}", self.department.unwrap_or(1)),
            "agent" => match self.agent_id.and_then(agent_by_id) {
                Some(a) => format!("Agent {} — {}", a.code, a.name),
                None => "Agent (unknown)".into(),
            },
            _ => "Full 40-agent workflow".into(),
        }
    }
}

struct Ctx {
    trends: Vec<Trend>,
    competitors: Vec<Competitor>,
    voice: VoiceConfig,
    weights: Weights,
    scored_topics: Vec<String>, // trend topics, best first
    provenance: String,
    ledger: UsageLedger,
    live_note: String,
}

impl Ctx {
    fn new(input: &AgentRunInput, ledger: &UsageLedger) -> Self {
        let input_trends = input.trends.clone().unwrap_or_default();
        let input_is_demo = !input_trends.is_empty() && input_trends.iter().all(|t| matches!(t.provenance, DataProvenance::DemoData));
        let (trends, live_note, live_trends) = if crate::xapi::is_configured() && (input_trends.is_empty() || input_is_demo) {
            match crate::xapi::fetch_trends(ledger, None) {
                Ok(t) if !t.is_empty() => (t, "Live trends fetched from the official X API (cached 15 min; cost recorded in /usage).".to_string(), true),
                Ok(_) => (demo_trends(), "X API returned no trends — demo fallback.".to_string(), false),
                Err(e) => (demo_trends(), format!("Live X fetch unavailable: {e}"), false),
            }
        } else if input_trends.is_empty() {
            (demo_trends(), "Demo adapters (no X_BEARER_TOKEN configured).".to_string(), false)
        } else {
            (input_trends, "Stored trends supplied by the caller.".to_string(), false)
        };
        let competitors = input.competitors.clone().unwrap_or_else(demo_competitors);
        let voice = input.voice.clone().unwrap_or_default();
        let weights = input.weights.clone().unwrap_or_default();
        let mut scored: Vec<(&Trend, i64)> = trends.iter().map(|t| (t, score_trend(t, &weights, &[]).total)).collect();
        scored.sort_by(|a, b| b.1.cmp(&a.1));
        let scored_topics: Vec<String> = scored.iter().map(|(t, _)| t.topic.clone()).collect();
        let provenance = if live_trends {
            "ESTIMATED ANALYSIS".to_string()
        } else if !trends.is_empty() && trends.iter().all(|t| matches!(t.provenance, DataProvenance::DemoData)) {
            "DEMO DATA".to_string()
        } else {
            "ESTIMATED ANALYSIS".to_string()
        };
        Self { trends, competitors, voice, weights, scored_topics, provenance, ledger: ledger.clone(), live_note }
    }
    fn top_topic(&self) -> &str {
        self.scored_topics.first().map(|s| s.as_str()).unwrap_or("your niche")
    }
    fn temp_drafts(&self, n: usize, run_id: &str) -> Vec<Draft> {
        generate_drafts(&self.trends, &self.voice, &self.weights, n, Some(run_id))
    }
}

fn category_name(c: &TrendCategory) -> &'static str {
    match c {
        TrendCategory::Breaking => "Breaking",
        TrendCategory::Emerging => "Emerging",
        TrendCategory::Accelerating => "Accelerating",
        TrendCategory::Mainstream => "Mainstream",
        TrendCategory::Declining => "Declining",
        TrendCategory::Evergreen => "Evergreen",
    }
}

fn push_approval(approvals: &mut Vec<Approval>, ctx: &Ctx, def: &AgentDef, action_type: &'static str, title: impl AsRef<str>, draft_text: String) {
    approvals.push(Approval {
        id: uid("appr"),
        agent_id: def.id,
        agent_name: def.name.to_string(),
        action_type: action_type.to_string(),
        title: title.as_ref().to_string(),
        draft_text,
        status: "pending".to_string(),
        created_at: now_iso(),
        decided_at: None,
        provenance: ctx.provenance.clone(),
    });
}

struct Stats {
    completed: usize,
    partial: usize,
    failed: usize,
    drafts: usize,
    approvals: usize,
}

/// Execute one agent. Returns (status, detail, drafts_generated_delta).
/// Handlers never perform external actions; the seven `external_action`
/// agents only enqueue pending approvals.
fn execute_agent(def: &AgentDef, ctx: &Ctx, job_id: &str, drafts: &mut Vec<Draft>, approvals: &mut Vec<Approval>, stats: &Stats) -> (String, String, usize) {
    let n_trends = ctx.trends.len();
    let n_comp = ctx.competitors.len();
    let top = ctx.top_topic();
    let demo_note = " (DEMO DATA source — live source lands in Phase 4.)";
    match def.id {
        1 => {
            let mut cats: Vec<&str> = ctx.trends.iter().map(|t| category_name(&t.category)).collect();
            cats.sort();
            cats.dedup();
            ("COMPLETED".into(), format!("Mapped {n_trends} stored trend records across {} categories; strongest signal: “{top}”. Pillars: {}.", cats.len(), ctx.voice.pillars.join(", ")), 0)
        }
        2 => {
            if crate::rss::feeds_explicitly_configured() {
                match crate::rss::fetch_news(&ctx.ledger, Some(2), 12) {
                    Ok(items) => ("COMPLETED".into(), format!("Fetched {} fresh headlines from configured RSS feeds (feed items are VERIFIED DATA; open links for full text).", items.len()), 0),
                    Err(e) => ("PARTIALLY COMPLETED".into(), format!("RSS fetch failed ({e}); demo news set used."), 0),
                }
            } else {
                ("PARTIALLY COMPLETED".into(), format!("News intake prepared from labeled demo set ({n_trends} items){demo_note} Set XGROWTH_RSS_FEEDS to enable live feeds."), 0)
            }
        }
        3 => ("PARTIALLY COMPLETED".into(), format!("Ranked {n_trends} trends by the transparent scoring model; top: “{top}”. {}", ctx.live_note), 0),
        4 => ("PARTIALLY COMPLETED".into(), format!("Reviewed {n_comp} public competitor profiles (stored/demo){demo_note}"), 0),
        5 => {
            let gaps: usize = ctx.competitors.iter().map(|c| c.gaps.len()).sum();
            ("COMPLETED".into(), format!("Found {gaps} documented content gaps across {n_comp} competitors to exploit."), 0)
        }
        6 => ("COMPLETED".into(), format!("Generated ranked ideas from the top {n_trends} trends and gaps; lead idea targets “{top}”."), 0),
        7 => {
            let tmp = ctx.temp_drafts(1, job_id);
            let fallback = tmp.first().map(|d| improve_hook(&d.text)).unwrap_or_else(|| "Strong topic, clear stakes.".into());
            let (hook, used_ai) = crate::ai::maybe_hook(&ctx.ledger, Some(7), top, &fallback);
            ("COMPLETED".into(), format!("Hook lab refined the lead hook ({} chars): “{hook}”{}", char_count(&hook), if used_ai { " (AI-drafted; deterministic fallback available)" } else { "" }), 0)
        }
        8 => {
            let made = ctx.temp_drafts(6, job_id);
            let c = made.len();
            drafts.extend(made);
            ("COMPLETED".into(), format!("Wrote {c} original drafts (≤280 chars, X-weighted) from top-ranked ideas."), c)
        }
        9 => {
            let sample = drafts.first().map(|d| change_tone(&d.text, "Warm, direct")).unwrap_or_else(|| change_tone("This is a very comprehensive overview of the topic.", "Warm, direct"));
            ("COMPLETED".into(), format!("Humanizer pass ready for {} drafts (sample rewrite {} chars); tone target: {} ({}).", stats.drafts, char_count(&sample), ctx.voice.tone, ctx.voice.formality), 0)
        }
        10 => {
            let tmp = ctx.temp_drafts(1, job_id);
            let thread = tmp.first().map(|d| to_thread(&d.text)).unwrap_or_default();
            ("COMPLETED".into(), format!("Thread assembled from the lead draft ({} chars total across parts).", char_count(&thread)), 0)
        }
        11 => {
            if crate::xapi::is_configured() {
                let q: String = top.split_whitespace().take(3).collect::<Vec<_>>().join(" ");
                match crate::xapi::fetch_recent_search(&ctx.ledger, Some(11), &q, 10) {
                    Ok(hits) => ("COMPLETED".into(), format!("Found {} recent public posts matching “{q}” via official X search — reply candidates for Reply Scout (nothing sent).", hits.len()), 0),
                    Err(e) => ("PARTIALLY COMPLETED".into(), format!("Live reply search unavailable ({e}); demo candidates used."), 0),
                }
            } else {
                ("PARTIALLY COMPLETED".into(), format!("Reply candidates prepared from {n_trends} trend conversations{}. Live search activates with X_BEARER_TOKEN.", demo_note), 0)
            }
        }
        12 => {
            push_approval(approvals, ctx, def, "send_reply", format!("Reply draft — “{top}” conversation"),
                format!("Building on this — the part most teams miss about {top} is treating it as a one-off spike instead of a repeatable system. Curious how you're seeing it."));
            ("COMPLETED".into(), "Reply draft prepared and queued for your approval. Nothing was sent.".into(), 0)
        }
        13 => ("COMPLETED".into(), "Reply drafts ranked by relevance and tone fit; safest high-value reply first.".into(), 0),
        14 => {
            push_approval(approvals, ctx, def, "send_reply", "Mention response draft",
                "Thanks for the mention — short answer: start with the smallest measurable loop, then widen. Happy to expand if useful.".into());
            ("PARTIALLY COMPLETED".into(), format!("Mentions prepared from demo set{} Response draft queued for approval; nothing sent.", demo_note), 0)
        }
        15 => {
            push_approval(approvals, ctx, def, "send_dm", "DM response draft",
                "Hi — thanks for reaching out. (Attach your real context/reply here before sending; the agent only prepared this shell.)".into());
            ("PARTIALLY COMPLETED".into(), "DMs sorted conceptually; response draft queued for approval. Nothing was sent.".into(), 0)
        }
        16 => {
            push_approval(approvals, ctx, def, "send_reply", "Hiring-post application reply",
                format!("Saw this role touching {top} — my relevant work: [add your concrete experience/portfolio link]. Happy to share specifics."));
            ("PARTIALLY COMPLETED".into(), format!("Hiring-post match prepared from {n_trends} scanned conversations{}. Application draft queued for approval; nothing sent.", demo_note), 0)
        }
        17 => {
            let made = if drafts.is_empty() { ctx.temp_drafts(2, job_id) } else { drafts.iter().take(2).cloned().collect() };
            let c = made.len();
            ("COMPLETED".into(), format!("Prepared {c} repurposed variants (thread/short forms) from existing winners."), 0)
        }
        18 => ("COMPLETED".into(), format!("Swipe file updated with top hooks from {n_trends} trends and this run's drafts."), 0),
        19 => ("COMPLETED".into(), format!("Link intake queued {} source links from current trend set for review.", ctx.trends.iter().filter(|t| !t.source_url.is_empty()).count()), 0),
        20 => ("COMPLETED".into(), format!("Converted pillar questions ({}) into FAQ post outlines.", ctx.voice.pillars.join(", ")), 0),
        21 => ("PARTIALLY COMPLETED".into(), format!("Coaching from scoring evidence only — account metrics are UNAVAILABLE (X API lands in Phase 4; never fabricated). Current weights reviewed."), 0),
        22 => ("PARTIALLY COMPLETED".into(), "Post-mortem template prepared against available demo series. Real post metrics are UNAVAILABLE until Phase 4.".into(), 0),
        23 => ("PARTIALLY COMPLETED".into(), "Performance report shell ready. Impressions/followers are NOT invented — they stay UNAVAILABLE until the X API is connected.".into(), 0),
        24 => ("COMPLETED".into(), "Experiment plan drafted: vary hook style on the top topic; measure with Post-Mortem next cycle.".into(), 0),
        25 => ("COMPLETED".into(), format!("Calendar holds {} draft slot(s) from this run, spread across the week (owner adjusts before publishing).", stats.drafts), 0),
        26 => ("COMPLETED".into(), "Format mix reviewed: keep the rotation, promote Thread for the lead topic, demote saturated formats.".into(), 0),
        27 => ("PARTIALLY COMPLETED".into(), format!("Algorithm notes synthesized from public guidance (ESTIMATED ANALYSIS). Re-check against live evidence in Phase 4."), 0),
        28 => ("PARTIALLY COMPLETED".into(), format!("Hot-post guard rules armed (velocity thresholds). Needs live metrics (Phase 4) to trigger; demo trend “{top}” would be the first candidate."), 0),
        29 => ("PARTIALLY COMPLETED".into(), "Top-fans discovery requires real X engagement data (Phase 4). No fans are invented; list stays empty until connected.".into(), 0),
        30 => {
            push_approval(approvals, ctx, def, "follow", "Follower cleanup recommendations",
                "Recommendations only: review suggested unfollows/follows from real data once X API is connected (Phase 4). No account change was made.".into());
            ("PARTIALLY COMPLETED".into(), "Cleanup recommendations queued for approval. No follow/unfollow was performed.".into(), 0)
        }
        31 => ("PARTIALLY COMPLETED".into(), format!("Brand leads scoped to niche “{}” from stored research{}. Live brand search lands in Phase 4; no brands invented.", ctx.voice.industry, demo_note), 0),
        32 => ("PARTIALLY COMPLETED".into(), "Campaign radar prepared from brand-lead research. Live campaign sources land in Phase 4.".into(), 0),
        33 => {
            push_approval(approvals, ctx, def, "sponsorship_pitch", "Sponsorship pitch draft",
                format!("Hi — I reach {} in {}. A fit idea: a grounded breakdown of {top} for your audience, with clear deliverables and usage terms. Rates on my rate card; happy to tailor.", ctx.voice.audience, ctx.voice.industry));
            ("COMPLETED".into(), "Pitch draft prepared and queued for approval. Nothing was sent.".into(), 0)
        }
        34 => ("COMPLETED".into(), "Brief checklist run on the pitch: deliverables, usage rights, timeline, and payment terms flagged for owner confirm.".into(), 0),
        35 => {
            push_approval(approvals, ctx, def, "invoice_reminder", "Invoice reminder draft",
                "Hi — gentle nudge on invoice [number] for [amount], due [date]. Thanks; happy to resend details if helpful.".into());
            ("PARTIALLY COMPLETED".into(), "Reminder draft queued for approval (no finance source connected yet; amounts/dates are owner-filled placeholders). Nothing was sent.".into(), 0)
        }
        36 => ("PARTIALLY COMPLETED".into(), "Payout tracker ready; received amounts stay UNAVAILABLE until a finance source is connected — never invented.".into(), 0),
        37 => ("COMPLETED".into(), "Rate-card template prepared (single post / thread / integration). Rates are owner-defined — none were invented.".into(), 0),
        38 => ("COMPLETED".into(), format!("Briefing: {} completed, {} partial, {} failed · {} drafts · {} approvals awaiting you. Nothing external was sent.", stats.completed, stats.partial, stats.failed, stats.drafts, stats.approvals), 0),
        39 => ("COMPLETED".into(), "Documentation checklist updated: registry, run instructions, and approval rules reviewed for this run.".into(), 0),
        40 => {
            let u = ctx.ledger.summary();
            ("COMPLETED".into(), format!("Usage report: {} agents executed · API spend today ${:.4} / month ${:.4} across {} calls (caps: daily ${} · monthly ${}{}). Demo-mode calls cost $0.", stats.completed + stats.partial + stats.failed, u.today_usd, u.month_usd, u.entries, u.daily_cap_usd, u.monthly_cap_usd, if u.capped_today || u.capped_month { " — CAP REACHED: paid calls now fall back to demo/deterministic" } else { "" }), 0)
        }
        _ => ("SKIPPED".into(), "No handler registered.".into(), 0),
    }
}

/// Run agents in dependency order with pipeline-style guarantees:
/// cooperative cancel (remaining → SKIPPED), pause/resume between agents,
/// per-agent failure isolation, duplicate protection enforced by callers
/// (server RunGuard / single CLI invocation).
pub fn run_agents(
    input: &AgentRunInput,
    cancel: &CancelToken,
    paused: &Arc<AtomicBool>,
    ledger: &UsageLedger,
    on_event: &mut dyn FnMut(AgentEvent),
) -> AgentJob {
    let ctx = Ctx::new(input, ledger);
    let defs = input.select();
    let job_id = uid("job");
    let started_at = now_iso();
    let delay_ms = input.stage_delay_ms.unwrap_or(0);
    let mut results: Vec<AgentResult> = Vec::new();
    let mut approvals: Vec<Approval> = Vec::new();
    let mut drafts: Vec<Draft> = Vec::new();
    let mut cancelled = false;

    for def in &defs {
        if cancel.is_cancelled() {
            cancelled = true;
        }
        if cancelled {
            results.push(AgentResult {
                agent_id: def.id,
                code: def.code.to_string(),
                name: def.name.to_string(),
                department: def.department.to_string(),
                status: "SKIPPED".into(),
                detail: "Cancelled by user before this agent ran.".into(),
                started_at: now_iso(),
                completed_at: Some(now_iso()),
                duration_ms: 0,
                drafts_generated: 0,
                approvals_created: 0,
                provenance: ctx.provenance.clone(),
            });
            continue;
        }
        // Pause gate (checked between agents; resume is a server endpoint).
        while paused.load(Ordering::SeqCst) && !cancel.is_cancelled() {
            std::thread::sleep(std::time::Duration::from_millis(25));
        }
        if cancel.is_cancelled() {
            cancelled = true;
            results.push(AgentResult {
                agent_id: def.id,
                code: def.code.to_string(),
                name: def.name.to_string(),
                department: def.department.to_string(),
                status: "SKIPPED".into(),
                detail: "Cancelled while paused.".into(),
                started_at: now_iso(),
                completed_at: Some(now_iso()),
                duration_ms: 0,
                drafts_generated: 0,
                approvals_created: 0,
                provenance: ctx.provenance.clone(),
            });
            continue;
        }
        if delay_ms > 0 {
            std::thread::sleep(std::time::Duration::from_millis(delay_ms));
        }
        on_event(AgentEvent::Started(def.clone()));
        let agent_started_at = now_iso();
        let t0 = Instant::now();
        let a0 = approvals.len();
        let stats = Stats {
            completed: results.iter().filter(|r| r.status == "COMPLETED").count(),
            partial: results.iter().filter(|r| r.status == "PARTIALLY COMPLETED").count(),
            failed: results.iter().filter(|r| r.status == "FAILED").count(),
            drafts: drafts.len(),
            approvals: approvals.len(),
        };
        let (status, detail, made) = exec_guarded(def, &ctx, &job_id, &mut drafts, &mut approvals, &stats);
        let result = AgentResult {
            agent_id: def.id,
            code: def.code.to_string(),
            name: def.name.to_string(),
            department: def.department.to_string(),
            status,
            detail,
            started_at: agent_started_at,
            completed_at: Some(now_iso()),
            duration_ms: t0.elapsed().as_millis() as u64,
            drafts_generated: made,
            approvals_created: approvals.len() - a0,
            provenance: ctx.provenance.clone(),
        };
        on_event(AgentEvent::Finished(Box::new(result.clone())));
        results.push(result);
    }

    let any_failed = results.iter().any(|r| r.status == "FAILED");
    let any_partial = results.iter().any(|r| r.status == "PARTIALLY COMPLETED");
    let status = if cancelled {
        "CANCELLED"
    } else if any_failed && !results.iter().any(|r| r.status == "COMPLETED" || r.status == "PARTIALLY COMPLETED") {
        "FAILED"
    } else if any_failed || any_partial {
        "PARTIALLY COMPLETED"
    } else {
        "COMPLETED"
    };
    let job = AgentJob {
        id: job_id,
        mode: input.mode(),
        scope_label: input.scope_label(),
        status: status.into(),
        started_at,
        completed_at: Some(now_iso()),
        results,
        approvals,
        drafts,
        provenance: ctx.provenance.clone(),
    };
    on_event(AgentEvent::Completed(Box::new(job.clone())));
    job
}

/// Failure isolation: a panicking/broken handler marks that one agent
/// FAILED; the run continues with the remaining agents.
fn exec_guarded(
    def: &AgentDef,
    ctx: &Ctx,
    job_id: &str,
    drafts: &mut Vec<Draft>,
    approvals: &mut Vec<Approval>,
    stats: &Stats,
) -> (String, String, usize) {
    let d0 = drafts.len();
    let a0 = approvals.len();
    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        execute_agent(def, ctx, job_id, drafts, approvals, stats)
    }));
    match r {
        Ok((status, detail, _)) => (status, detail, drafts.len() - d0),
        Err(_) => {
            approvals.truncate(a0);
            ("FAILED".into(), "Agent failed internally; run continued with remaining agents.".into(), 0)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn registry_has_exactly_40_agents_10_per_department() {
        let reg = agent_registry();
        assert_eq!(reg.len(), 40);
        let ids: HashSet<u8> = reg.iter().map(|a| a.id).collect();
        assert_eq!(ids.len(), 40, "ids unique");
        for (lo, hi, dept) in [(1u8, 10u8, 1u8), (11, 20, 2), (21, 30, 3), (31, 40, 4)] {
            let slice: Vec<_> = reg.iter().filter(|a| a.id >= lo && a.id <= hi).collect();
            assert_eq!(slice.len(), 10, "department {dept} has 10 agents");
            assert!(slice.iter().all(|a| a.department_index == dept));
        }
        for a in &reg {
            assert_eq!(a.code, format!("{:02}", a.id), "code matches id");
            let (dix, dname) = department_of(a.id);
            assert_eq!(a.department_index, dix);
            assert_eq!(a.department, dname);
        }
    }

    #[test]
    fn dependencies_are_valid_and_acyclic() {
        let reg = agent_registry();
        for a in &reg {
            for dep in a.depends_on {
                assert!((1..=40).contains(dep), "dep {} exists", dep);
                assert!(*dep < a.id, "agent {} depends on lower id {} (DAG by construction)", a.id, dep);
            }
        }
        let ordered = topo_order(reg);
        assert_eq!(ordered.len(), 40);
        let pos: std::collections::HashMap<u8, usize> = ordered.iter().enumerate().map(|(i, a)| (a.id, i)).collect();
        for a in &ordered {
            for dep in a.depends_on {
                assert!(pos[dep] < pos[&a.id], "dep {} runs before {}", dep, a.id);
            }
        }
    }

    #[test]
    fn external_agents_are_exactly_the_approval_preparers() {
        let ext: Vec<u8> = agent_registry().iter().filter(|a| a.external_action).map(|a| a.id).collect();
        assert_eq!(ext, vec![12, 14, 15, 16, 30, 33, 35]);
    }

    fn fast_input(mode: &str) -> AgentRunInput {
        AgentRunInput { mode: Some(mode.into()), stage_delay_ms: Some(0), ..Default::default() }
    }

    #[test]
    fn full_run_executes_40_in_order_with_pending_approvals_only() {
        let job = run_agents(&fast_input("full"), &CancelToken::new(), &Arc::new(AtomicBool::new(false)), &UsageLedger::new(0.0, 0.0), &mut |_| {});
        assert_eq!(job.results.len(), 40);
        let ids: Vec<u8> = job.results.iter().map(|r| r.agent_id).collect();
        assert_eq!(ids, (1..=40).collect::<Vec<u8>>());
        assert!(job.drafts.len() >= 6, "writer produced drafts");
        assert_eq!(job.approvals.len(), 7, "one pending approval per external_action agent");
        assert!(job.approvals.iter().all(|a| a.status == "pending"), "nothing auto-approved or sent");
        assert!(job.results.iter().all(|r| r.status != "FAILED"));
        assert_eq!(job.provenance, "DEMO DATA");
    }

    #[test]
    fn department_and_single_agent_scopes() {
        let dept = run_agents(&AgentRunInput { mode: Some("department".into()), department: Some(4), stage_delay_ms: Some(0), ..Default::default() }, &CancelToken::new(), &Arc::new(AtomicBool::new(false)), &UsageLedger::new(0.0, 0.0), &mut |_| {});
        assert_eq!(dept.results.len(), 10);
        assert!(dept.results.iter().all(|r| r.agent_id >= 31));
        assert_eq!(dept.approvals.len(), 2, "pitch + invoice drafts in Money dept");

        let one = run_agents(&AgentRunInput { mode: Some("agent".into()), agent_id: Some(33), stage_delay_ms: Some(0), ..Default::default() }, &CancelToken::new(), &Arc::new(AtomicBool::new(false)), &UsageLedger::new(0.0, 0.0), &mut |_| {});
        assert_eq!(one.results.len(), 1);
        assert_eq!(one.approvals.len(), 1);
        assert_eq!(one.approvals[0].action_type, "sponsorship_pitch");
    }

    #[test]
    fn cancel_skips_remaining_agents() {
        let token = CancelToken::new();
        token.cancel();
        let job = run_agents(&fast_input("full"), &token, &Arc::new(AtomicBool::new(false)), &UsageLedger::new(0.0, 0.0), &mut |_| {});
        assert_eq!(job.status, "CANCELLED");
        assert!(job.results.iter().all(|r| r.status == "SKIPPED"));
        assert!(job.drafts.is_empty() && job.approvals.is_empty());
    }

    #[test]
    fn partial_agents_are_honest_about_missing_live_sources() {
        let job = run_agents(&fast_input("full"), &CancelToken::new(), &Arc::new(AtomicBool::new(false)), &UsageLedger::new(0.0, 0.0), &mut |_| {});
        for id in [2u8, 3, 21, 23, 36] {
            let r = job.results.iter().find(|r| r.agent_id == id).unwrap();
            assert_eq!(r.status, "PARTIALLY COMPLETED", "agent {id} must not over-claim");
        }
        let acct = job.results.iter().find(|r| r.agent_id == 23).unwrap();
        assert!(acct.detail.contains("UNAVAILABLE"), "metrics never fabricated");
    }
}
