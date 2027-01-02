//! X GROWTH OS — Rust automation engine binary.
//!
//! Usage:
//!   x-growth-os-engine run [--input pipeline-input.json] [--output result.json] [--fast] [--drafts N]
//!   x-growth-os-engine serve [--host 127.0.0.1] [--port 8000]
//!   x-growth-os-engine --version
//!
//! `run` executes the 10-stage Overview automation workflow exactly as the
//! frontend's INITIATE GROWTH INTELLIGENCE button does, printing stage
//! progress to stderr and the final PipelineOutput JSON to stdout (or a
//! file). With no --input it runs on the labeled demo adapters.

use std::process::ExitCode;

use std::sync::atomic::AtomicBool;
use std::sync::Arc;

use x_growth_os_engine::agents::{agent_registry, run_agents, AgentEvent, AgentRunInput};
use x_growth_os_engine::usage::UsageLedger;
use x_growth_os_engine::pipeline::{run_pipeline, CancelToken, PipelineEvent};
use x_growth_os_engine::server;
use x_growth_os_engine::types::PipelineInput;

const DEFAULT_CORS_ORIGIN: &str = "http://localhost:5173";

const HELP: &str = "\
X GROWTH OS — Rust automation engine

USAGE:
  x-growth-os-engine run [--input FILE] [--output FILE] [--fast] [--drafts N]
  x-growth-os-engine agents [--list] [--input FILE] [--output FILE] [--fast] [--department N | --agent N]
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
  --host ADDR     Bind address (default 127.0.0.1 — loopback only;
                         public binds require HTTPS and Supabase owner auth)
  --port N        Bind port (default 8000, env PORT)
  Env: SUPABASE_URL + SUPABASE_OWNER_ID (required for public production auth),
       SUPABASE_JWT_SECRET (legacy HS256 only; otherwise Supabase JWKS),
       XGROWTH_API_TOKEN (optional local legacy-token auth),
       CORS_ORIGIN (exact browser origin),
       XGROWTH_TLS_CERT and XGROWTH_TLS_KEY (required for non-loopback HTTPS),
       XGROWTH_RUNS_FILE (append completed runs as JSONL).

SCHEDULE OPTIONS:
  schedule --daily HH:MM | --weekly DAY HH:MM | --remove | --status
                         Register a one-shot scheduled research run with the
                         OS scheduler (Windows Task Scheduler; elsewhere a
                         crontab line is printed). Scheduled runs only write
                         a JSON snapshot — they never publish anything.
                         [--output FILE] snapshot path
                         (default %USERPROFILE%/.xgrowth-os/latest-research.json).

AGENTS OPTIONS:
  --list          Print the 40-agent registry JSON and exit.
  --department N  Run only department N (1=Research&Writing, 2=Replies&Engagement,
                  3=Analytics&Strategy, 4=Money&Bot Team).
  --agent N       Run only agent N (1-40).
  Agents never send anything externally; the external_action agents only
  queue pending approvals for the owner.

EXAMPLES:
  cargo run --release -- run --fast --output data/latest-research.json
  cargo run --release -- agents --list
  cargo run --release -- agents --fast
  cargo run --release -- serve --port 8000
  cargo run --release -- schedule --daily 09:00
";

fn flag_value(args: &[String], name: &str) -> Option<String> {
    args.windows(2)
        .find(|w| w[0] == name)
        .map(|w| w[1].clone())
}

fn has_flag(args: &[String], name: &str) -> bool {
    args.iter().any(|a| a == name)
}

fn resolve_cors_origin(configured: Option<String>) -> String {
    configured
        .map(|origin| origin.trim().to_string())
        .filter(|origin| !origin.is_empty())
        .unwrap_or_else(|| DEFAULT_CORS_ORIGIN.to_string())
}

fn has_explicit_public_cors(configured: Option<&str>) -> bool {
    let Some(origin) = configured.map(str::trim).filter(|origin| !origin.is_empty()) else {
        return false;
    };
    if origin == "*" || !origin.starts_with("https://") {
        return false;
    }
    let host = &origin["https://".len()..];
    !host.is_empty()
        && !host.contains('/')
        && !host.contains(char::is_whitespace)
}

fn is_loopback_host(host: &str) -> bool {
    matches!(host.trim(), "127.0.0.1" | "localhost" | "::1")
}

