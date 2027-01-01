//! Phase 4: official RSS/Atom news adapter.
//!
//! Fetches permitted public feeds the operator configures via
//! `XGROWTH_RSS_FEEDS` (comma-separated URLs) or falls back to two stable
//! defaults for the `/news` endpoint. Only headlines/links/dates are read —
//! operators follow links for full text (no republishing of feed content).
//! Agent runs fetch news only when `XGROWTH_RSS_FEEDS` is explicitly set,
//! keeping offline/default runs deterministic (demo-labeled).

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::Serialize;

use crate::usage::UsageLedger;
use crate::util::lock_recover;

pub const DEFAULT_FEEDS: &[&str] = &[
    "https://news.ycombinator.com/rss",
    "https://feeds.arstechnica.com/arstechnica/index",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NewsItem {
    pub title: String,
    pub link: String,
    pub published: String,
    pub source: String,
    pub provenance: String,
}

/// Feed URLs from the environment (explicit configuration).
pub fn env_feeds() -> Vec<String> {
    match std::env::var("XGROWTH_RSS_FEEDS") {
        Ok(v) => v.split(',').map(|s| s.trim().to_string()).filter(|s| s.starts_with("http")).collect(),
        Err(_) => Vec::new(),
    }
}

/// True when the operator explicitly configured feeds (agents use this gate;
/// the /news endpoint uses defaults when unset).
pub fn feeds_explicitly_configured() -> bool {
    !env_feeds().is_empty()
}

/// Effective feeds: explicit env list, else the built-in defaults.
pub fn effective_feeds() -> Vec<String> {
    let env = env_feeds();
    if !env.is_empty() { return env; }
    DEFAULT_FEEDS.iter().map(|s| s.to_string()).collect()
}

fn source_from_url(url: &str) -> String {
    let host = url.split("://").nth(1).unwrap_or(url).split('/').next().unwrap_or("feed");
    host.trim_start_matches("www.").to_string()
}

// --------------------------------------------------------------------- parsing

fn decode_entities(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(idx) = rest.find('&') {
        out.push_str(&rest[..idx]);
        let after = &rest[idx + 1..];
        match after.find(';') {
            Some(end) if end <= 10 => {
                let ent = &after[..end];
                let decoded: Option<String> = match ent {
                    "amp" => Some("&".into()),
                    "lt" => Some("<".into()),
                    "gt" => Some(">".into()),
                    "quot" => Some("\"".into()),
                    "apos" => Some("'".into()),
                    _ => {
                        if let Some(num) = ent.strip_prefix("#x").or_else(|| ent.strip_prefix("#X")) {
                            u32::from_str_radix(num, 16).ok().and_then(char::from_u32).map(|c| c.to_string())
                        } else if let Some(num) = ent.strip_prefix('#') {
                            num.parse::<u32>().ok().and_then(char::from_u32).map(|c| c.to_string())
                        } else { None }
                    }
                };
                match decoded {
                    Some(d) => { out.push_str(&d); rest = &after[end + 1..]; }
                    None => { out.push('&'); rest = after; }
                }
            }
            _ => { out.push('&'); rest = after; }
        }
    }
    out.push_str(rest);
    out
}

fn extract_block<'a>(xml: &'a str, tag: &str) -> Option<&'a str> {
    let open = format!("<{tag}>");
    let open_attrs = format!("<{tag} ");
    let start = xml.find(&open).map(|i| i + open.len()).or_else(|| {
        xml.find(&open_attrs).and_then(|i| xml[i..].find('>').map(|j| i + j + 1))
    })?;
    let close = format!("</{tag}>");
    let end = xml[start..].find(&close)? + start;
    Some(&xml[start..end])
}

