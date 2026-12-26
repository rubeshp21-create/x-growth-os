//! X GROWTH OS — Rust automation engine binary.
//!
//! Usage:
//!   x-growth-os-engine run [--input pipeline-input.json] [--output result.json] [--fast] [--drafts N]
//!   x-growth-os-engine serve [--host 0.0.0.0] [--port 8000]
//!   x-growth-os-engine --version
//!
//! `run` executes the 10-stage Overview automation workflow exactly as the
//! frontend's INITIATE GROWTH INTELLIGENCE button does, printing stage
//! progress to stderr and the final PipelineOutput JSON to stdout (or a
//! file). With no --input it runs on the labeled demo adapters.

use std::process::ExitCode;

use x_growth_os_engine::pipeline::{run_pipeline, CancelToken, PipelineEvent};
use x_growth_os_engine::server;
use x_growth_os_engine::types::PipelineInput;

const HELP: &str = "\
X GROWTH OS — Rust automation engine

USAGE:
  x-growth-os-engine run [--input FILE] [--output FILE] [--fast] [--drafts N]
  x-growth-os-engine serve [--host ADDR] [--port N]
  x-growth-os-engine --version | --help

RUN OPTIONS:
  --input FILE    PipelineInput JSON ({trends,competitors,voice,weights,...}).
                  Defaults to the built-in labeled DEMO datasets.
  --output FILE   Write the resulting PipelineOutput JSON to FILE
                  (otherwise printed to stdout; progress goes to stderr).
  --fast          No per-stage latency (CI/tests/GitHub Actions snapshots).
  --drafts N      Drafts to generate (default 8).

SERVE OPTIONS:
  --host ADDR     Bind address (default 0.0.0.0)
  --port N        Bind port (default 8000, env PORT)
  Env: XGROWTH_API_TOKEN (optional auth), CORS_ORIGIN (default *),
       XGROWTH_RUNS_FILE (append completed runs as JSONL).

EXAMPLES:
  cargo run --release -- run --fast --output data/latest-research.json
  cargo run --release -- serve --port 8000
";

fn flag_value(args: &[String], name: &str) -> Option<String> {
    args.windows(2)
        .find(|w| w[0] == name)
        .map(|w| w[1].clone())
}

fn has_flag(args: &[String], name: &str) -> bool {
    args.iter().any(|a| a == name)
}

fn usage(msg: &str) -> ! {
    eprintln!("error: {msg}\n\n{HELP}");
    std::process::exit(2);
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.is_empty() || has_flag(&args, "--help") || has_flag(&args, "-h") {
        println!("{HELP}");
        return ExitCode::SUCCESS;
    }
    if has_flag(&args, "--version") || has_flag(&args, "-V") {
        println!("x-growth-os-engine {}", server::VERSION);
        return ExitCode::SUCCESS;
    }

    match args[0].as_str() {
        "run" => cmd_run(&args[1..]),
        "serve" => cmd_serve(&args[1..]),
        other => usage(&format!("unknown command '{other}' (expected 'run' or 'serve')")),
    }
}

fn cmd_run(args: &[String]) -> ExitCode {
    let mut input = match flag_value(args, "--input") {
        Some(path) => {
            let text = match std::fs::read_to_string(&path) {
                Ok(t) => t,
                Err(e) => usage(&format!("cannot read --input {path}: {e}")),
            };
            match serde_json::from_str::<PipelineInput>(&text) {
                Ok(v) => v,
                Err(e) => usage(&format!("invalid PipelineInput JSON in {path}: {e}")),
            }
        }
        None => PipelineInput::default(),
    };
    if has_flag(args, "--fast") {
        input.stage_delay_ms = Some(0);
    }
    if let Some(n) = flag_value(args, "--drafts") {
        match n.parse::<usize>() {
            Ok(v) => input.draft_count = Some(v),
            Err(_) => usage(&format!("--drafts expects a number, got '{n}'")),
        }
    }
    if input.stage_delay_ms.is_none() {
        // CLI default: snappy but still visibly staged.
        input.stage_delay_ms = Some(120);
    }

    let out = run_pipeline(&input, &CancelToken::new(), &mut |event| match event {
        PipelineEvent::StageStarted(s) => {
            eprintln!("[{:02}/10] {} ... RUNNING", s.id, s.name);
        }
        PipelineEvent::StageFinished(s) => {
            let status = serde_json::to_value(s.status)
                .ok()
                .and_then(|v| v.as_str().map(|x| x.to_string()))
                .unwrap_or_default();
            eprintln!("[{:02}/10] {} -> {}{}", s.id, s.name, status,
                if s.detail.is_empty() { String::new() } else { format!(" | {}", s.detail) });
            if let Some(err) = &s.error {
                eprintln!("         error: {err}");
            }
        }
        PipelineEvent::DraftsGenerated(d) => {
            eprintln!("         {} drafts generated (engine=rust)", d.len());
        }
        PipelineEvent::Completed(_) => {}
    });

    let json = serde_json::to_string_pretty(&out).unwrap_or_else(|_| "{}".into());
    match flag_value(args, "--output") {
        Some(path) => {
            if let Some(parent) = std::path::Path::new(&path).parent() {
                if !parent.as_os_str().is_empty() {
                    let _ = std::fs::create_dir_all(parent);
                }
            }
            match std::fs::write(&path, &json) {
                Ok(()) => eprintln!("Wrote {path} (run {}: {:?}, {} drafts)", out.run.id, out.run.status, out.drafts.len()),
                Err(e) => usage(&format!("cannot write --output {path}: {e}")),
            }
        }
        None => println!("{json}"),
    }
    // Non-zero exit only for a genuinely FAILED cycle; PARTIALLY COMPLETED
    // (e.g. demo-mode account analysis) is a successful automation run.
    if out.run.status == x_growth_os_engine::RunStatus::Failed {
        ExitCode::from(1)
    } else {
        ExitCode::SUCCESS
    }
}

fn cmd_serve(args: &[String]) -> ExitCode {
    let host = flag_value(args, "--host")
        .or_else(|| std::env::var("HOST").ok())
        .unwrap_or_else(|| "0.0.0.0".into());
    let port: u16 = flag_value(args, "--port")
        .or_else(|| std::env::var("PORT").ok())
        .and_then(|p| p.parse().ok())
        .unwrap_or(8000);
    let token = std::env::var("XGROWTH_API_TOKEN").ok().filter(|t| !t.is_empty());
    let cors = std::env::var("CORS_ORIGIN").unwrap_or_else(|_| "*".into());
    match server::serve(&host, port, token, cors) {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("server error: {e}");
            ExitCode::from(1)
        }
    }
}
