//! Phase 4: official X API v2 adapter (pay-per-use).
//!
//! Rules enforced here:
//! * **Official endpoints only** (`api.x.com/2/...`), bearer token read from
//!   the `X_BEARER_TOKEN` environment variable at call time. The token is
//!   never logged, never returned to clients, and never embedded in builds.
//! * **Spend caps first**: every paid call checks the usage ledger
//!   (`would_exceed`) before any network traffic; at the cap the call is
//!   skipped and callers fall back to labeled demo data.
//! * **Caching**: identical requests are served from a short-TTL in-memory
//!   cache (X bills per resource with per-day dedup; caching also protects
//!   the operator from accidental repeated spend).
//! * **Honest provenance**: mapped trends are `ESTIMATED ANALYSIS` (counts
//!   come from the API; velocity/category are derived estimates).
//!
//! List rates (2026 pay-per-use): post reads $0.005, user reads $0.010.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::Value;

use crate::types::{DataProvenance, Trend, TrendCategory};
use crate::usage::UsageLedger;
use crate::util::{clamp100, lock_recover, now_iso, uid};

pub const POST_READ_USD: f64 = 0.005;
pub const USER_READ_USD: f64 = 0.010;
const API_BASE: &str = "https://api.x.com";

pub fn token_configured(token: Option<&str>) -> bool {
    matches!(token, Some(t) if !t.trim().is_empty())
}

/// The bearer token, when configured. Read per-call so tests/CI can rotate
/// via environment without recompiling. Never logged.
pub fn bearer_token() -> Option<String> {
    let t = std::env::var("X_BEARER_TOKEN").ok()?;
    if token_configured(Some(&t)) { Some(t.trim().to_string()) } else { None }
}

pub fn is_configured() -> bool {
    bearer_token().is_some()
}

pub fn trends_woeid() -> String {
    std::env::var("XGROWTH_TREND_WOEID").ok().filter(|v| !v.trim().is_empty()).unwrap_or_else(|| "1".into())
}

// --------------------------------------------------------------------- cache

fn cache() -> &'static Mutex<HashMap<String, (Instant, String)>> {
    static CACHE: OnceLock<Mutex<HashMap<String, (Instant, String)>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn cache_get(key: &str, ttl: Duration) -> Option<String> {
    let map = lock_recover(cache());
    match map.get(key) {
        Some((at, body)) if at.elapsed() < ttl => Some(body.clone()),
        _ => None,
    }
}

fn cache_put(key: &str, body: &str) {
    lock_recover(cache()).insert(key.to_string(), (Instant::now(), body.to_string()));
}

// --------------------------------------------------------------------- http

fn http_get_json(url: &str, token: &str) -> Result<Value, String> {
    let resp = minreq::get(url)
        .with_header("Authorization", format!("Bearer {token}"))
        .with_header("Accept", "application/json")
        .with_timeout(15)
        .send()
        .map_err(|e| format!("X API network error: {e} — demo data used."))?;
    if resp.status_code == 429 {
        return Err("X API rate limited (HTTP 429) — retry later; demo data used.".into());
    }
    if !(200..300).contains(&resp.status_code) {
        return Err(format!("X API HTTP {} — demo data used.", resp.status_code));
    }
    let text = resp.as_str().map_err(|e| format!("X API response was not valid UTF-8: {e}"))?;
    serde_json::from_str(text).map_err(|e| format!("X API returned invalid JSON: {e}"))
}