fn validate_public_tls(
    host: &str,
    token: Option<&str>,
    configured_cors: Option<&str>,
    cert_path: Option<&str>,
    key_path: Option<&str>,
) -> Result<(), String> {
    if is_loopback_host(host) {
        return Ok(());
    }
    if token.is_none() {
        return Err(format!("refusing to bind {host} without XGROWTH_API_TOKEN"));
    }
    if !has_explicit_public_cors(configured_cors) {
        return Err(format!("refusing to bind {host} without an explicit, non-wildcard CORS_ORIGIN"));
    }
    let cert = cert_path.map(str::trim).filter(|value| !value.is_empty());
    let key = key_path.map(str::trim).filter(|value| !value.is_empty());
    match (cert, key) {
        (Some(_), Some(_)) => Ok(()),
        (None, _) => Err(format!("refusing to bind {host}: set XGROWTH_TLS_CERT for HTTPS")),
        (_, None) => Err(format!("refusing to bind {host}: set XGROWTH_TLS_KEY for HTTPS")),
    }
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
        "agents" => cmd_agents(&args[1..]),
        "serve" => cmd_serve(&args[1..]),
        "schedule" => cmd_schedule(&args[1..]),
        other => usage(&format!("unknown command '{other}' (expected 'run', 'agents' or 'serve')")),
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

fn cmd_agents(args: &[String]) -> ExitCode {
    if has_flag(args, "--list") {
        let reg = agent_registry();
        match serde_json::to_string_pretty(&reg) {
            Ok(j) => { println!("{j}"); return ExitCode::SUCCESS; }
            Err(e) => usage(&format!("failed to serialize registry: {e}")),
        }
    }
    let mut input: AgentRunInput = match flag_value(args, "--input") {
        Some(path) => {
            let text = match std::fs::read_to_string(&path) {
                Ok(t) => t,
                Err(e) => usage(&format!("cannot read --input {path}: {e}")),
            };
            match serde_json::from_str::<AgentRunInput>(&text) {
                Ok(v) => v,
                Err(e) => usage(&format!("invalid AgentRunInput JSON in {path}: {e}")),
            }
        }
        None => AgentRunInput::default(),
    };
    if let Some(n) = flag_value(args, "--department") {
        match n.parse::<u8>() {
            Ok(v) if (1..=4).contains(&v) => { input.mode = Some("department".into()); input.department = Some(v); }
            _ => usage(&format!("--department expects 1-4, got '{n}'")),
        }
    }
    if let Some(n) = flag_value(args, "--agent") {
        match n.parse::<u8>() {
            Ok(v) if (1..=40).contains(&v) => { input.mode = Some("agent".into()); input.agent_id = Some(v); }
            _ => usage(&format!("--agent expects 1-40, got '{n}'")),
        }
    }
    if has_flag(args, "--fast") {
        input.stage_delay_ms = Some(0);
    }
    if input.stage_delay_ms.is_none() {
        input.stage_delay_ms = Some(120);
    }
    let ledger = UsageLedger::from_env();
    let job = run_agents(&input, &CancelToken::new(), &Arc::new(AtomicBool::new(false)), &ledger, &mut |event| match event {
        AgentEvent::Started(a) => eprintln!("[{}] {} ... RUNNING", a.code, a.name),
        AgentEvent::Finished(r) => eprintln!("[{}] {} -> {} | {}", r.code, r.name, r.status, r.detail),
        AgentEvent::Completed(_) => {}
    });
    {
        let u = ledger.summary();
        eprintln!("Usage: today ${:.4} · month ${:.4} · entries {} (daily cap ${} · monthly cap ${})", u.today_usd, u.month_usd, u.entries, u.daily_cap_usd, u.monthly_cap_usd);
    }
    match flag_value(args, "--output") {
        Some(path) => {
            let json = match serde_json::to_string_pretty(&job) {
                Ok(j) => j,
                Err(e) => usage(&format!("failed to serialize job: {e}")),
            };
            match std::fs::write(&path, json) {
                Ok(()) => { eprintln!("Agent job {} written to {path} (status {})", job.id, job.status); }
                Err(e) => usage(&format!("cannot write --output {path}: {e}")),
            }
        }
        None => {
            match serde_json::to_string_pretty(&job) {
                Ok(j) => println!("{j}"),
                Err(e) => usage(&format!("failed to serialize job: {e}")),
            }
        }
    }
    ExitCode::SUCCESS
}

fn cmd_schedule(args: &[String]) -> ExitCode {
    use x_growth_os_engine::schedule::{parse_time, parse_weekday, schedule_status, ScheduleSpec};
    let exe = std::env::current_exe().unwrap_or_else(|_| std::path::PathBuf::from("x-growth-os-engine"));
    let output = flag_value(args, "--output")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(x_growth_os_engine::schedule::default_output_path);

    if args.iter().any(|a| a == "--remove") {
        return match x_growth_os_engine::schedule::remove() {
            Ok(msg) => { println!("{msg}"); ExitCode::SUCCESS }
            Err(e) => { eprintln!("{e}"); ExitCode::FAILURE }
        };
    }
    if let Some(day_raw) = flag_value(args, "--weekly") {
        // --weekly DAY HH:MM (time is the token after DAY)
        let idx = args.iter().position(|a| a == "--weekly").unwrap_or(0);
        let time_raw = args.get(idx + 2).cloned().unwrap_or_default();
        let spec = (|| {
            let weekday = parse_weekday(&day_raw)?;
            let (hour, minute) = parse_time(&time_raw)?;
            Ok::<ScheduleSpec, String>(ScheduleSpec::Weekly { weekday, hour, minute })
        })();
        return match spec {
            Ok(spec) => match x_growth_os_engine::schedule::register(&spec, &exe, &output) {
                Ok(msg) => { println!("{msg}"); ExitCode::SUCCESS }
                Err(e) => { eprintln!("{e}"); ExitCode::FAILURE }
            },
            Err(e) => { eprintln!("{e}"); ExitCode::FAILURE }
        };
    }
    if let Some(time_raw) = flag_value(args, "--daily") {
        let spec = parse_time(&time_raw).map(|(hour, minute)| ScheduleSpec::Daily { hour, minute });
        return match spec {
            Ok(spec) => match x_growth_os_engine::schedule::register(&spec, &exe, &output) {
                Ok(msg) => { println!("{msg}"); ExitCode::SUCCESS }
                Err(e) => { eprintln!("{e}"); ExitCode::FAILURE }
            },
            Err(e) => { eprintln!("{e}"); ExitCode::FAILURE }
        };
    }
    // Default: status report.
    let st = schedule_status();
    println!("Scheduled research runs (task '{}'):", st.task_name);
    println!("  Platform supported: {}", if st.supported { "yes (Windows Task Scheduler)" } else { "no — use crontab (see `schedule --daily HH:MM`)" });
    println!("  Registered:         {}", if st.registered { "yes" } else { "no" });
    if let Some(next) = &st.next_run { println!("  Next run:           {next}"); }
    println!("  Snapshot output:    {}", output.display());
    println!("  {}", st.detail);
    ExitCode::SUCCESS
}

fn cmd_serve(args: &[String]) -> ExitCode {
    let host = flag_value(args, "--host")
        .or_else(|| std::env::var("HOST").ok())
        .unwrap_or_else(|| "127.0.0.1".into());
    let port: u16 = flag_value(args, "--port")
        .or_else(|| std::env::var("PORT").ok())
        .and_then(|p| p.parse().ok())
        .unwrap_or(8000);
    let token = std::env::var("XGROWTH_API_TOKEN").ok().filter(|t| !t.is_empty());
    let configured_cors = std::env::var("CORS_ORIGIN").ok();
    let cors = resolve_cors_origin(configured_cors.clone());
    let cert_path = std::env::var("XGROWTH_TLS_CERT").ok();
    let key_path = std::env::var("XGROWTH_TLS_KEY").ok();
    if !is_loopback_host(&host) && !matches!(server::supabase_auth_config(), Ok(Some(_))) {
        eprintln!("refusing to bind {host} without valid SUPABASE_URL and SUPABASE_OWNER_ID configuration");
        return ExitCode::from(1);
    }
    if let Err(msg) = validate_public_tls(
        &host,
        token.as_deref(),
        configured_cors.as_deref(),
        cert_path.as_deref(),
        key_path.as_deref(),
    ) {
        eprintln!("{msg}");
        return ExitCode::from(1);
    }
    let serve_result = if is_loopback_host(&host) {
        server::serve(&host, port, token, cors)
    } else {
        let cert = cert_path.as_deref().expect("TLS certificate validated above");
        let key = key_path.as_deref().expect("TLS key validated above");
        match server::load_tls_config(cert, key) {
            Ok(config) => server::serve_tls(&host, port, token, cors, config),
            Err(msg) => {
                eprintln!("{msg}");
                return ExitCode::from(1);
            }
        }
    };
    match serve_result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("server error: {e}");
            ExitCode::from(1)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cors_defaults_to_local_frontend_origin() {
        assert_eq!(resolve_cors_origin(None), "http://localhost:5173");
    }

    #[test]
    fn public_bind_requires_explicit_non_wildcard_cors_origin() {
        assert!(!has_explicit_public_cors(None));
        assert!(!has_explicit_public_cors(Some(" ")));
        assert!(!has_explicit_public_cors(Some("*")));
        assert!(!has_explicit_public_cors(Some("http://example.com")));
        assert!(has_explicit_public_cors(Some("https://owner.github.io")));
    }

    #[test]
    fn public_bind_rejects_plain_http_and_requires_tls_files() {
        assert!(validate_public_tls("0.0.0.0", None, Some("https://example.com"), None, None).is_err());
        assert!(validate_public_tls("0.0.0.0", Some("token"), None, None, None).is_err());
        assert!(validate_public_tls(
            "0.0.0.0",
            Some("token"),
            Some("https://example.com"),
            None,
            None,
        )
        .is_err());
        assert!(validate_public_tls(
            "0.0.0.0",
            Some("token"),
            Some("https://example.com"),
            Some("/secure/cert.pem"),
            Some("/secure/key.pem"),
        )
        .is_ok());
    }

    #[test]
    fn loopback_bind_preserves_plain_http_development() {
        assert!(validate_public_tls("127.0.0.1", None, None, None, None).is_ok());
        assert!(validate_public_tls("localhost", None, None, None, None).is_ok());
        assert!(validate_public_tls("::1", None, None, None, None).is_ok());
    }
}
