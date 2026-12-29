//! JSON parity tests: the Rust engine's wire format must match the
//! frontend's TypeScript types (src/types.ts) exactly — camelCase fields
//! and identical enum spellings — so the UI consumes Rust output unchanged.

use serde_json::{json, Value};
use x_growth_os_engine::pipeline::{run_pipeline, CancelToken};
use x_growth_os_engine::types::PipelineInput;

#[test]
fn pipeline_output_shape_matches_frontend_types() {
    let input = PipelineInput {
        stage_delay_ms: Some(0),
        ..Default::default()
    };
    let out = run_pipeline(&input, &CancelToken::new(), &mut |_| {});
    let v: Value = serde_json::to_value(&out).unwrap();

    assert_eq!(v["engine"], "rust");
    let run = &v["run"];
    for key in [
        "id",
        "startedAt",
        "completedAt",
        "status",
        "stages",
        "trendsFound",
        "opportunities",
        "draftsGenerated",
        "summary",
        "provenance",
    ] {
        assert!(run.get(key).is_some(), "run missing key {key}");
    }
    assert_eq!(run["status"], "COMPLETED");
    assert_eq!(run["provenance"], "DEMO DATA");
    // Stage 05 is PARTIALLY COMPLETED in demo mode — exact TS spelling.
    assert_eq!(run["stages"][4]["status"], "PARTIALLY COMPLETED");
    assert_eq!(run["stages"][0]["name"], "Connectivity Check");

    let d = &v["drafts"][0];
    for key in [
        "id",
        "text",
        "hook",
        "format",
        "category",
        "audience",
        "score",
        "recommendationReason",
        "postingWindow",
        "status",
        "createdAt",
        "provenance",
        "trendId",
        "trendTopic",
        "sourceUrl",
        "runId",
    ] {
        assert!(d.get(key).is_some(), "draft missing key {key}");
    }
    assert_eq!(d["status"], "draft");
    assert_eq!(d["provenance"], "AI INTERPRETATION");
    assert!(d["score"]["total"].as_i64().unwrap() >= 0);

    let t = &v["trends"][0];
    for key in [
        "topic",
        "sourceUrl",
        "discoveredAt",
        "audienceRelevance",
        "evidenceQuality",
    ] {
        assert!(t.get(key).is_some(), "trend missing key {key}");
    }
}

#[test]
fn frontend_shaped_input_deserializes() {
    // Exactly what src/lib/rustEngine.ts sends / localStorage persists.
    let payload = json!({
        "trends": [{
            "id": "tX", "topic": "Test topic", "description": "d",
            "category": "Accelerating", "source": "s", "sourceUrl": "https://example.com",
            "discoveredAt": "2026-12-25T00:00:00Z", "keywords": ["ai"],
            "velocity": 80, "maturity": 40, "audienceRelevance": 90,
            "competition": 30, "evidenceQuality": 85, "provenance": "DEMO DATA"
        }],
        "competitors": [],
        "voice": {
            "tone": "Analytical", "formality": "Professional", "personality": "Direct",
            "length": "Standard", "audience": "builders", "industry": "AI",
            "pillars": ["AI systems"], "style": "clear"
        },
        "weights": {
            "trendRelevance": 20, "audienceRelevance": 20, "originality": 15,
            "timeliness": 15, "discussionPotential": 10, "brandAlignment": 12,
            "evidenceQuality": 8
        },
        "backendUrl": "http://localhost:8000",
        "draftCount": 3,
        "stageDelayMs": 0
    });
    let input: PipelineInput = serde_json::from_value(payload).expect("deserialize frontend input");
    let out = run_pipeline(&input, &CancelToken::new(), &mut |_| {});
    assert_eq!(out.run.trends_found, 1);
    assert_eq!(out.drafts.len(), 3);
    assert_eq!(out.run.stages.len(), 10);
}
