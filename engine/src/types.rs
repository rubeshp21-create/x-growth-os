//! Domain types — mirrors of `src/types.ts` with identical JSON representation
//! (camelCase fields; string enums with the same spellings) so the existing
//! frontend consumes Rust output without changes.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DataProvenance {
    #[serde(rename = "VERIFIED DATA")]
    VerifiedData,
    #[serde(rename = "ESTIMATED ANALYSIS")]
    EstimatedAnalysis,
    #[serde(rename = "AI INTERPRETATION")]
    AiInterpretation,
    #[serde(rename = "DEMO DATA")]
    DemoData,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TrendCategory {
    Breaking,
    Emerging,
    Accelerating,
    Mainstream,
    Declining,
    Evergreen,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Trend {
    pub id: String,
    pub topic: String,
    pub description: String,
    pub category: TrendCategory,
    pub source: String,
    pub source_url: String,
    pub discovered_at: String,
    pub keywords: Vec<String>,
    /// 0–100 conversation velocity (acceleration, NOT raw volume).
    pub velocity: i64,
    pub maturity: i64,
    pub audience_relevance: i64,
    /// 0–100, higher = more saturated competition.
    pub competition: i64,
    pub evidence_quality: i64,
    pub provenance: DataProvenance,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScoreBreakdown {
    pub trend_relevance: i64,
    pub audience_relevance: i64,
    pub originality: i64,
    /// Penalty component, displayed for transparency (100 − originality).
    pub competitive_saturation: i64,
    pub timeliness: i64,
    pub discussion_potential: i64,
    pub brand_alignment: i64,
    pub evidence_quality: i64,
    pub total: i64,
}

/// Scoring weights (percentages; normalized internally).
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Weights {
    pub trend_relevance: i64,
    pub audience_relevance: i64,
    pub originality: i64,
    pub timeliness: i64,
    pub discussion_potential: i64,
    pub brand_alignment: i64,
    pub evidence_quality: i64,
}

impl Default for Weights {
    /// Same defaults as `DEFAULT_SETTINGS.weights` in the frontend store.
    fn default() -> Self {
        Self {
            trend_relevance: 20,
            audience_relevance: 20,
            originality: 15,
            timeliness: 15,
            discussion_potential: 10,
            brand_alignment: 12,
            evidence_quality: 8,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Competitor {
    pub id: String,
    pub handle: String,
    pub name: String,
    pub url: String,
    pub niche: String,
    pub themes: Vec<String>,
    pub posts_per_week: i64,
    pub dominant_formats: Vec<String>,
    pub style: String,
    pub engagement_signal: i64,
    pub consistency: i64,
    pub gaps: Vec<String>,
    pub differentiation: Vec<String>,
    pub provenance: DataProvenance,
    pub added_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DraftStatus {
    #[serde(rename = "draft")]
    Draft,
    #[serde(rename = "approved")]
    Approved,
    #[serde(rename = "archived")]
    Archived,
    #[serde(rename = "saved")]
    Saved,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ContentFormat {
    #[serde(rename = "Short Post")]
    ShortPost,
    Educational,
    Opinion,
    Contrarian,
    Storytelling,
    #[serde(rename = "Industry Analysis")]
    IndustryAnalysis,
    Thread,
    Question,
    #[serde(rename = "Personal Brand")]
    PersonalBrand,
    #[serde(rename = "Timely Commentary")]
    TimelyCommentary,
}

impl ContentFormat {
    pub fn all() -> [ContentFormat; 8] {
        [
            ContentFormat::ShortPost,
            ContentFormat::Educational,
            ContentFormat::Contrarian,
            ContentFormat::IndustryAnalysis,
            ContentFormat::Question,
            ContentFormat::Storytelling,
            ContentFormat::PersonalBrand,
            ContentFormat::TimelyCommentary,
        ]
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Draft {
    pub id: String,
    pub text: String,
    pub hook: String,
    pub format: ContentFormat,
    pub category: String,
    pub audience: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trend_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trend_topic: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_url: Option<String>,
    pub score: ScoreBreakdown,
    pub recommendation_reason: String,
    pub posting_window: String,
    pub status: DraftStatus,
    pub created_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub run_id: Option<String>,
    pub provenance: DataProvenance,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum StageStatus {
    #[serde(rename = "PENDING")]
    Pending,
    #[serde(rename = "RUNNING")]
    Running,
    #[serde(rename = "COMPLETED")]
    Completed,
    #[serde(rename = "PARTIALLY COMPLETED")]
    PartiallyCompleted,
    #[serde(rename = "FAILED")]
    Failed,
    #[serde(rename = "SKIPPED")]
    Skipped,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageRecord {
    pub id: i64,
    pub name: String,
    pub status: StageStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub started_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub completed_at: Option<String>,
    pub detail: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum RunStatus {
    #[serde(rename = "RUNNING")]
    Running,
    #[serde(rename = "COMPLETED")]
    Completed,
    #[serde(rename = "PARTIALLY COMPLETED")]
    PartiallyCompleted,
    #[serde(rename = "FAILED")]
    Failed,
    #[serde(rename = "CANCELLED")]
    Cancelled,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResearchRun {
    pub id: String,
    pub started_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub completed_at: Option<String>,
    pub status: RunStatus,
    pub stages: Vec<StageRecord>,
    pub trends_found: i64,
    pub opportunities: i64,
    pub drafts_generated: i64,
    pub summary: String,
    pub provenance: DataProvenance,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceConfig {
    pub tone: String,
    pub formality: String,
    pub personality: String,
    /// "Concise" | "Standard" | "Detailed"
    pub length: String,
    pub audience: String,
    pub industry: String,
    pub pillars: Vec<String>,
    pub style: String,
}

impl Default for VoiceConfig {
    /// Same defaults as `DEFAULT_SETTINGS.voice` in the frontend store.
    fn default() -> Self {
        Self {
            tone: "Analytical".into(),
            formality: "Professional".into(),
            personality: "Direct, evidence-first".into(),
            length: "Standard".into(),
            audience: "builders, founders, and tech operators".into(),
            industry: "AI & technology".into(),
            pillars: vec![
                "AI systems".into(),
                "Building in public".into(),
                "Product strategy".into(),
                "Creator growth".into(),
            ],
            style: "Clear hooks, short paragraphs, measured conclusions".into(),
        }
    }
}

/// Input to the autonomous pipeline. All fields optional: missing data falls
/// back to the clearly-labeled demo adapters, exactly as the frontend did.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PipelineInput {
    pub trends: Option<Vec<Trend>>,
    pub competitors: Option<Vec<Competitor>>,
    pub voice: Option<VoiceConfig>,
    pub weights: Option<Weights>,
    /// Echoed in the Stage-01 detail string (mirrors the TS pipeline).
    pub backend_url: Option<String>,
    pub draft_count: Option<usize>,
    /// Per-stage simulated latency for live progress rendering (ms).
    /// `None` → 520–940ms like the UI; `Some(0)` → instant (CLI/CI/tests).
    pub stage_delay_ms: Option<u64>,
    pub reduce_motion: Option<bool>,
}

/// Everything a completed cycle produces — the exact payload the Overview UI
/// persists (run record + drafts, plus the resolved inputs for auditing).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PipelineOutput {
    pub run: ResearchRun,
    pub drafts: Vec<Draft>,
    pub trends: Vec<Trend>,
    pub competitors: Vec<Competitor>,
    /// Which engine produced this result.
    pub engine: String,
}
