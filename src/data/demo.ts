import type { Competitor, Trend } from "../types";

// IMPORTANT: All records below are DEMO DATA used until real data sources
// (X API / RSS / public feeds) are configured. They are clearly labeled in
// the UI and are never presented as live X-native analytics.

export const DEMO_TRENDS: Trend[] = [
  {
    id: "t1", topic: "Autonomous AI agents moving from demos to production workflows",
    description: "Teams are publishing hands-on reports on agents that plan, browse, and execute multi-step tasks — shifting conversation from capability hype to reliability, cost control, and human oversight.",
    category: "Accelerating", source: "The Verge — AI coverage", sourceUrl: "https://www.theverge.com/ai-artificial-intelligence",
    discoveredAt: "2026-12-25T06:15:00Z", keywords: ["AI agents", "automation", "workflows", "reliability"],
    velocity: 86, maturity: 58, audienceRelevance: 92, competition: 64, evidenceQuality: 78, provenance: "DEMO DATA",
  },
  {
    id: "t2", topic: "Small models beating frontier models on narrow enterprise tasks",
    description: "Practitioners report fine-tuned small language models outperforming large general models on domain-specific tasks at a fraction of inference cost.",
    category: "Emerging", source: "Hacker News discussion thread", sourceUrl: "https://news.ycombinator.com",
    discoveredAt: "2026-12-25T07:02:00Z", keywords: ["SLM", "fine-tuning", "inference cost", "enterprise AI"],
    velocity: 71, maturity: 34, audienceRelevance: 84, competition: 38, evidenceQuality: 66, provenance: "DEMO DATA",
  },
  {
    id: "t3", topic: "Voice-first interfaces becoming the default mobile interaction",
    description: "Real-time voice agents are being embedded into consumer apps; creators are testing voice notes and live audio formats as primary content channels.",
    category: "Emerging", source: "TechCrunch — consumer tech", sourceUrl: "https://techcrunch.com",
    discoveredAt: "2026-12-25T08:40:00Z", keywords: ["voice AI", "real-time audio", "interfaces"],
    velocity: 74, maturity: 41, audienceRelevance: 76, competition: 45, evidenceQuality: 70, provenance: "DEMO DATA",
  },
  {
    id: "t4", topic: "Creator monetization pivots toward owned audiences and newsletters",
    description: "Creators publicly discuss reducing platform dependency by converting followers into email subscribers and community members with direct revenue paths.",
    category: "Mainstream", source: "The Information — media business", sourceUrl: "https://www.theinformation.com",
    discoveredAt: "2026-12-25T05:30:00Z", keywords: ["creator economy", "newsletters", "owned audience"],
    velocity: 63, maturity: 72, audienceRelevance: 81, competition: 57, evidenceQuality: 74, provenance: "DEMO DATA",
  },
  {
    id: "t5", topic: "Open-source AI video generation reaching production quality",
    description: "New open video models are being benchmarked against paid tools; production teams evaluate licensing, speed, and consistency trade-offs.",
    category: "Accelerating", source: "Ars Technica — AI", sourceUrl: "https://arstechnica.com/ai/",
    discoveredAt: "2026-12-25T09:12:00Z", keywords: ["AI video", "open source", "generation"],
    velocity: 82, maturity: 49, audienceRelevance: 68, competition: 71, evidenceQuality: 69, provenance: "DEMO DATA",
  },
  {
    id: "t6", topic: "Software buyers demanding proof: benchmarks over brand claims",
    description: "Buyers increasingly ask for reproducible benchmarks and case evidence instead of marketing claims in AI tooling conversation threads.",
    category: "Evergreen", source: "Product Hunt — daily products", sourceUrl: "https://www.producthunt.com",
    discoveredAt: "2026-12-25T04:05:00Z", keywords: ["benchmarks", "SaaS", "buyer trust"],
    velocity: 52, maturity: 85, audienceRelevance: 88, competition: 33, evidenceQuality: 81, provenance: "DEMO DATA",
  },
  {
    id: "t7", topic: "Indie hackers shipping micro-SaaS with AI wrappers + niche data",
    description: "Solo builders report that proprietary narrow datasets, not the model, are the durable advantage in AI micro-products.",
    category: "Mainstream", source: "Indie Hackers — community", sourceUrl: "https://www.indiehackers.com",
    discoveredAt: "2026-12-25T06:55:00Z", keywords: ["micro-SaaS", "indie", "moats"],
    velocity: 59, maturity: 66, audienceRelevance: 90, competition: 52, evidenceQuality: 72, provenance: "DEMO DATA",
  },
  {
    id: "t8", topic: "Regulation-first product design in the EU AI ecosystem",
    description: "Companies are redesigning AI features around documentation, consent, and audit trails as compliance becomes a purchase requirement.",
    category: "Breaking", source: "Reuters — technology", sourceUrl: "https://www.reuters.com/technology/",
    discoveredAt: "2026-12-25T10:20:00Z", keywords: ["AI regulation", "compliance", "EU AI Act"],
    velocity: 79, maturity: 55, audienceRelevance: 70, competition: 41, evidenceQuality: 84, provenance: "DEMO DATA",
  },
];

