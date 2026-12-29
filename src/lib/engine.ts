import type { Draft, ScoreBreakdown, Trend, VoiceConfig, Weights, ContentFormat } from "../types";

let counter = 0;
export const uid = (p = "id") => `${p}-${Date.now().toString(36)}-${(++counter).toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/** Transparent opportunity scoring. Weights are percentages; normalized internally. */
export function scoreTrend(trend: Trend, weights: Weights, brandKeywords: string[] = []): ScoreBreakdown {
  const timeliness = trend.category === "Breaking" ? 95 : trend.category === "Accelerating" ? 88 : trend.category === "Emerging" ? 80 : trend.category === "Mainstream" ? 62 : trend.category === "Evergreen" ? 55 : 30;
  const brand = brandKeywords.length
    ? clamp(50 + trend.keywords.filter((k) => brandKeywords.some((b) => k.toLowerCase().includes(b.toLowerCase()))).length * 14 + trend.audienceRelevance * 0.3)
    : clamp(45 + trend.audienceRelevance * 0.45);
  const originality = clamp(105 - trend.competition * 0.9);
  const discussion = clamp(trend.velocity * 0.55 + trend.audienceRelevance * 0.45);
  const parts: Record<string, number> = {
    trendRelevance: clamp(trend.velocity * 0.7 + (100 - trend.maturity) * 0.3),
    audienceRelevance: trend.audienceRelevance,
    originality,
    timeliness,
    discussionPotential: discussion,
    brandAlignment: brand,
    evidenceQuality: trend.evidenceQuality,
  };
  const w: Record<string, number> = {
    trendRelevance: weights.trendRelevance, audienceRelevance: weights.audienceRelevance, originality: weights.originality,
    timeliness: weights.timeliness, discussionPotential: weights.discussionPotential, brandAlignment: weights.brandAlignment, evidenceQuality: weights.evidenceQuality,
  };
  const sumW = Object.values(w).reduce((a, b) => a + b, 0) || 1;
  const total = clamp(Object.keys(parts).reduce((acc, k) => acc + (parts[k] * w[k]) / sumW, 0) - Math.max(0, trend.competition - 60) * 0.12);
  return {
    trendRelevance: parts.trendRelevance, audienceRelevance: parts.audienceRelevance, originality: parts.originality,
    timeliness: parts.timeliness, discussionPotential: parts.discussionPotential, brandAlignment: parts.brandAlignment,
    evidenceQuality: parts.evidenceQuality, competitiveSaturation: clamp(100 - originality), total,
  };
}

/* ---------------- Content generation (deterministic template engine) ---------------- */

const hooks = [
  (t: string) => `Most people are looking at ${t} the wrong way.`,
  (t: string) => `I've been tracking ${t} closely. Here's what actually matters:`,
  (t: string) => `Unpopular opinion on ${t}:`,
  (t: string) => `Nobody is talking about this shift in ${t} — yet.`,
  (t: string) => `Stop scrolling. ${capitalize(t)} is changing faster than you think.`,
  (t: string) => `The conversation around ${t} just changed.`,
];
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function toneLine(tone: string): string {
  switch (tone.toLowerCase()) {
    case "contrarian": return "The consensus take is comfortable. Comfortable rarely compounds.";
    case "educational": return "Here's the mental model that makes it click:";
    case "storytelling": return "A few weeks ago I dismissed this entirely. I was wrong.";
    case "analytical": return "Let's separate signal from noise:";
    default: return "Here's what stands out:";
  }
}

function craftBody(trend: Trend, format: ContentFormat, voice: VoiceConfig, seed: number): string {
  const topic = trend.topic;
  const kw = trend.keywords[0] || "this space";
  const pillar = voice.pillars[seed % Math.max(1, voice.pillars.length)] || voice.industry;
  const angles: Record<string, string[]> = {
    "Short Post": [
      `${hooks[seed % hooks.length](capitalize(topic.split(" moving")[0].split(" becoming")[0]))}\n\n${toneLine(voice.tone)} The winners won't be the loudest — they'll be the most reliable.\n\nWatch ${kw}, not the hype cycle.`,
      `${hooks[(seed + 2) % hooks.length](capitalize(topic.split(" moving")[0].split(" becoming")[0]))}\n\nMy framework: (1) evidence over claims, (2) cost over novelty, (3) systems over tools.\n\nWhere do you land?`,
    ],
    Educational: [
      `${capitalize(topic)} — explained simply:\n\n1. What changed\n2. Why it changed now\n3. What it means for ${voice.audience}\n\nThe key shift: from demos to disciplined execution. Evidence quality is separating serious operators from commentators.`,
    ],
    Opinion: [
      `My honest take on ${topic.split(" moving")[0]}:\n\nThe technology is ahead of the operating discipline. Teams that build review loops, cost controls, and clear ownership will win — regardless of which model they pick today.`,
    ],
    Contrarian: [
      `Contrarian view: ${topic.split(" moving")[0]} is being oversold.\n\nThe real bottleneck isn't capability. It's reliability under real-world conditions — boring, measurable, and where the actual advantage will be built.`,
    ],
    Storytelling: [
      `Six months ago, ${kw} sounded like a gimmick to me.\n\nThen I watched practitioners quietly rebuild their workflows around it — measuring outcomes weekly instead of chasing releases.\n\nThat discipline gap is the story nobody headlines.`,
    ],
    "Industry Analysis": [
      `${capitalize(topic)} — market read:\n\nDemand is real, but value is concentrating where evidence and distribution meet claims. Incumbents with trusted benchmarks hold an edge; new entrants win by owning a narrow, measurable niche.`,
    ],
    Question: [
      `Quick question for builders in ${voice.industry}:\n\n${capitalize(topic)} — are you seeing real-world results yet, or is it still demo-grade?\n\nSpecifics beat opinions here. What are your numbers?`,
    ],
    "Personal Brand": [
      `What I'm focusing on in ${pillar} right now:\n\nBuilding in public with evidence — publishing what works, what fails, and the systems behind both. ${capitalize(topic)} is a case study in why that matters.`,
    ],
    "Timely Commentary": [
      `Breaking down today's shift: ${topic}.\n\nThe signal isn't the announcement — it's how quickly practitioners are validating it in production. Expect measured takes to outlast hot takes here.`,
    ],
    Thread: [
      `${capitalize(topic)} — a thread on what actually matters.\n\n1/ Most coverage focuses on capability. Operators focus on reliability.\n2/ Cost per successful outcome beats cost per token.\n3/ Human oversight isn't a brake — it's the product.\n4/ Evidence compounds: publish results, iterate publicly.\n\nThe teams that internalize this will define the next phase.`,
    ],
  };
  const arr = angles[format] || angles["Short Post"];
  return arr[seed % arr.length];
}

