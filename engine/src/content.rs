//! Content generation + draft transforms — Rust port of the generation half
//! of `src/lib/engine.ts` (same templates, same hook rotation, same ≤280
//! enforcement, same transform algorithms).

use crate::scoring::score_trend;
use crate::types::{
    ContentFormat, DataProvenance, Draft, DraftStatus, Trend, VoiceConfig, Weights,
};
use crate::util::{capitalize, now_iso, uid};

const MAX_CHARS: i64 = 280;
const URL_WEIGHT: i64 = 23;

/// X-style character counting: each URL counts as 23, everything else
/// counts per character (mirrors TS `charCount`).
pub fn char_count(text: &str) -> i64 {
    let mut count: i64 = 0;
    let mut rest = text;
    loop {
        match find_url(rest) {
            Some((start, len)) => {
                count += rest[..start].chars().count() as i64 + URL_WEIGHT;
                rest = &rest[start + len..];
            }
            None => {
                count += rest.chars().count() as i64;
                break;
            }
        }
    }
    count
}

/// Returns (byte_start, byte_len) of the first URL token in `text`.
/// Iterates char boundaries only (never slices inside a UTF-8 scalar).
fn find_url(text: &str) -> Option<(usize, usize)> {
    for (i, _) in text.char_indices() {
        if text[i..].starts_with("https://") || text[i..].starts_with("http://") {
            let mut end = text.len();
            for (j, c) in text[i..].char_indices() {
                if c.is_whitespace() {
                    end = i + j;
                    break;
                }
            }
            return Some((i, end - i));
        }
    }
    None
}

/// Split into sentences on `.`/`!`/`?` followed by whitespace (mirrors the
/// TS regex `split(/(?<=[.!?])\s+/)`).
pub fn split_sentences(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        cur.push(c);
        if matches!(c, '.' | '!' | '?') {
            // consume following whitespace as the delimiter
            let mut saw_ws = false;
            while matches!(chars.peek(), Some(w) if w.is_whitespace()) {
                saw_ws = true;
                chars.next();
            }
            if saw_ws && chars.peek().is_some() {
                let done = std::mem::take(&mut cur);
                let done = done.trim().to_string();
                if !done.is_empty() {
                    out.push(done);
                }
            } else if saw_ws {
                // trailing whitespace at end of string: keep cur as-is
                cur.push(' ');
            }
        }
    }
    let tail = cur.trim().to_string();
    if !tail.is_empty() {
        out.push(tail);
    }
    out
}

pub fn enforce_length(text: &str, _length: &str) -> String {
    if char_count(text) <= MAX_CHARS {
        return text.to_string();
    }
    let mut out = String::new();
    for s in split_sentences(text) {
        let candidate = if out.is_empty() {
            s.clone()
        } else {
            format!("{out} {s}")
        };
        if char_count(&candidate) > MAX_CHARS - 1 {
            break;
        }
        out = candidate;
    }
    if out.is_empty() {
        out = text.chars().take((MAX_CHARS - 1) as usize).collect();
        out = out.trim().to_string();
    }
    if out.ends_with('.') || out.ends_with('!') || out.ends_with('?') {
        out
    } else {
        out.trim().to_string()
    }
}

fn topic_head(topic: &str) -> String {
    // TS: topic.split(" moving")[0].split(" becoming")[0], then capitalize.
    let a = topic.split(" moving").next().unwrap_or(topic);
    let b = a.split(" becoming").next().unwrap_or(a);
    capitalize(b)
}

fn hook_for(seed: usize, topic_head: &str) -> String {
    match seed % 6 {
        0 => format!("Most people are looking at {topic_head} the wrong way."),
        1 => format!("I've been tracking {topic_head} closely. Here's what actually matters:"),
        2 => format!("Unpopular opinion on {}:", topic_head.to_lowercase()),
        3 => format!("Nobody is talking about this shift in {} — yet.", topic_head.to_lowercase()),
        4 => format!("Stop scrolling. {topic_head} is changing faster than you think."),
        _ => format!("The conversation around {} just changed.", topic_head.to_lowercase()),
    }
}

fn tone_line(tone: &str) -> &'static str {
    match tone.to_lowercase().as_str() {
        "contrarian" => "The consensus take is comfortable. Comfortable rarely compounds.",
        "educational" => "Here's the mental model that makes it click:",
        "storytelling" => "A few weeks ago I dismissed this entirely. I was wrong.",
        "analytical" => "Let's separate signal from noise:",
        _ => "Here's what stands out:",
    }
}

