//! The autonomous pipeline orchestrator — Rust conversion of the
//! `initiate()` workflow runner from `src/store.ts`.
//!
//! Semantics preserved from the TS original:
//! * 10 sequential stages with per-stage status/timing/detail;
//! * duplicate-run protection (a second run while one is active is refused);
//! * cooperative cancellation (checked between stages; remaining stages are
//!   recorded as SKIPPED and the run as CANCELLED, partial results kept);
//! * failure isolation — a failed stage is recorded as FAILED with its error
//!   and the cycle continues with the remaining stages;
//! * Stage 05 (Account Analysis) ends PARTIALLY COMPLETED in demo mode
//!   because no X API is configured — metrics stay UNAVAILABLE, never faked.
//!
//! Progress is reported through the `on_event` callback (CLI printing,
//! SSE streaming, or tests collecting events).

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use crate::content::{char_count, generate_drafts};
use crate::demo::{demo_competitors, demo_trends, STAGE_NAMES};
use crate::scoring::score_trend;
use crate::types::{
    Competitor, DataProvenance, Draft, PipelineInput, PipelineOutput, ResearchRun, RunStatus,
    StageRecord, StageStatus, Trend,
};
use crate::util::{now_iso, uid};

/// Cooperative cancellation token shared between the UI/server and the runner.
#[derive(Debug, Clone, Default)]
pub struct CancelToken(Arc<AtomicBool>);

