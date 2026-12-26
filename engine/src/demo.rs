//! Labeled demo datasets — Rust port of `src/data/demo.ts` (identical
//! records). Used only when a pipeline input doesn't supply its own
//! trends/competitors (e.g. CLI runs, GitHub Actions snapshots).

use crate::types::{Competitor, DataProvenance, Trend, TrendCategory};

pub const STAGE_NAMES: [&str; 10] = [
    "Connectivity Check",
    "Trend Discovery",
    "Competitor Analysis",
    "Audience Intelligence",
    "Account Analysis",
    "Opportunity Detection",
    "Content Strategy",
    "Draft Generation",
    "Quality Assurance",
    "Final Intelligence Report",
];

fn s(v: &[&str]) -> Vec<String> {
    v.iter().map(|x| x.to_string()).collect()
}

pub fn demo_trends() -> Vec<Trend> {
    use TrendCategory::*;
    let p = DataProvenance::DemoData;
    vec![
        Trend {
            id: "t1".into(),
            topic: "Autonomous AI agents moving from demos to production workflows".into(),
            description: "Teams are publishing hands-on reports on agents that plan, browse, and execute multi-step tasks — shifting conversation from capability hype to reliability, cost control, and human oversight.".into(),
            category: Accelerating,
            source: "The Verge — AI coverage".into(),
            source_url: "https://www.theverge.com/ai-artificial-intelligence".into(),
            discovered_at: "2026-12-25T06:15:00Z".into(),
            keywords: s(&["AI agents", "automation", "workflows", "reliability"]),
            velocity: 86, maturity: 58, audience_relevance: 92, competition: 64, evidence_quality: 78,
            provenance: p,
        },
        Trend {
            id: "t2".into(),
            topic: "Small models beating frontier models on narrow enterprise tasks".into(),
            description: "Practitioners report fine-tuned small language models outperforming large general models on domain-specific tasks at a fraction of inference cost.".into(),
            category: Emerging,
            source: "Hacker News discussion thread".into(),
            source_url: "https://news.ycombinator.com".into(),
            discovered_at: "2026-12-25T07:02:00Z".into(),
            keywords: s(&["SLM", "fine-tuning", "inference cost", "enterprise AI"]),
            velocity: 71, maturity: 34, audience_relevance: 84, competition: 38, evidence_quality: 66,
            provenance: p,
        },
        Trend {
            id: "t3".into(),
            topic: "Voice-first interfaces becoming the default mobile interaction".into(),
            description: "Real-time voice agents are being embedded into consumer apps; creators are testing voice notes and live audio formats as primary content channels.".into(),
            category: Emerging,
            source: "TechCrunch — consumer tech".into(),
            source_url: "https://techcrunch.com".into(),
            discovered_at: "2026-12-25T08:40:00Z".into(),
            keywords: s(&["voice AI", "real-time audio", "interfaces"]),
            velocity: 74, maturity: 41, audience_relevance: 76, competition: 45, evidence_quality: 70,
            provenance: p,
        },
        Trend {
            id: "t4".into(),
            topic: "Creator monetization pivots toward owned audiences and newsletters".into(),
            description: "Creators publicly discuss reducing platform dependency by converting followers into email subscribers and community members with direct revenue paths.".into(),
            category: Mainstream,
            source: "The Information — media business".into(),
            source_url: "https://www.theinformation.com".into(),
            discovered_at: "2026-12-25T05:30:00Z".into(),
            keywords: s(&["creator economy", "newsletters", "owned audience"]),
            velocity: 63, maturity: 72, audience_relevance: 81, competition: 57, evidence_quality: 74,
            provenance: p,
        },
        Trend {
            id: "t5".into(),
            topic: "Open-source AI video generation reaching production quality".into(),
            description: "New open video models are being benchmarked against paid tools; production teams evaluate licensing, speed, and consistency trade-offs.".into(),
            category: Accelerating,
            source: "Ars Technica — AI".into(),
            source_url: "https://arstechnica.com/ai/".into(),
            discovered_at: "2026-12-25T09:12:00Z".into(),
            keywords: s(&["AI video", "open source", "generation"]),
            velocity: 82, maturity: 49, audience_relevance: 68, competition: 71, evidence_quality: 69,
            provenance: p,
        },
        Trend {
            id: "t6".into(),
            topic: "Software buyers demanding proof: benchmarks over brand claims".into(),
            description: "Buyers increasingly ask for reproducible benchmarks and case evidence instead of marketing claims in AI tooling conversation threads.".into(),
            category: Evergreen,
            source: "Product Hunt — daily products".into(),
            source_url: "https://www.producthunt.com".into(),
            discovered_at: "2026-12-25T04:05:00Z".into(),
            keywords: s(&["benchmarks", "SaaS", "buyer trust"]),
            velocity: 52, maturity: 85, audience_relevance: 88, competition: 33, evidence_quality: 81,
            provenance: p,
        },
        Trend {
            id: "t7".into(),
            topic: "Indie hackers shipping micro-SaaS with AI wrappers + niche data".into(),
            description: "Solo builders report that proprietary narrow datasets, not the model, are the durable advantage in AI micro-products.".into(),
            category: Mainstream,
            source: "Indie Hackers — community".into(),
            source_url: "https://www.indiehackers.com".into(),
            discovered_at: "2026-12-25T06:55:00Z".into(),
            keywords: s(&["micro-SaaS", "indie", "moats"]),
            velocity: 59, maturity: 66, audience_relevance: 90, competition: 52, evidence_quality: 72,
            provenance: p,
        },
        Trend {
            id: "t8".into(),
            topic: "Regulation-first product design in the EU AI ecosystem".into(),
            description: "Companies are redesigning AI features around documentation, consent, and audit trails as compliance becomes a purchase requirement.".into(),
            category: Breaking,
            source: "Reuters — technology".into(),
            source_url: "https://www.reuters.com/technology/".into(),
            discovered_at: "2026-12-25T10:20:00Z".into(),
            keywords: s(&["AI regulation", "compliance", "EU AI Act"]),
            velocity: 79, maturity: 55, audience_relevance: 70, competition: 41, evidence_quality: 84,
            provenance: p,
        },
    ]
}