fn craft_body(trend: &Trend, format: ContentFormat, voice: &VoiceConfig, seed: usize) -> String {
    let topic = &trend.topic;
    let kw = trend.keywords.first().map(|s| s.as_str()).unwrap_or("this space");
    let pillar = if voice.pillars.is_empty() {
        voice.industry.clone()
    } else {
        voice.pillars[seed % voice.pillars.len()].clone()
    };
    let head = topic_head(topic);
    match format {
        ContentFormat::ShortPost => {
            if seed % 2 == 0 {
                format!(
                    "{}\n\n{} The winners won't be the loudest — they'll be the most reliable.\n\nWatch {}, not the hype cycle.",
                    hook_for(seed, &head),
                    tone_line(&voice.tone),
                    kw
                )
            } else {
                format!(
                    "{}\n\nMy framework: (1) evidence over claims, (2) cost over novelty, (3) systems over tools.\n\nWhere do you land?",
                    hook_for(seed + 2, &head)
                )
            }
        }
        ContentFormat::Educational => format!(
            "{} — explained simply:\n\n1. What changed\n2. Why it changed now\n3. What it means for {}\n\nThe key shift: from demos to disciplined execution. Evidence quality is separating serious operators from commentators.",
            capitalize(topic),
            voice.audience
        ),
        ContentFormat::Opinion => format!(
            "My honest take on {}:\n\nThe technology is ahead of the operating discipline. Teams that build review loops, cost controls, and clear ownership will win — regardless of which model they pick today.",
            topic.split(" moving").next().unwrap_or(topic)
        ),
        ContentFormat::Contrarian => format!(
            "Contrarian view: {} is being oversold.\n\nThe real bottleneck isn't capability. It's reliability under real-world conditions — boring, measurable, and where the actual advantage will be built.",
            topic.split(" moving").next().unwrap_or(topic)
        ),
        ContentFormat::Storytelling => format!(
            "Six months ago, {} sounded like a gimmick to me.\n\nThen I watched practitioners quietly rebuild their workflows around it — measuring outcomes weekly instead of chasing releases.\n\nThat discipline gap is the story nobody headlines.",
            kw
        ),
        ContentFormat::IndustryAnalysis => format!(
            "{} — market read:\n\nDemand is real, but value is concentrating where evidence and distribution meet claims. Incumbents with trusted benchmarks hold an edge; new entrants win by owning a narrow, measurable niche.",
            capitalize(topic)
        ),
        ContentFormat::Question => format!(
            "Quick question for builders in {}:\n\n{} — are you seeing real-world results yet, or is it still demo-grade?\n\nSpecifics beat opinions here. What are your numbers?",
            voice.industry,
            capitalize(topic)
        ),
        ContentFormat::PersonalBrand => format!(
            "What I'm focusing on in {} right now:\n\nBuilding in public with evidence — publishing what works, what fails, and the systems behind both. {} is a case study in why that matters.",
            pillar,
            capitalize(topic)
        ),
        ContentFormat::TimelyCommentary => format!(
            "Breaking down today's shift: {}.\n\nThe signal isn't the announcement — it's how quickly practitioners are validating it in production. Expect measured takes to outlast hot takes here.",
            topic
        ),
        ContentFormat::Thread => format!(
            "{} — a thread on what actually matters.\n\n1/ Most coverage focuses on capability. Operators focus on reliability.\n2/ Cost per successful outcome beats cost per token.\n3/ Human oversight isn't a brake — it's the product.\n4/ Evidence compounds: publish results, iterate publicly.\n\nThe teams that internalize this will define the next phase.",
            capitalize(topic)
        ),
    }
}