/// Percent-encode a query value (unreserved set kept, everything else %XX).
pub fn urlenc(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

// ------------------------------------------------------------------- trends

fn velocity_from_count(tweet_count: Option<i64>) -> i64 {
    match tweet_count {
        Some(n) if n > 0 => clamp100(((n as f64).ln() / 13.8 * 100.0).round()),
        _ => 40,
    }
}

fn category_from_velocity(v: i64) -> TrendCategory {
    if v >= 80 { TrendCategory::Accelerating }
    else if v >= 60 { TrendCategory::Emerging }
    else if v >= 40 { TrendCategory::Mainstream }
    else { TrendCategory::Evergreen }
}

/// Map an official trends response to app Trend records.
/// Pure function (unit-tested against sample payloads).
pub fn map_trends_json(value: &Value) -> Vec<Trend> {
    let list: Vec<Value> = if let Some(arr) = value.as_array() {
        arr.first().and_then(|first| first.get("trends")).and_then(|t| t.as_array()).cloned().unwrap_or_default()
    } else if let Some(arr) = value.get("trends").and_then(|t| t.as_array()) {
        arr.clone()
    } else {
        Vec::new()
    };
    let mut out = Vec::new();
    for item in list {
        let name = match item.get("name").and_then(|v| v.as_str()) {
            Some(n) if !n.trim().is_empty() => n.trim().to_string(),
            _ => continue,
        };
        let tweet_count = item.get("tweet_count").and_then(|v| v.as_i64());
        let url = item.get("url").and_then(|v| v.as_str()).map(|s| s.to_string());
        let velocity = velocity_from_count(tweet_count);
        out.push(Trend {
            id: uid("trend"),
            topic: name.clone(),
            description: "Live from the official X API trends endpoint. Tweet count is from X; velocity/category are derived estimates (ESTIMATED ANALYSIS).".into(),
            category: category_from_velocity(velocity),
            source: "X API · official /2/trends/by/woeid (live)".into(),
            source_url: url.unwrap_or_else(|| format!("https://x.com/search?q={}", urlenc(&name))),
            discovered_at: now_iso(),
            keywords: name.trim_start_matches('#').split_whitespace().take(4).map(|s| s.to_string()).collect(),
            velocity,
            maturity: clamp100(velocity as f64 * 0.7),
            audience_relevance: clamp100(50.0 + velocity as f64 / 2.0),
            competition: clamp100(velocity as f64 * 0.8),
            evidence_quality: if tweet_count.is_some() { 85 } else { 60 },
            provenance: DataProvenance::EstimatedAnalysis,
        });
    }
    out
}

/// Fetch live trends (cached 15 min). Charges the ledger per trend returned.
pub fn fetch_trends(ledger: &UsageLedger, agent_id: Option<u8>) -> Result<Vec<Trend>, String> {
    let token = bearer_token().ok_or_else(|| "X API not configured (set X_BEARER_TOKEN in the engine environment).".to_string())?;
    let woeid = trends_woeid();
    let key = format!("trends:{woeid}");
    if let Some(body) = cache_get(&key, Duration::from_secs(15 * 60)) {
        let v: Value = serde_json::from_str(&body).map_err(|e| format!("cached trends unreadable: {e}"))?;
        return Ok(map_trends_json(&v));
    }
    let estimated = 50.0 * POST_READ_USD;
    if ledger.would_exceed(estimated) {
        return Err(format!("Spend cap reached — live X trends skipped (estimated ${estimated:.2} would exceed your cap). Demo data used."));
    }
    let url = format!("{API_BASE}/2/trends/by/woeid/{woeid}");
    let value = http_get_json(&url, &token)?;
    if let Ok(body) = serde_json::to_string(&value) {
        cache_put(&key, &body);
    }
    let trends = map_trends_json(&value);
    let units = trends.len() as i64;
    ledger.record("x-api", agent_id, &format!("GET /2/trends/by/woeid/{woeid}"), units, units as f64 * POST_READ_USD);
    Ok(trends)
}

// ------------------------------------------------------------------- search

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub id: String,
    pub text: String,
    pub author_id: String,
    pub created_at: String,
}

pub fn map_search_json(value: &Value) -> Vec<SearchHit> {
    let list = value.get("data").and_then(|d| d.as_array()).cloned().unwrap_or_default();
    list.iter().map(|p| SearchHit {
        id: p.get("id").and_then(|v| v.as_str()).unwrap_or_default().to_string(),
        text: p.get("text").and_then(|v| v.as_str()).unwrap_or_default().to_string(),
        author_id: p.get("author_id").and_then(|v| v.as_str()).unwrap_or_default().to_string(),
        created_at: p.get("created_at").and_then(|v| v.as_str()).unwrap_or_default().to_string(),
    }).collect()
}