pub fn demo_competitors() -> Vec<Competitor> {
    let p = DataProvenance::DemoData;
    vec![
        Competitor {
            id: "c1".into(),
            handle: "@buildinpublic".into(),
            name: "Build In Public (demo profile)".into(),
            url: "https://x.com/buildinpublic".into(),
            niche: "Startup building / SaaS".into(),
            themes: s(&["revenue milestones", "product launches", "lessons learned"]),
            posts_per_week: 9,
            dominant_formats: s(&["Short Post", "Storytelling", "Screenshot-style updates"]),
            style: "Transparent, numbers-forward, first-person".into(),
            engagement_signal: 78,
            consistency: 88,
            gaps: s(&[
                "Rarely explains technical systems behind the numbers",
                "Little long-form educational content",
            ]),
            differentiation: s(&[
                "Publish teardown-style breakdowns competitors skip",
                "Pair metrics with the system that produced them",
            ]),
            provenance: p,
            added_at: "2026-12-20T10:00:00Z".into(),
        },
        Competitor {
            id: "c2".into(),
            handle: "@ailearnlab".into(),
            name: "AI Learn Lab (demo profile)".into(),
            url: "https://x.com".into(),
            niche: "AI education".into(),
            themes: s(&["tool roundups", "tutorials", "model releases"]),
            posts_per_week: 12,
            dominant_formats: s(&["Educational", "Thread", "Question"]),
            style: "Enthusiastic explainer, list-heavy".into(),
            engagement_signal: 71,
            consistency: 82,
            gaps: s(&[
                "Heavy on news, light on original experiments",
                "Few contrarian or critical takes",
            ]),
            differentiation: s(&[
                "Run original small experiments and report results",
                "Add critical evaluation, not just summaries",
            ]),
            provenance: p,
            added_at: "2026-12-21T10:00:00Z".into(),
        },
        Competitor {
            id: "c3".into(),
            handle: "@systemsnotes".into(),
            name: "Systems Notes (demo profile)".into(),
            url: "https://x.com".into(),
            niche: "Product & systems thinking".into(),
            themes: s(&["frameworks", "case studies", "industry analysis"]),
            posts_per_week: 5,
            dominant_formats: s(&["Industry Analysis", "Opinion", "Thread"]),
            style: "Analytical, calm, framework-driven".into(),
            engagement_signal: 66,
            consistency: 64,
            gaps: s(&[
                "Lower posting cadence creates openings on timely topics",
                "Audience asks questions that go unanswered",
            ]),
            differentiation: s(&[
                "Out-publish on breaking topics with fast analysis",
                "Answer recurring audience questions competitors ignore",
            ]),
            provenance: p,
            added_at: "2026-12-22T10:00:00Z".into(),
        },
    ]
}