/// Generate `count` ranked drafts. Mirrors TS `generateDrafts`: trends are
/// ranked by score descending (stable), formats rotate, texts are enforced
/// to ≤280 chars, results re-sorted by score descending.
pub fn generate_drafts(
    trends: &[Trend],
    voice: &VoiceConfig,
    weights: &Weights,
    count: usize,
    run_id: Option<&str>,
) -> Vec<Draft> {
    if trends.is_empty() || count == 0 {
        return Vec::new();
    }
    let formats = ContentFormat::all();
    let mut ranked: Vec<&Trend> = trends.iter().collect();
    ranked.sort_by(|a, b| {
        score_trend(b, weights, &[])
            .total
            .cmp(&score_trend(a, weights, &[]).total)
    });

    let mut drafts = Vec::with_capacity(count);
    for i in 0..count {
        let trend = ranked[i % ranked.len()];
        let format = formats[i % formats.len()];
        let text = enforce_length(&craft_body(trend, format, voice, i), &voice.length);
        let score = score_trend(trend, weights, &[]);
        let hook = text.lines().next().unwrap_or("").to_string();
        let format_name = serde_json::to_value(format)
            .ok()
            .and_then(|v| v.as_str().map(|s| s.to_string()))
            .unwrap_or_default();
        drafts.push(Draft {
            id: uid("draft"),
            text,
            hook,
            format,
            category: serde_json::to_value(trend.category)
                .ok()
                .and_then(|v| v.as_str().map(|s| s.to_string()))
                .unwrap_or_default(),
            audience: voice.audience.clone(),
            trend_id: Some(trend.id.clone()),
            trend_topic: Some(trend.topic.clone()),
            source_url: Some(trend.source_url.clone()),
            score,
            recommendation_reason: format!(
                "Opportunity score {}/100 — velocity {} and audience relevance {} with {} competition saturation. Format \"{}\" matches {} voice.",
                score.total,
                trend.velocity,
                trend.audience_relevance,
                trend.competition,
                format_name,
                voice.tone
            ),
            posting_window: "Weekdays 8–10 AM (demo heuristic — confirm with your analytics)".into(),
            status: DraftStatus::Draft,
            created_at: now_iso(),
            run_id: run_id.map(|s| s.to_string()),
            provenance: DataProvenance::AiInterpretation,
        });
    }
    drafts.sort_by(|a, b| b.score.total.cmp(&a.score.total));
    drafts
}

/* ---------------- Draft transforms (parity with TS) ---------------- */

pub fn shorten_draft(text: &str) -> String {
    let flat = text.split('\n').collect::<Vec<_>>().join(" ");
    let sentences = split_sentences(&flat);
    let mut out = String::new();
    for s in &sentences {
        let candidate = if out.is_empty() {
            s.clone()
        } else {
            format!("{out} {s}")
        };
        if char_count(&candidate) > 240 {
            break;
        }
        out = candidate;
    }
    if out.is_empty() {
        text.chars().take(240).collect::<String>().trim().to_string()
    } else {
        out
    }
}

pub fn expand_draft(text: &str) -> String {
    let additions = [
        "The practical lens: measure outcomes weekly, not activity.",
        "Evidence compounds — publish results and iterate in public.",
        "Reliability under real conditions beats headline capability.",
        "Ownership and review loops are where the durable edge forms.",
    ];
    let mut out = text.to_string();
    let mut i = 0;
    while char_count(&out) < 250 && i < additions.len() {
        let next = format!("{out}\n\n{}", additions[i]);
        i += 1;
        if char_count(&next) > MAX_CHARS {
            break;
        }
        out = next;
    }
    out
}

fn hash_code(s: &str) -> i32 {
    let mut h: i32 = 0;
    for u in s.encode_utf16() {
        h = h.wrapping_mul(31).wrapping_add(u as i32);
    }
    h
}

pub fn improve_hook(text: &str) -> String {
    let mut lines = text.lines();
    let first = lines.next().unwrap_or("");
    let rest = lines.collect::<Vec<_>>().join("\n").trim().to_string();
    // TS: body = first.replace(/^[A-Z][^:]{0,80}:\s*/, "")
    let body = strip_hook_prefix(first);
    let topic_guess = body.trim_end_matches(['.', '!', '?']);
    let lower_first = {
        let mut cs = topic_guess.chars();
        match cs.next() {
            Some(f) => f.to_lowercase().collect::<String>() + cs.as_str(),
            None => String::new(),
        }
    };
    let first6 = lower_first.split_whitespace().take(6).collect::<Vec<_>>().join(" ");
    let options = [
        format!("Most people are getting this wrong: {lower_first}"),
        format!("Stop. Read this before you react to {first6}…"),
        "Here's the part nobody's saying clearly:".to_string(),
        "I changed my mind on this — and the data convinced me:".to_string(),
    ];
    let pick = &options[(hash_code(text).unsigned_abs() as usize) % options.len()];
    if rest.is_empty() {
        pick.clone()
    } else {
        format!("{pick}\n{rest}")
    }
}

