//! Phase 4: provider-independent AI interface (OpenAI-compatible).
//!
//! The engine works fully without any AI provider (deterministic template
//! generation is the default). When the operator sets `AI_API_KEY`
//! (+ optional `AI_BASE_URL`, `AI_MODEL`), selected agents may ask the
//! provider for a completion; every call is ledger-recorded and
//! spend-cap-checked first. Provider failures always fall back to the
//! deterministic output — the app never hard-depends on a paid service.
//!
//! Cost recording: if `XGROWTH_AI_COST_PER_1K` (USD per 1k tokens) is set,
//! estimated token usage (chars/4) is charged at that rate; otherwise cost
//! is recorded as $0 with units shown (the provider bills the operator's
//! account directly — the ledger still tracks volume).

use crate::usage::UsageLedger;

#[derive(Debug, Clone)]
pub struct AiConfig {
    pub api_key: String,
    pub base_url: String,
    pub model: String,
}

pub fn config_from_env() -> Option<AiConfig> {
    let key = std::env::var("AI_API_KEY").ok()?;
    if key.trim().is_empty() { return None; }
    Some(AiConfig {
        api_key: key.trim().to_string(),
        base_url: std::env::var("AI_BASE_URL").ok().filter(|v| !v.trim().is_empty()).unwrap_or_else(|| "https://api.openai.com/v1".into()),
        model: std::env::var("AI_MODEL").ok().filter(|v| !v.trim().is_empty()).unwrap_or_else(|| "gpt-4o-mini".into()),
    })
}

pub fn is_configured() -> bool {
    config_from_env().is_some()
}

pub fn cost_per_1k() -> f64 {
    std::env::var("XGROWTH_AI_COST_PER_1K").ok().and_then(|v| v.trim().parse::<f64>().ok()).filter(|v| v.is_finite() && *v > 0.0).unwrap_or(0.0)
}

/// One chat completion. Returns Err with a safe message (never the key).
pub fn complete(ledger: &UsageLedger, agent_id: Option<u8>, system: &str, user: &str) -> Result<String, String> {
    let cfg = config_from_env().ok_or_else(|| "AI provider not configured (set AI_API_KEY).".to_string())?;
    let per_1k = cost_per_1k();
    // Rough pre-estimate: ~250 tokens per completion.
    let estimate = per_1k * 0.25;
    if estimate > 0.0 && ledger.would_exceed(estimate) {
        return Err("Spend cap reached — AI completion skipped.".into());
    }
    let url = format!("{}/chat/completions", cfg.base_url.trim_end_matches('/'));
    let body = serde_json::json!({
        "model": cfg.model,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        "max_tokens": 80,
        "temperature": 0.7,
    });
    let resp = minreq::post(&url)
        .with_header("Authorization", format!("Bearer {}", cfg.api_key))
        .with_header("Content-Type", "application/json")
        .with_body(body.to_string())
        .with_timeout(20)
        .send()
        .map_err(|e| format!("AI provider network error: {e} — deterministic fallback used."))?;
    if !(200..300).contains(&resp.status_code) {
        return Err(format!("AI provider HTTP {} — deterministic fallback used.", resp.status_code));
    }
    let text = resp.as_str().map_err(|e| format!("AI response was not valid UTF-8: {e}"))?;
    let v: serde_json::Value = serde_json::from_str(&text).map_err(|e| format!("AI returned invalid JSON: {e}"))?;
    let content = v.get("choices").and_then(|c| c.as_array()).and_then(|a| a.first())
        .and_then(|c| c.get("message")).and_then(|m| m.get("content")).and_then(|c| c.as_str())
        .unwrap_or("").trim().to_string();
    if content.is_empty() {
        return Err("AI provider returned empty content — deterministic fallback used.".into());
    }
    let est_tokens = ((system.len() + user.len() + content.len()) / 4) as i64;
    let cost = if per_1k > 0.0 { est_tokens as f64 / 1000.0 * per_1k } else { 0.0 };
    ledger.record("ai", agent_id, "POST /chat/completions", est_tokens, cost);
    Ok(content)
}

/// Char-boundary-safe truncation to `max_chars` (for ≤280 X-weighted hooks,
/// a plain char cap is a safe under-estimate).
pub fn truncate_chars(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars { return s.to_string(); }
    s.chars().take(max_chars).collect()
}

/// Hook Lab helper: AI-drafted hook when configured, else the caller's
/// deterministic fallback. Returns (hook, used_ai).
pub fn maybe_hook(ledger: &UsageLedger, agent_id: Option<u8>, topic: &str, fallback: &str) -> (String, bool) {
    if !is_configured() {
        return (fallback.to_string(), false);
    }
    let user = format!("Write one short, specific X (Twitter) hook under 200 characters about: {topic}. No hashtags, no hype, no fake personal claims. Return only the hook text.");
    match complete(ledger, agent_id, "You write concise, human social hooks.", &user) {
        Ok(text) => {
            let first = text.lines().next().unwrap_or("").trim().trim_matches('"').to_string();
            if first.is_empty() {
                (fallback.to_string(), false)
            } else {
                (truncate_chars(&first, 200), true)
            }
        }
        Err(_) => (fallback.to_string(), false),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn truncate_respects_char_boundaries() {
        assert_eq!(truncate_chars("héllo wörld", 5), "héllo");
        assert_eq!(truncate_chars("short", 10), "short");
        assert_eq!(truncate_chars("12345", 5), "12345");
    }

    #[test]
    fn disabled_without_key_uses_fallback() {
        // Tests must not depend on the developer's env: with no key the
        // helper returns the fallback untouched. (If a key IS set in the
        // test environment this still holds whenever the call fails.)
        let ledger = UsageLedger::new(0.0, 0.0);
        let saved = std::env::var("AI_API_KEY").ok();
        std::env::remove_var("AI_API_KEY");
        let (hook, used) = maybe_hook(&ledger, Some(7), "AI agents", "Deterministic hook");
        assert_eq!(hook, "Deterministic hook");
        assert!(!used);
        if let Some(v) = saved { std::env::set_var("AI_API_KEY", v); }
    }
}