export function charCount(text: string): number {
  // Approximation of X counting: URLs count as 23, others per character.
  const urls = text.match(/https?:\/\/\S+/g) || [];
  const urlLen = urls.reduce((a, u) => a + u.length, 0);
  return text.length - urlLen + urls.length * 23;
}

export function enforceLength(text: string, length: VoiceConfig["length"]): string {
  const limit = length === "Detailed" ? 280 : 280;
  if (charCount(text) <= limit) return text;
  // Trim at sentence boundary before limit.
  const sentences = text.split(/(?<=[.!?])\s+/);
  let out = "";
  for (const s of sentences) {
    if (charCount(out + (out ? " " : "") + s) > limit - 1) break;
    out += (out ? " " : "") + s;
  }
  if (!out) out = text.slice(0, limit - 1).trim();
  return out.endsWith(".") || out.endsWith("!") || out.endsWith("?") ? out : out.trim();
}

export function generateDrafts(trends: Trend[], voice: VoiceConfig, weights: Weights, count = 8, runId?: string): Draft[] {
  const formats: ContentFormat[] = ["Short Post", "Educational", "Contrarian", "Industry Analysis", "Question", "Storytelling", "Personal Brand", "Timely Commentary"];
  const ranked = [...trends].sort((a, b) => scoreTrend(b, weights).total - scoreTrend(a, weights).total);
  const drafts: Draft[] = [];
  for (let i = 0; i < count; i++) {
    const trend = ranked[i % ranked.length];
    const format = formats[i % formats.length];
    const text = enforceLength(craftBody(trend, format, voice, i), voice.length);
    const score = scoreTrend(trend, weights);
    const hook = text.split("\n")[0];
    drafts.push({
      id: uid("draft"), text, hook, format, category: trend.category,
      audience: voice.audience, trendId: trend.id, trendTopic: trend.topic, sourceUrl: trend.sourceUrl,
      score,
      recommendationReason: `Opportunity score ${score.total}/100 — velocity ${trend.velocity} and audience relevance ${trend.audienceRelevance} with ${trend.competition} competition saturation. Format "${format}" matches ${voice.tone} voice.`,
      postingWindow: "Weekdays 8–10 AM (demo heuristic — confirm with your analytics)",
      status: "draft", createdAt: new Date().toISOString(), runId, provenance: "AI INTERPRETATION",
    });
  }
  return drafts.sort((a, b) => b.score.total - a.score.total);
}

