export type DataProvenance = "VERIFIED DATA" | "ESTIMATED ANALYSIS" | "AI INTERPRETATION" | "DEMO DATA";
export type TrendCategory = "Breaking" | "Emerging" | "Accelerating" | "Mainstream" | "Declining" | "Evergreen";

export interface Trend {
  id: string;
  topic: string;
  description: string;
  category: TrendCategory;
  source: string;
  sourceUrl: string;
  discoveredAt: string;
  keywords: string[];
  velocity: number; // 0-100 conversation velocity (demo)
  maturity: number; // 0-100
  audienceRelevance: number; // 0-100
  competition: number; // 0-100 (higher = more saturated)
  evidenceQuality: number; // 0-100
  provenance: DataProvenance;
}

export interface ScoreBreakdown {
  trendRelevance: number;
  audienceRelevance: number;
  originality: number;
  competitiveSaturation: number; // penalty component display
  timeliness: number;
  discussionPotential: number;
  brandAlignment: number;
  evidenceQuality: number;
  total: number;
}

export interface Weights {
  trendRelevance: number;
  audienceRelevance: number;
  originality: number;
  timeliness: number;
  discussionPotential: number;
  brandAlignment: number;
  evidenceQuality: number;
}

export interface Competitor {
  id: string;
  handle: string;
  name: string;
  url: string;
  niche: string;
  themes: string[];
  postsPerWeek: number;
  dominantFormats: string[];
  style: string;
  engagementSignal: number; // 0-100 demo estimate
  consistency: number; // 0-100
  gaps: string[];
  differentiation: string[];
  provenance: DataProvenance;
  addedAt: string;
}

export type DraftStatus = "draft" | "approved" | "archived" | "saved";
export type ContentFormat =
  | "Short Post" | "Educational" | "Opinion" | "Contrarian" | "Storytelling"
  | "Industry Analysis" | "Thread" | "Question" | "Personal Brand" | "Timely Commentary";

export interface Draft {
  id: string;
  text: string;
  hook: string;
  format: ContentFormat;
  category: string;
  audience: string;
  trendId?: string;
  trendTopic?: string;
  sourceUrl?: string;
  score: ScoreBreakdown;
  recommendationReason: string;
  postingWindow: string;
  status: DraftStatus;
  createdAt: string;
  runId?: string;
  provenance: DataProvenance;
}

export type StageStatus = "PENDING" | "RUNNING" | "COMPLETED" | "PARTIALLY COMPLETED" | "FAILED" | "SKIPPED";

export interface StageRecord {
  id: number;
  name: string;
  status: StageStatus;
  startedAt?: string;
  completedAt?: string;
  detail: string;
  error?: string;
}

export interface ResearchRun {
  id: string;
  startedAt: string;
  completedAt?: string;
  status: "RUNNING" | "COMPLETED" | "PARTIALLY COMPLETED" | "FAILED" | "CANCELLED";
  stages: StageRecord[];
  trendsFound: number;
  opportunities: number;
  draftsGenerated: number;
  summary: string;
  provenance: DataProvenance;
}

export interface VoiceConfig {
  tone: string;
  formality: string;
  personality: string;
  length: "Concise" | "Standard" | "Detailed";
  audience: string;
  industry: string;
  pillars: string[];
  style: string;
}

export interface ActivityItem {
  id: string;
  time: string;
  message: string;
  kind: "info" | "success" | "alert" | "system";
}

export interface AppSettings {
  weights: Weights;
  voice: VoiceConfig;
  backendUrl: string;
  reduceMotion: boolean;
  accent: string;
  /** Run the Overview automation workflow in the Rust engine when it is
   *  reachable at `backendUrl`. Default true (undefined = true, for
   *  settings persisted before this field existed). */
  useRustEngine?: boolean;
}
