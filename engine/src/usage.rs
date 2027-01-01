//! Phase 4: API usage ledger + spend caps.
//!
//! Every paid-API call made by the engine (X API reads, AI completions) is
//! recorded here with provider, optional agent id, units, and estimated
//! USD cost (official list rates: X post reads $0.005, user reads $0.010;
//! AI/token pricing is provider-specific — recorded as units with $0 cost
//! unless the operator sets `XGROWTH_AI_COST_PER_1K` estimating env).
//!
//! Caps: daily/monthly USD limits (0 = no cap). Callers MUST check
//! `would_exceed(estimated_cost)` before a paid request; when a cap would
//! be exceeded the call is skipped and the caller falls back gracefully
//! (demo data / deterministic templates) — never exceeding the cap.

use std::sync::{Arc, Mutex};

use serde::Serialize;

use crate::util::{lock_recover, now_iso};

#[derive(Debug, Clone)]
pub struct UsageEntry {
    pub ts: String,
    pub provider: String,
    pub agent_id: Option<u8>,
    pub endpoint: String,
    pub units: i64,
    pub cost_usd: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageSummary {
    pub today_usd: f64,
    pub month_usd: f64,
    pub total_usd: f64,
    pub entries: usize,
    pub daily_cap_usd: f64,
    pub monthly_cap_usd: f64,
    pub capped_today: bool,
    pub capped_month: bool,
    pub by_provider: Vec<ProviderTotal>,
    pub generated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderTotal {
    pub provider: String,
    pub units: i64,
    pub cost_usd: f64,
    pub calls: usize,
}

#[derive(Debug, Clone)]
struct Inner {
    entries: Vec<UsageEntry>,
    daily_cap: f64,
    monthly_cap: f64,
}

/// Cloneable handle (Arc) shared by server state, agent runs, and CLI.
#[derive(Debug, Clone)]
pub struct UsageLedger {
    inner: Arc<Mutex<Inner>>,
}

/// Parse a USD cap env value; invalid/negative → 0 (no cap).
pub fn parse_cap(raw: Option<&str>) -> f64 {
    raw.and_then(|v| v.trim().parse::<f64>().ok()).filter(|v| v.is_finite() && *v > 0.0).unwrap_or(0.0)
}

impl UsageLedger {
    pub fn new(daily_cap_usd: f64, monthly_cap_usd: f64) -> Self {
        Self {
            inner: Arc::new(Mutex::new(Inner {
                entries: Vec::new(),
                daily_cap: if daily_cap_usd > 0.0 { daily_cap_usd } else { 0.0 },
                monthly_cap: if monthly_cap_usd > 0.0 { monthly_cap_usd } else { 0.0 },
            })),
        }
    }

    pub fn from_env() -> Self {
        Self::new(
            parse_cap(std::env::var("XGROWTH_DAILY_SPEND_USD").ok().as_deref()),
            parse_cap(std::env::var("XGROWTH_MONTHLY_SPEND_USD").ok().as_deref()),
        )
    }

    /// Tighten caps from a run request (UI Settings): the effective cap is
    /// the minimum positive value among existing and requested caps.
    /// Caps can therefore only lower during a run, never raise past env.
    pub fn tighten_caps(&self, daily_usd: f64, monthly_usd: f64) {
        let mut inner = lock_recover(&self.inner);
        if daily_usd > 0.0 {
            inner.daily_cap = if inner.daily_cap > 0.0 { inner.daily_cap.min(daily_usd) } else { daily_usd };
        }
        if monthly_usd > 0.0 {
            inner.monthly_cap = if inner.monthly_cap > 0.0 { inner.monthly_cap.min(monthly_usd) } else { monthly_usd };
        }
    }

    pub fn caps(&self) -> (f64, f64) {
        let inner = lock_recover(&self.inner);
        (inner.daily_cap, inner.monthly_cap)
    }

    fn totals_locked(inner: &Inner) -> (f64, f64, f64) {
        let today = today_prefix();
        let month = month_prefix();
        let (mut t, mut m, mut all) = (0.0, 0.0, 0.0);
        for e in &inner.entries {
            all += e.cost_usd;
            if e.ts.starts_with(&today) { t += e.cost_usd; }
            if e.ts.starts_with(&month) { m += e.cost_usd; }
        }
        (t, m, all)
    }

    /// True when spending `estimated_usd` more would exceed a configured cap.
    pub fn would_exceed(&self, estimated_usd: f64) -> bool {
        if estimated_usd <= 0.0 { return false; }
        let inner = lock_recover(&self.inner);
        let (today, month, _) = Self::totals_locked(&inner);
        (inner.daily_cap > 0.0 && today + estimated_usd > inner.daily_cap)
            || (inner.monthly_cap > 0.0 && month + estimated_usd > inner.monthly_cap)
    }

    pub fn record(&self, provider: &str, agent_id: Option<u8>, endpoint: &str, units: i64, cost_usd: f64) {
        let mut inner = lock_recover(&self.inner);
        inner.entries.push(UsageEntry {
            ts: now_iso(),
            provider: provider.to_string(),
            agent_id,
            endpoint: endpoint.to_string(),
            units,
            cost_usd: if cost_usd.is_finite() && cost_usd > 0.0 { cost_usd } else { 0.0 },
        });
        // Keep the ledger bounded (single-owner tool; summaries matter,
        // ancient line items do not need to live in RAM forever).
        if inner.entries.len() > 10_000 {
            let drop_n = inner.entries.len() - 10_000;
            inner.entries.drain(0..drop_n);
        }
    }

    pub fn summary(&self) -> UsageSummary {
        let inner = lock_recover(&self.inner);
        let (today, month, total) = Self::totals_locked(&inner);
        let mut by: Vec<ProviderTotal> = Vec::new();
        for e in &inner.entries {
            match by.iter_mut().find(|b| b.provider == e.provider) {
                Some(b) => { b.units += e.units; b.cost_usd += e.cost_usd; b.calls += 1; }
                None => by.push(ProviderTotal { provider: e.provider.clone(), units: e.units, cost_usd: e.cost_usd, calls: 1 }),
            }
        }
        by.sort_by(|a, b| b.cost_usd.partial_cmp(&a.cost_usd).unwrap_or(std::cmp::Ordering::Equal));
        UsageSummary {
            today_usd: round6(today),
            month_usd: round6(month),
            total_usd: round6(total),
            entries: inner.entries.len(),
            daily_cap_usd: inner.daily_cap,
            monthly_cap_usd: inner.monthly_cap,
            capped_today: inner.daily_cap > 0.0 && today >= inner.daily_cap,
            capped_month: inner.monthly_cap > 0.0 && month >= inner.monthly_cap,
            by_provider: by,
            generated_at: now_iso(),
        }
    }
}

fn round6(v: f64) -> f64 { (v * 1_000_000.0).round() / 1_000_000.0 }

fn today_prefix() -> String {
    now_iso().chars().take(10).collect()
}
fn month_prefix() -> String {
    now_iso().chars().take(7).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn caps_block_before_exceeding_and_zero_means_unlimited() {
        let l = UsageLedger::new(1.0, 0.0);
        assert!(!l.would_exceed(0.50));
        l.record("x-api", None, "GET /2/trends/by/woeid/1", 100, 0.50);
        assert!(!l.would_exceed(0.50), "exactly at cap is allowed");
        assert!(l.would_exceed(0.51), "over daily cap blocked");
        l.record("x-api", None, "e", 100, 0.50);
        assert!(l.would_exceed(0.01), "cap reached blocks any further spend");

        let free = UsageLedger::new(0.0, 0.0);
        free.record("x-api", None, "e", 10_000, 50.0);
        assert!(!free.would_exceed(1000.0), "0 cap = unlimited");
    }

    #[test]
    fn tighten_caps_only_lowers() {
        let l = UsageLedger::new(10.0, 0.0);
        l.tighten_caps(5.0, 20.0);
        assert_eq!(l.caps(), (5.0, 20.0));
        l.tighten_caps(50.0, 100.0);
        assert_eq!(l.caps(), (5.0, 20.0), "request cannot raise caps");
    }

    #[test]
    fn summary_aggregates_by_provider() {
        let l = UsageLedger::new(0.0, 0.0);
        l.record("x-api", Some(3), "a", 10, 0.05);
        l.record("x-api", None, "b", 20, 0.10);
        l.record("rss", None, "c", 30, 0.0);
        let s = l.summary();
        assert_eq!(s.entries, 3);
        assert!((s.total_usd - 0.15).abs() < 1e-9);
        assert_eq!(s.by_provider[0].provider, "x-api");
        assert_eq!(s.by_provider[0].calls, 2);
    }

    #[test]
    fn parse_cap_is_defensive() {
        assert_eq!(parse_cap(None), 0.0);
        assert_eq!(parse_cap(Some("-3")), 0.0);
        assert_eq!(parse_cap(Some("abc")), 0.0);
        assert_eq!(parse_cap(Some("2.50")), 2.50);
    }
}