fn clean_text(raw: &str) -> String {
    // Unwrap CDATA first (its content may contain '<' that is text, not a tag),
    // then strip any real tags, then decode entities.
    let unwrapped = raw.replace("<![CDATA[", "").replace("]]>", "");
    let no_tags = {
        let mut out = String::with_capacity(unwrapped.len());
        let mut in_tag = false;
        for c in unwrapped.chars() {
            match c {
                '<' => in_tag = true,
                '>' => in_tag = false,
                _ => if !in_tag { out.push(c); }
            }
        }
        out
    };
    decode_entities(&no_tags).split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Parse RSS `<item>` / Atom `<entry>` blocks into news items. Pure; tested.
pub fn parse_items(xml: &str, source: &str) -> Vec<NewsItem> {
    let mut items = Vec::new();
    for tag in ["item", "entry"] {
        let mut rest = xml;
        loop {
            let Some(open_idx) = rest.find(&format!("<{tag}>")).or_else(|| rest.find(&format!("<{tag} "))) else { break };
            let Some(close_idx) = rest[open_idx..].find(&format!("</{tag}>")) else { break };
            let block_end = open_idx + close_idx + tag.len() + 4;
            let block = &rest[open_idx..block_end];
            let title = extract_block(block, "title").map(clean_text).unwrap_or_default();
            // RSS <link>url</link> or Atom <link href="..."/>
            let mut link = extract_block(block, "link").map(|s| s.trim().to_string()).unwrap_or_default();
            if link.is_empty() {
                if let Some(li) = block.find("<link") {
                    if let Some(h) = block[li..].find("href=\"") {
                        let href_start = li + h + 6;
                        if let Some(hend) = block[href_start..].find('"') {
                            link = block[href_start..href_start + hend].to_string();
                        }
                    }
                }
            }
            let published = extract_block(block, "pubDate")
                .or_else(|| extract_block(block, "published"))
                .or_else(|| extract_block(block, "updated"))
                .map(|s| s.trim().to_string())
                .unwrap_or_default();
            if !title.is_empty() {
                items.push(NewsItem {
                    title,
                    link: decode_entities(&link),
                    published,
                    source: source.to_string(),
                    provenance: "VERIFIED DATA".into(),
                });
            }
            rest = &rest[block_end..];
        }
        if !items.is_empty() { break; }
    }
    items
}

// --------------------------------------------------------------------- fetch

fn news_cache() -> &'static Mutex<HashMap<String, (Instant, Vec<NewsItem>)>> {
    static CACHE: OnceLock<Mutex<HashMap<String, (Instant, Vec<NewsItem>)>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Fetch and parse all effective feeds (max 5), newest sources first as
/// returned. Cached 30 minutes. RSS reads are free; usage is still recorded
/// (units = items, $0) so the ledger shows news activity transparently.
pub fn fetch_news(ledger: &UsageLedger, agent_id: Option<u8>, limit: usize) -> Result<Vec<NewsItem>, String> {
    let feeds = effective_feeds();
    let key = feeds.join(",");
    {
        let cache = lock_recover(news_cache());
        if let Some((at, items)) = cache.get(&key) {
            if at.elapsed() < Duration::from_secs(30 * 60) {
                return Ok(items.iter().take(limit).cloned().collect());
            }
        }
    }
    let mut all: Vec<NewsItem> = Vec::new();
    let mut errors: Vec<String> = Vec::new();
    for url in feeds.iter().take(5) {
        let source = source_from_url(url);
        match minreq::get(url)
            .with_header("Accept", "application/rss+xml, application/atom+xml, application/xml, text/xml")
            .with_timeout(15)
            .send()
        {
            Ok(resp) if (200..300).contains(&resp.status_code) => match resp.as_str() {
                Ok(xml) => {
                    let parsed = parse_items(xml, &source);
                    if parsed.is_empty() {
                        errors.push(format!("{source}: no items parsed"));
                    }
                    all.extend(parsed);
                }
                Err(e) => errors.push(format!("{source}: unreadable ({e})")),
            },
            Ok(resp) => errors.push(format!("{source}: HTTP {}", resp.status_code)),
            Err(e) => errors.push(format!("{source}: {e}")),
        }
    }
    if all.is_empty() {
        return Err(format!("No RSS items fetched ({})", errors.join("; ")));
    }
    ledger.record("rss", agent_id, "GET feeds", all.len() as i64, 0.0);
    lock_recover(news_cache()).insert(key, (Instant::now(), all.clone()));
    Ok(all.into_iter().take(limit).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_rss_items_with_cdata_and_entities() {
        let xml = r#"<rss version="2.0"><channel><title>Feed</title>
        <item><title><![CDATA[AI agents & tools]]></title><link>https://example.com/a?x=1&amp;y=2</link><pubDate>Mon, 29 Dec 2026 10:00:00 GMT</pubDate></item>
        <item><title>Second &lt;story&gt;</title><link>https://example.com/b</link><pubDate>Tue, 30 Dec 2026 10:00:00 GMT</pubDate></item>
        </channel></rss>"#;
        let items = parse_items(xml, "example.com");
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].title, "AI agents & tools");
        assert_eq!(items[0].link, "https://example.com/a?x=1&y=2");
        assert_eq!(items[1].title, "Second <story>");
        assert_eq!(items[0].provenance, "VERIFIED DATA");
    }

    #[test]
    fn parses_atom_entries() {
        let xml = r#"<feed xmlns="http://www.w3.org/2005/Atom">
        <entry><title>Atom headline</title><link href="https://example.com/post"/><updated>2026-12-30T00:00:00Z</updated></entry>
        </feed>"#;
        let items = parse_items(xml, "example.com");
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].title, "Atom headline");
        assert_eq!(items[0].link, "https://example.com/post");
    }

    #[test]
    fn decode_entities_handles_numeric() {
        assert_eq!(decode_entities("a &#39;b&#x27; &quot;c&quot;"), "a 'b' \"c\"");
        assert_eq!(decode_entities("plain & simple"), "plain & simple");
    }
}