fn strip_hook_prefix(line: &str) -> String {
    let bytes: Vec<char> = line.chars().collect();
    if bytes.len() >= 2 && bytes[0].is_ascii_uppercase() {
        // find ':' within the first 81 chars such that prefix has no ':'
        for i in 1..bytes.len().min(82) {
            if bytes[i] == ':' {
                let rest: String = bytes[i + 1..].iter().collect();
                return rest.trim_start().to_string();
            }
        }
    }
    line.to_string()
}

pub fn change_tone(text: &str, tone: &str) -> String {
    match tone.to_lowercase().as_str() {
        "contrarian" => {
            let h = improve_hook(text);
            let h = h.trim_end_matches('\n').to_string();
            format!("{h}\n\n(The comfortable take is probably wrong here.)")
        }
        "educational" => {
            format!("{text}\n\nKey takeaway: separate evidence from enthusiasm, then measure.")
        }
        "analytical" => format!("Signal vs. noise:\n{text}"),
        "storytelling" => format!("I didn't expect this conclusion either:\n{text}"),
        _ => text.to_string(),
    }
}

pub fn to_thread(text: &str) -> String {
    let clean = text.split('\n').collect::<Vec<_>>().join(" ");
    let clean = clean.trim().to_string();
    let sentences = split_sentences(&clean);
    let mut chunks: Vec<String> = Vec::new();
    let mut cur = String::new();
    for s in &sentences {
        let candidate = if cur.is_empty() {
            s.clone()
        } else {
            format!("{cur} {s}")
        };
        if char_count(&candidate) > 240 && !cur.is_empty() {
            chunks.push(cur);
            cur = s.clone();
        } else {
            cur = candidate;
        }
    }
    if !cur.is_empty() {
        chunks.push(cur);
    }
    if chunks.len() <= 1 {
        let only = chunks.into_iter().next().unwrap_or_default();
        return format!(
            "1/ {only}\n\n2/ The implication: build systems you can measure, then publish the evidence.\n\n3/ Follow the results, not the rollout announcements."
        );
    }
    let n = chunks.len();
    chunks
        .iter()
        .enumerate()
        .map(|(i, c)| format!("{}/{} {}", i + 1, n, c))
        .collect::<Vec<_>>()
        .join("\n\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::demo::demo_trends;
    use crate::types::Weights;

    #[test]
    fn char_count_urls_as_23() {
        assert_eq!(
            char_count("see https://example.com/a/very/long/path/here now"),
            4 + 23 + 4
        );
        assert_eq!(char_count("plain text"), 10);
    }

    #[test]
    fn generate_drafts_contract() {
        let drafts = generate_drafts(
            &demo_trends(),
            &VoiceConfig::default(),
            &Weights::default(),
            8,
            Some("run-test"),
        );
        assert_eq!(drafts.len(), 8);
        for d in &drafts {
            assert!(char_count(&d.text) <= 280, "over limit: {}", char_count(&d.text));
            assert!((0..=100).contains(&d.score.total));
            assert!(d.text.chars().count() > 40);
            assert!(!d.recommendation_reason.is_empty());
            assert_eq!(d.run_id.as_deref(), Some("run-test"));
        }
        // sorted desc by score
        for w in drafts.windows(2) {
            assert!(w[0].score.total >= w[1].score.total);
        }
    }

    #[test]
    fn generate_empty_input_is_empty() {
        assert!(generate_drafts(&[], &VoiceConfig::default(), &Weights::default(), 8, None).is_empty());
    }

    #[test]
    fn transforms_work() {
        let long = "First sentence that matters. Second supporting sentence with detail. Third sentence adds nuance and evidence. Fourth sentence wraps up the point for readers today.";
        assert!(char_count(&shorten_draft(long)) <= char_count(long));
        assert!(expand_draft("Short hook here.").len() > "Short hook here.".len());
        assert_ne!(improve_hook(long), long);
        assert!(change_tone(long, "educational").contains("Key takeaway"));
        assert!(to_thread(long).contains("1/"));
    }

    #[test]
    fn enforce_length_huge_input() {
        let huge = "word ".repeat(200);
        assert!(char_count(&enforce_length(&huge, "Standard")) <= 280);
    }

    #[test]
    fn sentence_split() {
        let s = split_sentences("One here. Two there! Three? Four");
        assert_eq!(s.len(), 4);
    }
}