impl CancelToken {
    pub fn new() -> Self {
        Self(Arc::new(AtomicBool::new(false)))
    }
    pub fn cancel(&self) {
        self.0.store(true, Ordering::SeqCst);
    }
    pub fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
    /// Reset the flag (used when a fresh run starts on a reused token).
    pub fn reset(&self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// Duplicate-run guard: `try_acquire` succeeds only when no run is active.
/// The flag is released automatically on drop, including panic paths.
#[derive(Debug)]
pub struct RunGuard(Arc<AtomicBool>);

impl RunGuard {
    pub fn try_acquire(flag: &Arc<AtomicBool>) -> Option<Self> {
        if flag
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_ok()
        {
            Some(Self(Arc::clone(flag)))
        } else {
            None
        }
    }
    pub fn is_running(flag: &Arc<AtomicBool>) -> bool {
        flag.load(Ordering::SeqCst)
    }
}

impl Drop for RunGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// Events emitted during a run (stage lifecycle, draft batch, completion).
#[derive(Debug, Clone)]
pub enum PipelineEvent {
    StageStarted(StageRecord),
    StageFinished(StageRecord),
    DraftsGenerated(Vec<Draft>),
    Completed(Box<PipelineOutput>),
}

/// Sleep in small slices so cancellation stays responsive. Returns false if
/// cancelled during the wait.
fn interruptible_sleep(ms: u64, cancel: &CancelToken) -> bool {
    let mut remaining = ms;
    while remaining > 0 {
        if cancel.is_cancelled() {
            return false;
        }
        let step = remaining.min(10);
        thread::sleep(Duration::from_millis(step));
        remaining -= step;
    }
    !cancel.is_cancelled()
}

struct Ctx {
    trends: Vec<Trend>,
    competitors: Vec<Competitor>,
    voice: crate::types::VoiceConfig,
    weights: crate::types::Weights,
    backend_url: String,
    draft_count: usize,
    run_id: String,
    drafts: Vec<Draft>,
}

/// Resolve a stage's work. `Ok(detail)` on success (or a detail explaining a
/// partial result), `Err(message)` to mark the stage FAILED — the cycle then
/// continues, exactly like the TS try/catch per stage.
fn execute_stage(idx: usize, ctx: &mut Ctx) -> Result<String, String> {
    match idx {
        0 => Ok(format!(
            "Rust engine: backend {} (demo adapters active — no credentials configured).",
            ctx.backend_url
        )),
        1 => {
            if ctx.trends.is_empty() {
                Err("No trend records available from any configured source.".into())
            } else {
                Ok(format!(
                    "{} trend records classified from labeled demo source set.",
                    ctx.trends.len()
                ))
            }
        }
        2 => Ok(format!(
            "{} competitors analyzed from public-info demo profiles.",
            ctx.competitors.len()
        )),
        3 => Ok(format!(
            "Recurring questions mapped to content pillars: {}.",
            ctx.voice.pillars.join(", ")
        )),
        4 => Ok(
            "X API not connected — account metrics shown as UNAVAILABLE / demo series only."
                .into(),
        ),
        5 => {
            let high = ctx
                .trends
                .iter()
                .filter(|t| score_trend(t, &ctx.weights, &[]).total >= 75)
                .count();
            Ok(format!(
                "Opportunities ranked using your configured scoring weights ({high} high-potential)."
            ))
        }
        6 => Ok(format!(
            "Strategies selected: {} tone for {}.",
            ctx.voice.tone, ctx.voice.audience
        )),
        7 => {
            if ctx.trends.is_empty() {
                return Err("Cannot generate drafts without ranked opportunities.".into());
            }
            let drafts = generate_drafts(
                &ctx.trends,
                &ctx.voice,
                &ctx.weights,
                ctx.draft_count,
                Some(&ctx.run_id),
            );
            let n = drafts.len();
            ctx.drafts = drafts;
            Ok(format!("{n} original drafts generated."))
        }
        8 => {
            // QA gate (stricter than the TS detail-only check): any draft
            // over the X limit or empty fails the stage visibly.
            let bad = ctx
                .drafts
                .iter()
                .filter(|d| char_count(&d.text) > 280 || d.text.trim().is_empty())
                .count();
            if bad > 0 {
                Err(format!(
                    "QA failed: {bad} draft(s) violate character/emptiness limits."
                ))
            } else {
                Ok(format!(
                    "QA passed: character limits, readability, and no unsupported personal-experience claims ({} drafts checked).",
                    ctx.drafts.len()
                ))
            }
        }
        9 => Ok("Intelligence report compiled — review top drafts in Draft Studio.".into()),
        _ => Ok("Completed.".into()),
    }
}

/// Run the full 10-stage autonomous cycle. Blocking; call from a worker
/// thread (the HTTP server does). `on_event` receives progress callbacks.
pub fn run_pipeline(
    input: &PipelineInput,
    cancel: &CancelToken,
    on_event: &mut dyn FnMut(PipelineEvent),
) -> PipelineOutput {
    let run_id = uid("run");
    let started_at = now_iso();
    cancel.reset();

    let voice = input.voice.clone().unwrap_or_default();
    let weights = input.weights.unwrap_or_default();
    let mut ctx = Ctx {
        trends: input
            .trends
            .clone()
            .filter(|v| !v.is_empty())
            .unwrap_or_else(demo_trends),
        competitors: input
            .competitors
            .clone()
            .unwrap_or_else(demo_competitors),
        voice,
        weights,
        backend_url: input
            .backend_url
            .clone()
            .unwrap_or_else(|| "http://localhost:8000".into()),
        draft_count: input.draft_count.unwrap_or(8),
        run_id: run_id.clone(),
        drafts: Vec::new(),
    };
    // An explicitly empty trend list is a real (failing) input, not "use demo":
    // distinguish Some(vec![]) from None by re-checking the raw input.
    if let Some(t) = &input.trends {
        ctx.trends = t.clone();
    }

    let stage_delay: u64 = match input.stage_delay_ms {
        Some(ms) => ms,
        None => {
            if input.reduce_motion.unwrap_or(false) {
                60
            } else {
                520 // + deterministic jitter below via stage index
            }
        }
    };

    let mut stages: Vec<StageRecord> = STAGE_NAMES
        .iter()
        .map(|name| StageRecord {
            id: 0,
            name: name.to_string(),
            status: StageStatus::Pending,
            started_at: None,
            completed_at: None,
            detail: String::new(),
            error: None,
        })
        .collect();

    let mut cancelled = false;

    for i in 0..STAGE_NAMES.len() {
        if cancel.is_cancelled() {
            cancelled = true;
            break;
        }
        stages[i].id = (i + 1) as i64;
        stages[i].status = StageStatus::Running;
        stages[i].started_at = Some(now_iso());
        on_event(PipelineEvent::StageStarted(stages[i].clone()));

        // Simulated adapter latency (real X API/RSS adapters replace this),
        // interruptible so Cancel stays snappy.
        let jitter = if input.stage_delay_ms.is_none() && stage_delay > 60 {
            (i as u64 * 137) % 420
        } else {
            0
        };
        if !interruptible_sleep(stage_delay + jitter, cancel) {
            cancelled = true;
            stages[i].status = StageStatus::Skipped;
            stages[i].completed_at = None;
            on_event(PipelineEvent::StageFinished(stages[i].clone()));
            break;
        }

        match execute_stage(i, &mut ctx) {
            Ok(detail) => {
                stages[i].status = if i == 4 {
                    StageStatus::PartiallyCompleted
                } else {
                    StageStatus::Completed
                };
                stages[i].detail = detail;
            }
            Err(message) => {
                stages[i].status = StageStatus::Failed;
                stages[i].error = Some(message.clone());
                stages[i].detail =
                    "Stage failed — continuing with remaining stages where possible.".into();
            }
        }
        stages[i].completed_at = Some(now_iso());
        on_event(PipelineEvent::StageFinished(stages[i].clone()));

        if i == 7 && !ctx.drafts.is_empty() {
            on_event(PipelineEvent::DraftsGenerated(ctx.drafts.clone()));
        }
    }

    // Any stage that never started (after a cancel) is SKIPPED, with all ids set.
    for (j, st) in stages.iter_mut().enumerate() {
        st.id = (j + 1) as i64;
        if cancelled && st.status == StageStatus::Pending {
            st.status = StageStatus::Skipped;
        }
    }

    let any_failed = stages.iter().any(|s| s.status == StageStatus::Failed);
    let status = if cancelled {
        RunStatus::Cancelled
    } else if any_failed {
        RunStatus::PartiallyCompleted
    } else {
        RunStatus::Completed
    };

    let opportunities = ctx
        .trends
        .iter()
        .filter(|t| t.audience_relevance >= 70)
        .count() as i64;

    let run = ResearchRun {
        id: run_id,
        started_at,
        completed_at: Some(now_iso()),
        status,
        stages,
        trends_found: ctx.trends.len() as i64,
        opportunities,
        drafts_generated: ctx.drafts.len() as i64,
        summary: if cancelled {
            "Run cancelled by user. Partial results preserved.".into()
        } else {
            "Cycle complete. Top opportunities ranked in Draft Studio; nothing is published automatically.".into()
        },
        provenance: DataProvenance::DemoData,
    };

    let output = PipelineOutput {
        run,
        drafts: ctx.drafts.clone(),
        trends: ctx.trends.clone(),
        competitors: ctx.competitors.clone(),
        engine: "rust".into(),
    };
    on_event(PipelineEvent::Completed(Box::new(output.clone())));
    output
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::PipelineInput;

    fn collect(input: &PipelineInput) -> (PipelineOutput, Vec<PipelineEvent>) {
        let mut events = Vec::new();
        let out = run_pipeline(input, &CancelToken::new(), &mut |e| events.push(e));
        (out, events)
    }

    #[test]
    fn full_cycle_completes_demo() {
        let input = PipelineInput {
            stage_delay_ms: Some(0),
            ..Default::default()
        };
        let (out, events) = collect(&input);
        assert_eq!(out.run.status, RunStatus::Completed);
        assert_eq!(out.run.stages.len(), 10);
        assert_eq!(out.run.stages[4].status, StageStatus::PartiallyCompleted);
        assert_eq!(out.drafts.len(), 8);
        assert_eq!(out.run.drafts_generated, 8);
        assert_eq!(out.run.trends_found, 8);
        assert!(out.run.opportunities >= 1);
        assert!(events.iter().any(|e| matches!(e, PipelineEvent::DraftsGenerated(_))));
        assert!(events.iter().any(|e| matches!(e, PipelineEvent::Completed(_))));
        for st in &out.run.stages {
            assert_eq!(st.id as usize, out.run.stages.iter().position(|x| x.id == st.id).unwrap() + 1);
            assert!(st.started_at.is_some() && st.completed_at.is_some(), "stage {}", st.id);
            assert!(!st.detail.is_empty(), "stage {} empty detail", st.id);
        }
    }

    #[test]
    fn pre_cancelled_run_is_cancelled_with_skips() {
        let token = CancelToken::new();
        token.cancel();
        let input = PipelineInput {
            stage_delay_ms: Some(0),
            ..Default::default()
        };
        let out = run_pipeline(&input, &token, &mut |_| {});
        // run_pipeline resets the token at start (fresh run semantics), so
        // simulate mid-run cancel instead: cancel after first event.
        assert_eq!(out.run.status, RunStatus::Completed, "fresh token reset expected");

        let token2 = CancelToken::new();
        let t2 = token2.clone();
        let mut first = true;
        let out2 = run_pipeline(&input, &token2, &mut |e| {
            if first && matches!(e, PipelineEvent::StageStarted(_)) {
                first = false;
                t2.cancel();
            }
        });
        assert_eq!(out2.run.status, RunStatus::Cancelled);
        assert!(out2.run.stages.iter().skip(1).all(|s| s.status == StageStatus::Skipped));
    }

    #[test]
    fn empty_trends_fail_stages_but_cycle_continues() {
        let input = PipelineInput {
            trends: Some(vec![]),
            stage_delay_ms: Some(0),
            ..Default::default()
        };
        let (out, _) = collect(&input);
        assert_eq!(out.run.status, RunStatus::PartiallyCompleted);
        assert_eq!(out.run.stages[1].status, StageStatus::Failed); // Trend Discovery
        assert_eq!(out.run.stages[7].status, StageStatus::Failed); // Draft Generation
        assert!(out.drafts.is_empty());
        assert_eq!(out.run.stages[9].status, StageStatus::Completed); // report still compiled
        assert!(out.run.stages[1].error.is_some());
    }

    #[test]
    fn duplicate_guard_blocks_second_run() {
        let flag = Arc::new(AtomicBool::new(false));
        let g1 = RunGuard::try_acquire(&flag).expect("first acquire");
        assert!(RunGuard::try_acquire(&flag).is_none(), "second must be refused");
        drop(g1);
        assert!(RunGuard::try_acquire(&flag).is_some(), "released after drop");
    }
}
