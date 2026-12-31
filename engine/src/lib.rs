//! X GROWTH OS — Rust automation engine.
//!
//! This crate is the Rust conversion of the Overview automation workflow that
//! previously lived in the browser (`src/store.ts` `initiate()` pipeline runner
//! plus `src/lib/engine.ts` scoring/generation). It implements:
//!
//! * the 10-stage autonomous pipeline (connectivity → trend discovery →
//!   competitor analysis → audience intelligence → account analysis →
//!   opportunity detection → content strategy → draft generation → QA →
//!   final report) with per-stage status/timing, cancellation,
//!   duplicate-run protection, and failure isolation;
//! * the transparent 0–100 opportunity scoring model;
//! * deterministic draft generation and draft transforms.
//!
//! JSON shapes are byte-compatible with the frontend types in `src/types.ts`
//! (camelCase fields, same string enums), so the TypeScript UI can consume
//! this engine unchanged over HTTP/SSE or via the CLI output file.
//!
//! Deliberately dependency-light (serde only, std networking) so it builds
//! fast and runs well on modest hardware (8 GB RAM / dual-core), per the
//! product performance requirements.

pub mod agents;
pub mod ai;
pub mod rss;
pub mod usage;
pub mod xapi;
pub mod content;
pub mod demo;
pub mod pipeline;
pub mod scoring;
pub mod server;
pub mod schedule;
pub mod types;
pub mod util;

pub use agents::{agent_registry, run_agents, AgentDef, AgentEvent, AgentJob, AgentResult, AgentRunInput, Approval};
pub use usage::UsageLedger;
pub use pipeline::{run_pipeline, CancelToken, PipelineEvent, RunGuard};
pub use types::*;