/// Recent search (app-only bearer). Cached 5 min. Charged per post returned.
pub fn fetch_recent_search(ledger: &UsageLedger, agent_id: Option<u8>, query: &str, max_results: u16) -> Result<Vec<SearchHit>, String> {
    let token = bearer_token().ok_or_else(|| "X API not configured (set X_BEARER_TOKEN in the engine environment).".to_string())?;
    let max_results = max_results.clamp(10, 100);
    let q = query.trim();
    if q.is_empty() { return Err("Empty search query.".into()); }
    let key = format!("search:{q}:{max_results}");
    if let Some(body) = cache_get(&key, Duration::from_secs(5 * 60)) {
        let v: Value = serde_json::from_str(&body).map_err(|e| format!("cached search unreadable: {e}"))?;
        return Ok(map_search_json(&v));
    }
    let estimated = max_results as f64 * POST_READ_USD;
    if ledger.would_exceed(estimated) {
        return Err(format!("Spend cap reached — live X search skipped (estimated ${estimated:.2} would exceed your cap)."));
    }
    let url = format!("{API_BASE}/2/tweets/search/recent?query={}&max_results={max_results}", urlenc(q));
    let value = http_get_json(&url, &token)?;
    if let Ok(body) = serde_json::to_string(&value) {
        cache_put(&key, &body);
    }
    let hits = map_search_json(&value);
    let units = hits.len() as i64;
    ledger.record("x-api", agent_id, "GET /2/tweets/search/recent", units, units as f64 * POST_READ_USD);
    Ok(hits)
}

// -------------------------------------------------------------------- users

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct XUser {
    pub id: String,
    pub username: String,
    pub name: String,
    pub public_metrics: Value,
}

/// Resolve a public username (official user lookup, $0.010/read).
pub fn fetch_user_by_username(ledger: &UsageLedger, agent_id: Option<u8>, username: &str) -> Result<XUser, String> {
    let token = bearer_token().ok_or_else(|| "X API not configured (set X_BEARER_TOKEN in the engine environment).".to_string())?;
    let handle = username.trim().trim_start_matches('@');
    if handle.is_empty() || !handle.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') || handle.len() > 15 {
        return Err(format!("'{username}' is not a valid public X handle — lookup skipped."));
    }
    if ledger.would_exceed(USER_READ_USD) {
        return Err("Spend cap reached — user lookup skipped.".into());
    }
    let url = format!("{API_BASE}/2/users/by/username/{handle}");
    let value = http_get_json(&url, &token)?;
    let data = value.get("data").cloned().unwrap_or(Value::Null);
    let user = XUser {
        id: data.get("id").and_then(|v| v.as_str()).unwrap_or_default().to_string(),
        username: data.get("username").and_then(|v| v.as_str()).unwrap_or_default().to_string(),
        name: data.get("name").and_then(|v| v.as_str()).unwrap_or_default().to_string(),
        public_metrics: data.get("public_metrics").cloned().unwrap_or(Value::Null),
    };
    ledger.record("x-api", agent_id, "GET /2/users/by/username/{username}", 1, USER_READ_USD);
    Ok(user)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn token_configured_requires_nonempty() {
        assert!(!token_configured(None));
        assert!(!token_configured(Some("")));
        assert!(!token_configured(Some("   ")));
        assert!(token_configured(Some("abc123")));
    }

    #[test]
    fn maps_official_trends_shape() {
        let v = json!([{
            "trends": [
                {"name": "#BuildInPublic", "url": "https://x.com/search?q=%23BuildInPublic", "tweet_count": 250000},
                {"name": "AI agents", "url": "https://x.com/search?q=AI+agents", "tweet_count": null},
                {"name": "", "tweet_count": 10}
            ],
            "as_of": "2026-12-30T00:00:00Z",
            "locations": [{"name": "Worldwide", "woeid": 1}]
        }]);
        let trends = map_trends_json(&v);
        assert_eq!(trends.len(), 2, "empty names skipped");
        assert_eq!(trends[0].topic, "#BuildInPublic");
        assert!(trends[0].velocity >= 80);
        assert_eq!(trends[0].provenance, DataProvenance::EstimatedAnalysis);
        assert!(trends[0].source.contains("official"));
        assert_eq!(trends[1].evidence_quality, 60, "missing count → lower evidence");
    }

    #[test]
    fn maps_search_and_encodes_urls() {
        let v = json!({"data": [{"id": "1", "text": "hello", "author_id": "u1", "created_at": "2026-12-30T00:00:00Z"}]});
        let hits = map_search_json(&v);
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].text, "hello");
        assert_eq!(urlenc("AI agents #1"), "AI%20agents%20%231");
        assert_eq!(urlenc("a-b_c.d~e"), "a-b_c.d~e");
    }

    #[test]
    fn cache_roundtrip_and_expiry() {
        cache_put("test:key", "body");
        assert_eq!(cache_get("test:key", Duration::from_secs(60)).as_deref(), Some("body"));
        assert_eq!(cache_get("test:key", Duration::from_secs(0)), None, "zero TTL always misses");
        assert_eq!(cache_get("test:missing", Duration::from_secs(60)), None);
    }
}