export const DEMO_COMPETITORS: Competitor[] = [
  {
    id: "c1", handle: "@buildinpublic", name: "Build In Public (demo profile)", url: "https://x.com/buildinpublic",
    niche: "Startup building / SaaS", themes: ["revenue milestones", "product launches", "lessons learned"],
    postsPerWeek: 9, dominantFormats: ["Short Post", "Storytelling", "Screenshot-style updates"],
    style: "Transparent, numbers-forward, first-person", engagementSignal: 78, consistency: 88,
    gaps: ["Rarely explains technical systems behind the numbers", "Little long-form educational content"],
    differentiation: ["Publish teardown-style breakdowns competitors skip", "Pair metrics with the system that produced them"],
    provenance: "DEMO DATA", addedAt: "2026-12-20T10:00:00Z",
  },
  {
    id: "c2", handle: "@ailearnlab", name: "AI Learn Lab (demo profile)", url: "https://x.com",
    niche: "AI education", themes: ["tool roundups", "tutorials", "model releases"],
    postsPerWeek: 12, dominantFormats: ["Educational", "Thread", "Question"],
    style: "Enthusiastic explainer, list-heavy", engagementSignal: 71, consistency: 82,
    gaps: ["Heavy on news, light on original experiments", "Few contrarian or critical takes"],
    differentiation: ["Run original small experiments and report results", "Add critical evaluation, not just summaries"],
    provenance: "DEMO DATA", addedAt: "2026-12-21T10:00:00Z",
  },
  {
    id: "c3", handle: "@systemsnotes", name: "Systems Notes (demo profile)", url: "https://x.com",
    niche: "Product & systems thinking", themes: ["frameworks", "case studies", "industry analysis"],
    postsPerWeek: 5, dominantFormats: ["Industry Analysis", "Opinion", "Thread"],
    style: "Analytical, calm, framework-driven", engagementSignal: 66, consistency: 64,
    gaps: ["Lower posting cadence creates openings on timely topics", "Audience asks questions that go unanswered"],
    differentiation: ["Out-publish on breaking topics with fast analysis", "Answer recurring audience questions competitors ignore"],
    provenance: "DEMO DATA", addedAt: "2026-12-22T10:00:00Z",
  },
];

export const DEMO_SERIES = {
  labels: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  followers: [12480, 12590, 12670, 12810, 12940, 13060, 13215],
  impressions: [18200, 21900, 19800, 26400, 24100, 22700, 27900],
  engagement: [940, 1180, 1050, 1420, 1310, 1240, 1580],
};

export const PIPELINE_STAGES = [
  "Connectivity Check", "Trend Discovery", "Competitor Analysis", "Audience Intelligence",
  "Account Analysis", "Opportunity Detection", "Content Strategy", "Draft Generation",
  "Quality Assurance", "Final Intelligence Report",
];

export const STAGE_DETAILS = [
  "Checking configured integrations and available data sources…",
  "Collecting and classifying current trend intelligence…",
  "Analyzing configured competitors and public information…",
  "Scanning recurring questions and audience interests…",
  "Evaluating available account analytics…",
  "Ranking content opportunities against your scoring model…",
  "Selecting content approaches for top opportunities…",
  "Generating original post drafts…",
  "Checking originality, readability, limits, and policy compliance…",
  "Compiling strongest recommendations for your approval…",
];