/* ---------------- Draft transforms (real working edits) ---------------- */

export function shortenDraft(text: string): string {
  const sentences = text.replace(/\n+/g, " ").split(/(?<=[.!?])\s+/).filter(Boolean);
  let out = "";
  for (const s of sentences) {
    if (charCount(out + (out ? " " : "") + s) > 240) break;
    out += (out ? " " : "") + s;
  }
  return out || text.slice(0, 240).trim();
}

export function expandDraft(text: string, topic?: string): string {
  const additions = [
    "The practical lens: measure outcomes weekly, not activity.",
    "Evidence compounds — publish results and iterate in public.",
    "Reliability under real conditions beats headline capability.",
    "Ownership and review loops are where the durable edge forms.",
  ];
  let out = text;
  let i = 0;
  while (charCount(out) < 250 && i < additions.length) {
    const next = out + "\n\n" + additions[i++];
    if (charCount(next) > 280) break;
    out = next;
  }
  return out;
}

export function improveHook(text: string): string {
  const lines = text.split("\n");
  const rest = lines.slice(1).join("\n").trim();
  const body = lines[0].replace(/^[A-Z][^:]{0,80}:\s*/, "").trim();
  const topicGuess = body.replace(/[.!?]+$/, "");
  const options = [
    `Most people are getting this wrong: ${topicGuess.charAt(0).toLowerCase() + topicGuess.slice(1)}`,
    `Stop. Read this before you react to ${topicGuess.split(" ").slice(0, 6).join(" ").toLowerCase()}…`,
    `Here's the part nobody's saying clearly:`,
    `I changed my mind on this — and the data convinced me:`,
  ];
  const pick = options[Math.abs(hashCode(text)) % options.length];
  return pick + (rest ? "\n" + rest : "");
}

export function changeTone(text: string, tone: string): string {
  const t = tone.toLowerCase();
  if (t === "contrarian") return improveHook(text).replace(/\n$/, "\n\n(The comfortable take is probably wrong here.)");
  if (t === "educational") return text + "\n\nKey takeaway: separate evidence from enthusiasm, then measure.";
  if (t === "analytical") return "Signal vs. noise:\n" + text;
  if (t === "storytelling") return "I didn't expect this conclusion either:\n" + text;
  return text;
}

export function toThread(text: string): string {
  const clean = text.replace(/\n+/g, " ").trim();
  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  const chunks: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if (charCount(cur + " " + s) > 240 && cur) { chunks.push(cur); cur = s; }
    else cur = cur ? cur + " " + s : s;
  }
  if (cur) chunks.push(cur);
  if (chunks.length === 1) return `1/ ${chunks[0]}\n\n2/ The implication: build systems you can measure, then publish the evidence.\n\n3/ Follow the results, not the rollout announcements.`;
  return chunks.map((c, i) => `${i + 1}/${chunks.length} ${c}`).join("\n\n");
}

function hashCode(s: string): number { let h = 0; for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0; return h; }

export function downloadFile(filename: string, content: string, mime = "application/json") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 800);
}

export function draftsToCsv(drafts: Draft[]): string {
  const esc = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [["id", "createdAt", "format", "status", "score", "hook", "text", "trendTopic", "sourceUrl"].join(",")];
  drafts.forEach((d) => rows.push([d.id, d.createdAt, d.format, d.status, String(d.score.total), esc(d.hook), esc(d.text), esc(d.trendTopic || ""), esc(d.sourceUrl || "")].join(",")));
  return rows.join("\n");
}
