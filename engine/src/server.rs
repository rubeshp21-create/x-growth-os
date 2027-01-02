//! HTTP server for the Rust engine — stdlib `TcpListener`, one thread per
//! connection. Deliberately framework-free (no tokio/axum): tiny binary,
//! fast build, smooth on the modest hardware the product targets.
//!
//! Routes (JSON shapes match the former FastAPI backend where applicable):
//!   GET  /health            -> engine info (`{"engine":"rust", ...}`)
//!   GET  /trends            -> { source, provenance, items }
//!   GET  /competitors       -> demo competitor profiles
//!   GET  /account/metrics   -> unavailable-in-demo payload (never fabricated)
//!   GET  /runs /drafts      -> in-memory store of completed cycles
//!   POST /runs/initiate     -> SSE stream of PipelineEvents (the Overview workflow)
//!   POST /runs/cancel       -> cancel the in-flight run
//!   POST /engine/run        -> synchronous pipeline run, returns PipelineOutput
//!   POST /engine/score      -> { trend, weights?, brandKeywords? } -> ScoreBreakdown
//!   POST /engine/generate   -> { trends?, voice?, weights?, count?, runId? } -> { drafts }
//!   POST /engine/transform  -> { op, text, tone? } -> { text } | { count }
//!   GET  /agents            -> the 40-agent registry
//!   POST /agents/run        -> SSE stream of AgentEvents (full/department/single)
//!   POST /agents/cancel|pause|resume -> cooperative job controls
//!   GET  /agents/jobs       -> completed agent jobs (in-memory)
//!   GET  /approvals         -> owner approval queue (newest first)
//!   POST /approvals/decide  -> { id, decision: approve|reject } (owner action;
//!                              approving never sends anything automatically)
//!
//! Auth: protected routes require a Supabase AAL2 owner session when Supabase
//! is configured, or a configured engine token for local legacy operation.
//! Missing authentication configuration fails closed. The listener caps at 600
//! requests per rolling minute; this is an abuse guard, not a DDoS firewall.

use std::collections::VecDeque;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use rustls::ServerConfig;
use rustls::pki_types::{pem::PemObject, CertificateDer, PrivateKeyDer};
use jsonwebtoken::{decode, decode_header, Algorithm, DecodingKey, Validation};
use jsonwebtoken::jwk::JwkSet;

use crate::agents::{agent_registry, run_agents, AgentEvent, AgentJob, AgentRunInput, Approval};
use crate::usage::{UsageLedger, UsageSummary};
use crate::content::{change_tone, char_count, enforce_length, expand_draft, generate_drafts, improve_hook, shorten_draft, to_thread};
use crate::demo::{demo_competitors, demo_trends};
use crate::pipeline::{run_pipeline, CancelToken, PipelineEvent, RunGuard};
use crate::scoring::score_trend;
use crate::types::{Draft, PipelineInput, ResearchRun, Weights};
use crate::util::{lock_recover, now_iso};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Debug)]
pub struct EngineState {
    running: Arc<AtomicBool>,
    cancel: CancelToken,
    runs: Mutex<Vec<ResearchRun>>,
    drafts: Mutex<Vec<Draft>>,
    // Phase 2: agent jobs + approval queue + cooperative pause/cancel.
    agent_cancel: CancelToken,
    agent_paused: Arc<AtomicBool>,
    jobs: Mutex<Vec<AgentJob>>,
    approvals: Mutex<Vec<Approval>>,
    ledger: UsageLedger,
    token: Option<String>,
    cors_origin: String,
    request_rate_limiter: Mutex<RequestRateLimiter>,
}

impl EngineState {
    pub fn new(token: Option<String>, cors_origin: String) -> Self {
        Self {
            running: Arc::new(AtomicBool::new(false)),
            cancel: CancelToken::new(),
            runs: Mutex::new(Vec::new()),
            drafts: Mutex::new(Vec::new()),
            agent_cancel: CancelToken::new(),
            agent_paused: Arc::new(AtomicBool::new(false)),
            jobs: Mutex::new(Vec::new()),
            approvals: Mutex::new(Vec::new()),
            ledger: UsageLedger::from_env(),
            token,
            cors_origin,
            request_rate_limiter: Mutex::new(RequestRateLimiter::default()),
        }
    }

    fn allow_request(&self) -> bool {
        lock_recover(&self.request_rate_limiter).allow_at(Instant::now())
    }
}

pub fn serve(host: &str, port: u16, token: Option<String>, cors_origin: String) -> std::io::Result<()> {
    let listener = TcpListener::bind((host, port))?;
    let state = Arc::new(EngineState::new(token, cors_origin));
    eprintln!(
        "X GROWTH OS Rust engine listening on http://{host}:{port} (engine=rust, version={VERSION})"
    );
    for stream in listener.incoming() {
        match stream {
            Ok(s) => {
                let _ = s.set_read_timeout(Some(Duration::from_secs(15)));
                if !state.allow_request() {
                    let mut s = EngineStream::Plain(s);
                    let _ = json_response(
                        &mut s,
                        &state,
                        429,
                        "Too Many Requests",
                        &json!({ "detail": "Request rate limit exceeded. Retry shortly." }),
                    );
                    continue;
                }
                let st = Arc::clone(&state);
                thread::spawn(move || {
                    let mut s = EngineStream::Plain(s);
                    let _ = handle_connection(&mut s, &st);
                });
            }
            Err(e) => eprintln!("accept error: {e}"),
        }
    }
    Ok(())
}

enum EngineStream {
    Plain(TcpStream),
    Tls(rustls::StreamOwned<rustls::ServerConnection, TcpStream>),
}

impl Read for EngineStream {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        match self {
            Self::Plain(stream) => stream.read(buf),
            Self::Tls(stream) => stream.read(buf),
        }
    }
}

impl Write for EngineStream {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        match self {
            Self::Plain(stream) => stream.write(buf),
            Self::Tls(stream) => stream.write(buf),
        }
    }

    fn flush(&mut self) -> std::io::Result<()> {
        match self {
            Self::Plain(stream) => stream.flush(),
            Self::Tls(stream) => stream.flush(),
        }
    }
}

pub fn load_tls_config(cert_path: &str, key_path: &str) -> Result<Arc<ServerConfig>, String> {
    let certs: Vec<CertificateDer<'static>> = CertificateDer::pem_file_iter(cert_path)
        .map_err(|_| "TLS certificate file is missing or unreadable".to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| "TLS certificate file is not valid PEM".to_string())?;
    if certs.is_empty() {
        return Err("TLS certificate file contains no certificates".to_string());
    }

    let key: PrivateKeyDer<'static> = PrivateKeyDer::from_pem_file(key_path)
        .map_err(|_| "TLS private-key file is missing, unreadable, or not valid PEM".to_string())?;

    let provider = Arc::new(rustls::crypto::aws_lc_rs::default_provider());
    let config = ServerConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|_| "TLS protocol configuration is not supported".to_string())?
        .with_no_client_auth()
        .with_single_cert(certs, key)
        .map_err(|_| "TLS certificate and private key are invalid or do not match".to_string())?;
    Ok(Arc::new(config))
}

pub fn serve_tls(
    host: &str,
    port: u16,
    token: Option<String>,
    cors_origin: String,
    config: Arc<ServerConfig>,
) -> std::io::Result<()> {
    let listener = TcpListener::bind((host, port))?;
    let state = Arc::new(EngineState::new(token, cors_origin));
    eprintln!(
        "X GROWTH OS Rust engine listening with HTTPS on https://{host}:{port} (engine=rust, version={VERSION})"
    );
    for stream in listener.incoming() {
        match stream {
            Ok(raw) => {
                let raw = raw;
                let _ = raw.set_read_timeout(Some(Duration::from_secs(15)));
                let st = Arc::clone(&state);
                let config = Arc::clone(&config);
                thread::spawn(move || {
                    if !st.allow_request() {
                        return;
                    }
                    let connection = match rustls::ServerConnection::new(config) {
                        Ok(connection) => connection,
                        Err(_) => return,
                    };
                    let mut tls = rustls::StreamOwned::new(connection, raw);
                    let _ = tls.conn.complete_io(&mut tls.sock);
                    let mut stream = EngineStream::Tls(tls);
                    let _ = handle_connection(&mut stream, &st);
                });
            }
            Err(e) => eprintln!("accept error: {e}"),
        }
    }
    Ok(())
}

struct Request {
    method: String,
    path: String,
    query: Option<String>,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

impl Request {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }
    fn body_json(&self) -> Value {
        if self.body.is_empty() {
            json!({})
        } else {
            serde_json::from_slice(&self.body).unwrap_or_else(|_| json!({}))
        }
    }
}

/// Hard cap on request body size (16 MiB — generous for backup imports
/// with large histories). Bodies declared larger are refused by dropping
/// the connection before any body bytes are read, so a hostile or buggy
/// client cannot exhaust memory with a huge Content-Length.
const MAX_BODY_BYTES: usize = 16 * 1024 * 1024;
const MAX_REQUESTS_PER_MINUTE: usize = 600;
const REQUEST_RATE_WINDOW: Duration = Duration::from_secs(60);

#[derive(Debug, Default)]
struct RequestRateLimiter {
    requests: VecDeque<Instant>,
}

impl RequestRateLimiter {
    fn allow_at(&mut self, now: Instant) -> bool {
        self.requests
            .retain(|recorded| now.duration_since(*recorded) < REQUEST_RATE_WINDOW);
        if self.requests.len() >= MAX_REQUESTS_PER_MINUTE {
            return false;
        }
        self.requests.push_back(now);
        true
    }
}

fn read_request(stream: &mut EngineStream) -> Option<Request> {
    // 15-second read timeout is applied by the listener before dispatch.
    let mut buf: Vec<u8> = Vec::with_capacity(16 * 1024);
    let mut chunk = [0u8; 8192];
    let header_end = loop {
        if let Some(pos) = find_subsequence(&buf, b"\r\n\r\n") {
            break pos;
        }
        match stream.read(&mut chunk) {
            Ok(0) => return None,
            Ok(n) => {
                buf.extend_from_slice(&chunk[..n]);
                if buf.len() > 1_000_000 {
                    return None; // header flood guard
                }
            }
            Err(_) => return None,
        }
    };
    let head = String::from_utf8_lossy(&buf[..header_end]).to_string();
    let mut lines = head.lines();
    let first = lines.next()?;
    let mut parts = first.split_whitespace();
    let method = parts.next()?.to_string();
    let raw_path = parts.next().unwrap_or("/");
    let (path, query) = match raw_path.split_once('?') {
        Some((p, q)) => (p.to_string(), Some(q.to_string())),
        None => (raw_path.to_string(), None),
    };

    let mut headers = Vec::new();
    let mut content_length: usize = 0;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            let v = v.trim().to_string();
            if k.eq_ignore_ascii_case("content-length") {
                content_length = v.parse().unwrap_or(0);
            }
            headers.push((k.trim().to_string(), v));
        }
    }
    if content_length > MAX_BODY_BYTES {
        return None; // declared body over the cap — refuse before reading it
    }
    let mut body = buf[header_end + 4..].to_vec();
    while body.len() < content_length {
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => body.extend_from_slice(&chunk[..n]),
            Err(_) => break,
        }
    }
    body.truncate(content_length);
    Some(Request {
        method,
        path,
        query,
        headers,
        body,
    })
}

fn find_subsequence(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack
        .windows(needle.len())
        .position(|w| w == needle)
}

fn cors_headers(state: &EngineState) -> String {
    format!(
        "Access-Control-Allow-Origin: {}\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type, Authorization, X-Growth-OS-Token\r\n",
        state.cors_origin
    )
}

fn origin_allowed(req: &Request, state: &EngineState) -> bool {
    req.header("origin")
        .is_none_or(|origin| origin == state.cors_origin)
}

fn write_response(
    stream: &mut EngineStream,
    state: &EngineState,
    code: u16,
    reason: &str,
    content_type: &str,
    body: &str,
) -> std::io::Result<()> {
    let head = format!(
        "HTTP/1.1 {code} {reason}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\n{}Connection: close\r\n\r\n",
        body.len(),
        cors_headers(state)
    );
    stream.write_all(head.as_bytes())?;
    stream.write_all(body.as_bytes())?;
    stream.flush()
}

fn json_response(stream: &mut EngineStream, state: &EngineState, code: u16, reason: &str, value: &Value) -> std::io::Result<()> {
    write_response(stream, state, code, reason, "application/json", &value.to_string())
}

#[derive(Debug, serde::Deserialize)]
struct SupabaseClaims {
    sub: Option<String>,
    aal: Option<String>,
}

#[derive(Debug, Clone)]
pub struct SupabaseAuthConfig {
    url: String,
    owner_id: String,
    jwt_secret: String,
}

pub fn supabase_auth_config() -> Result<Option<SupabaseAuthConfig>, ()> {
    parse_supabase_auth_config(
        &std::env::var("SUPABASE_URL").unwrap_or_default(),
        &std::env::var("SUPABASE_OWNER_ID").unwrap_or_default(),
        &std::env::var("SUPABASE_JWT_SECRET").unwrap_or_default(),
    )
}

fn parse_supabase_auth_config(url: &str, owner_id: &str, jwt_secret: &str) -> Result<Option<SupabaseAuthConfig>, ()> {
    let url = url.trim().trim_end_matches('/').to_string();
    let owner_id = owner_id.trim().to_string();
    let jwt_secret = jwt_secret.trim().to_string();
    if url.is_empty() && owner_id.is_empty() {
        return Ok(None);
    }
    if url.is_empty() || owner_id.is_empty() || !url.starts_with("https://") {
        return Err(());
    }
    Ok(Some(SupabaseAuthConfig { url, owner_id, jwt_secret }))
}

/// Verifies a Supabase access token, its issuer/audience/expiry, AAL and owner.
fn verify_supabase_aal2(req: &Request, config: &SupabaseAuthConfig) -> Result<(), (u16, &'static str)> {
    let token = req.header("authorization")
        .and_then(|value| value.split_once(' '))
        .filter(|(scheme, _)| scheme.eq_ignore_ascii_case("Bearer"))
        .map(|(_, token)| token.trim())
        .filter(|value| !value.is_empty())
        .ok_or((401, "Supabase bearer token required."))?;

    let (key, algorithm) = if !config.jwt_secret.is_empty() {
        (DecodingKey::from_secret(config.jwt_secret.as_bytes()), Algorithm::HS256)
    } else {
        let jwks_url = format!("{}/auth/v1/.well-known/jwks.json", config.url);
        let response = minreq::get(jwks_url).send()
            .map_err(|_| (401, "Could not verify Supabase session."))?;
        if response.status_code != 200 {
            return Err((401, "Could not verify Supabase session."));
        }
        let jwks: JwkSet = serde_json::from_slice(response.as_bytes())
            .map_err(|_| (401, "Could not verify Supabase session."))?;
        let header = decode_header(token).map_err(|_| (401, "Invalid Supabase session."))?;
        if !matches!(header.alg, Algorithm::ES256 | Algorithm::RS256) {
            return Err((401, "Invalid Supabase session."));
        }
        let kid = header.kid.ok_or((401, "Invalid Supabase session."))?;
        let jwk = jwks.find(&kid).ok_or((401, "Invalid Supabase session."))?;
        let key = DecodingKey::from_jwk(jwk).map_err(|_| (401, "Could not verify Supabase session."))?;
        (key, header.alg)
    };

    let mut validation = Validation::new(algorithm);
    validation.set_audience(&["authenticated"]);
    let issuer = format!("{}/auth/v1", config.url);
    validation.set_issuer(&[issuer.as_str()]);
    let claims = decode::<SupabaseClaims>(token, &key, &validation)
        .map_err(|error| match error.kind() {
            jsonwebtoken::errors::ErrorKind::ExpiredSignature => (401, "Session expired."),
            _ => (401, "Invalid Supabase session."),
        })?
        .claims;

    if claims.aal.as_deref() != Some("aal2") {
        return Err((403, "AAL2 MFA verification required."));
    }
    if claims.sub.as_deref() != Some(config.owner_id.as_str()) {
        return Err((403, "Owner-only access denied."));
    }
    if claims.sub.is_none() {
        return Err((401, "Supabase session has no user identity."));
    }
    Ok(())
}

fn authorized(req: &Request, state: &EngineState) -> bool {
    match &state.token {
        None => false,
        Some(t) => {
            let given = req.header("x-growth-os-token").unwrap_or("");
            // Constant-time comparison (lengths may leak; contents must not).
            let (a, b) = (given.as_bytes(), t.as_bytes());
            let mut diff = (a.len() ^ b.len()) as u8;
            for i in 0..a.len().max(b.len()) {
                let x = a.get(i).copied().unwrap_or(0);
                let y = b.get(i).copied().unwrap_or(0);
                diff |= x ^ y;
            }
            diff == 0
        }
    }
}

fn handle_connection(mut stream: &mut EngineStream, state: &Arc<EngineState>) -> std::io::Result<()> {
    let req = match read_request(stream) {
        Some(r) => r,
        None => return Ok(()),
    };
    let method = req.method.as_str();
    let path = req.path.as_str();

    if !origin_allowed(&req, state) {
        return json_response(
            &mut stream,
            state,
            403,
            "Forbidden",
            &json!({ "detail": "Origin not allowed." }),
        );
    }

    if method == "OPTIONS" {
        let head = format!(
            "HTTP/1.1 204 No Content\r\n{}Connection: close\r\n\r\n",
            cors_headers(state)
        );
        stream.write_all(head.as_bytes())?;
        return stream.flush();
    }

    if !(method == "GET" && path == "/health") {
        match supabase_auth_config() {
            Err(()) => return json_response(&mut stream, state, 503, "Service Unavailable", &json!({
                "detail": "Supabase URL and owner ID must be configured together for Supabase authentication."
            })),
            Ok(Some(config)) => {
                if let Err((code, detail)) = verify_supabase_aal2(&req, &config) {
                let reason = if code == 403 { "Forbidden" } else { "Unauthorized" };
                return json_response(&mut stream, state, code, reason, &json!({ "detail": detail }));
                }
            }
            Ok(None) => {
                if state.token.is_none() {
                    return json_response(&mut stream, state, 503, "Service Unavailable", &json!({
                        "detail": "Configure Supabase authentication or XGROWTH_API_TOKEN before serving protected routes."
                    }));
                }
                if !authorized(&req, state) {
                    return json_response(&mut stream, state, 401, "Unauthorized", &json!({
                        "detail": "Missing or invalid X-Growth-OS-Token header."
                    }));
                }
            }
        }
    }

    match (method, path) {
        ("GET", "/health") => json_response(&mut stream, state, 200, "OK", &json!({
            "status": "ok",
            "engine": "rust",
            "version": VERSION,
            "data_source": "demo",
            "x_api_configured": crate::xapi::is_configured(),
            "ai_configured": crate::ai::is_configured(),
            "agents": 40,
            "time": now_iso(),
        })),
        ("GET", "/") => json_response(&mut stream, state, 200, "OK", &json!({
            "app": "X GROWTH OS (Rust engine)",
            "engine": "rust",
            "version": VERSION,
            "routes": ["/health", "/trends", "/competitors", "/runs", "/drafts",
                        "POST /runs/initiate (SSE)", "POST /runs/cancel",
                        "POST /engine/run", "POST /engine/score", "POST /engine/generate", "POST /engine/transform",
                        "GET /agents", "POST /agents/run (SSE)", "POST /agents/cancel|pause|resume",
                        "GET /agents/jobs", "GET /approvals", "POST /approvals/decide",
                        "GET /integrations", "GET /usage", "GET /news",
                        "GET /backup", "POST /backup/import"],
        })),
        ("GET", "/trends") => {
            if crate::xapi::is_configured() {
                match crate::xapi::fetch_trends(&state.ledger, None) {
                    Ok(items) => json_response(&mut stream, state, 200, "OK", &json!({
                        "source": "x-api-live (official /2/trends/by/woeid)",
                        "provenance": "ESTIMATED ANALYSIS",
                        "live": true,
                        "count": items.len(),
                        "items": serde_json::to_value(&items).unwrap_or(Value::Null),
                    })),
                    Err(e) => json_response(&mut stream, state, 200, "OK", &json!({
                        "source": "rust-demo-adapter (live fetch unavailable)",
                        "provenance": "DEMO DATA",
                        "live": false,
                        "fallback_reason": e,
                        "items": serde_json::to_value(demo_trends()).unwrap_or(Value::Null),
                    })),
                }
            } else {
                json_response(&mut stream, state, 200, "OK", &json!({
                    "source": "rust-demo-adapter",
                    "provenance": "DEMO DATA",
                    "live": false,
                    "items": serde_json::to_value(demo_trends()).unwrap_or(Value::Null),
                }))
            }
        }
        ("GET", "/competitors") => json_response(&mut stream, state, 200, "OK", &json!({
            "source": "rust-demo-adapter",
            "provenance": "DEMO DATA",
            "items": serde_json::to_value(demo_competitors()).unwrap_or(Value::Null),
        })),
        ("GET", "/account/metrics") => json_response(&mut stream, state, 200, "OK", &json!({
            "available": false,
            "reason": "X API not configured (DATA_SOURCE=demo). Metrics are never fabricated.",
        })),
        ("GET", "/integrations") => {
            let (daily, monthly) = state.ledger.caps();
            let ai_cfg = crate::ai::config_from_env();
            json_response(&mut stream, state, 200, "OK", &json!({
                "xApi": {"configured": crate::xapi::is_configured(), "source": "official X API v2 (api.x.com)", "tokenEnv": "X_BEARER_TOKEN"},
                "rss": {"configured": crate::rss::feeds_explicitly_configured(), "effectiveFeeds": crate::rss::effective_feeds().len(), "env": "XGROWTH_RSS_FEEDS"},
                "ai": {"configured": ai_cfg.is_some(), "model": ai_cfg.as_ref().map(|c| c.model.clone()), "env": "AI_API_KEY"},
                "caps": {"dailySpendUsd": daily, "monthlySpendUsd": monthly},
                "note": "Configuration booleans only — no secret values are ever returned.",
            }))
        }
        ("GET", "/schedule") => {
            let st = crate::schedule::schedule_status();
            json_response(&mut stream, state, 200, "OK", &json!({
                "supported": st.supported,
                "registered": st.registered,
                "taskName": st.task_name,
                "nextRunAt": st.next_run,
                "detail": st.detail,
                "note": "Scheduling is managed from the engine CLI on the host machine (engine schedule --daily HH:MM). Scheduled runs only write a JSON snapshot — publishing is always manual.",
            }))
        }
        ("GET", "/usage") => {
            let summary = state.ledger.summary();
            json_response(&mut stream, state, 200, "OK", &serde_json::to_value(&summary).unwrap_or(Value::Null))
        }
        ("GET", "/news") => {
            let limit: usize = req.query.as_deref()
                .and_then(|q| q.split('&').find_map(|kv| kv.strip_prefix("limit=")))
                .and_then(|v| v.parse().ok()).unwrap_or(20).clamp(1, 50);
            match crate::rss::fetch_news(&state.ledger, None, limit) {
                Ok(items) => json_response(&mut stream, state, 200, "OK", &json!({
                    "source": "rss-live", "provenance": "VERIFIED DATA", "count": items.len(),
                    "items": serde_json::to_value(&items).unwrap_or(Value::Null),
                })),
                Err(e) => json_response(&mut stream, state, 502, "Bad Gateway", &json!({"error": e})),
            }
        }
        ("GET", "/runs") => {
            let runs = lock_recover(&state.runs);
            json_response(&mut stream, state, 200, "OK", &serde_json::to_value(&*runs).unwrap_or(Value::Null))
        }
        ("GET", "/drafts") => {
            let drafts = lock_recover(&state.drafts);
            json_response(&mut stream, state, 200, "OK", &serde_json::to_value(&*drafts).unwrap_or(Value::Null))
        }
        ("POST", "/runs/cancel") => {
            state.cancel.cancel();
            json_response(&mut stream, state, 200, "OK", &json!({"cancelled": true}))
        }
        ("POST", "/runs/initiate") => handle_sse_run(&mut stream, state, &req),
        ("POST", "/engine/run") => handle_sync_run(&mut stream, state, &req),
        ("POST", "/engine/score") => handle_score(&mut stream, state, &req),
        ("POST", "/engine/generate") => handle_generate(&mut stream, state, &req),
        ("POST", "/engine/transform") => handle_transform(&mut stream, state, &req),
        ("GET", "/agents") => json_response(&mut stream, state, 200, "OK", &json!({
            "count": 40,
            "agents": serde_json::to_value(agent_registry()).unwrap_or(Value::Null),
        })),
        ("POST", "/agents/run") => handle_sse_agents(&mut stream, state, &req),
        ("POST", "/agents/cancel") => {
            state.agent_cancel.cancel();
            json_response(&mut stream, state, 200, "OK", &json!({"cancelled": true}))
        }
        ("POST", "/agents/pause") => {
            state.agent_paused.store(true, Ordering::SeqCst);
            json_response(&mut stream, state, 200, "OK", &json!({"paused": true}))
        }
        ("POST", "/agents/resume") => {
            state.agent_paused.store(false, Ordering::SeqCst);
            json_response(&mut stream, state, 200, "OK", &json!({"paused": false}))
        }
        ("GET", "/agents/jobs") => {
            let jobs = lock_recover(&state.jobs);
            json_response(&mut stream, state, 200, "OK", &serde_json::to_value(&*jobs).unwrap_or(Value::Null))
        }
        ("GET", "/approvals") => {
            let approvals = lock_recover(&state.approvals);
            json_response(&mut stream, state, 200, "OK", &serde_json::to_value(&*approvals).unwrap_or(Value::Null))
        }
        ("POST", "/approvals/decide") => handle_decide(&mut stream, state, &req),
        ("GET", "/backup") => {
            let runs = lock_recover(&state.runs).clone();
            let drafts = lock_recover(&state.drafts).clone();
            let jobs = lock_recover(&state.jobs).clone();
            let approvals = lock_recover(&state.approvals).clone();
            let value = backup_value(&runs, &drafts, &jobs, &approvals, &state.ledger.summary());
            json_response(&mut stream, state, 200, "OK", &value)
        }
        ("POST", "/backup/import") => handle_backup_import(&mut stream, state, &req),
        _ => json_response(&mut stream, state, 404, "Not Found", &json!({"detail": "Route not found."})),
    }
}

fn parse_input(req: &Request) -> PipelineInput {
    serde_json::from_value(req.body_json()).unwrap_or_default()
}

fn store_output(state: &EngineState, run: &ResearchRun, drafts: &[Draft]) {
    if let Ok(mut runs) = state.runs.lock() {
        runs.insert(0, run.clone());
    }
    if let Ok(mut store) = state.drafts.lock() {
        let mut all: Vec<Draft> = drafts.to_vec();
        all.extend(store.drain(..));
        *store = all;
    }
    // Optional durable append (JSONL), enabled with XGROWTH_RUNS_FILE.
    if let Ok(path) = std::env::var("XGROWTH_RUNS_FILE") {
        if let Ok(mut v) = serde_json::to_value(run) {
            v["drafts"] = serde_json::to_value(drafts).unwrap_or(Value::Null);
            if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&path) {
                let _ = writeln!(f, "{v}");
            }
        }
    }
}

fn handle_sync_run(stream: &mut EngineStream, state: &Arc<EngineState>, req: &Request) -> std::io::Result<()> {
    let _guard = match RunGuard::try_acquire(&state.running) {
        Some(g) => g,
        None => {
            return json_response(stream, state, 409, "Conflict", &json!({
                "detail": "A pipeline run is already in progress (duplicate-run protection)."
            }))
        }
    };
    let input = parse_input(req);
    let out = run_pipeline(&input, &state.cancel, &mut |_| {});
    store_output(state, &out.run, &out.drafts);
    json_response(stream, state, 200, "OK", &serde_json::to_value(&out).unwrap_or(Value::Null))
}

fn write_chunk(stream: &mut EngineStream, data: &[u8]) -> bool {
    let head = format!("{:x}\r\n", data.len());
    stream.write_all(head.as_bytes()).is_ok()
        && stream.write_all(data).is_ok()
        && stream.write_all(b"\r\n").is_ok()
        && stream.flush().is_ok()
}

fn handle_sse_run(stream: &mut EngineStream, state: &Arc<EngineState>, req: &Request) -> std::io::Result<()> {
    let _guard = match RunGuard::try_acquire(&state.running) {
        Some(g) => g,
        None => {
            return json_response(stream, state, 409, "Conflict", &json!({
                "detail": "A pipeline run is already in progress (duplicate-run protection)."
            }))
        }
    };
    let head = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream; charset=utf-8\r\nCache-Control: no-cache\r\n{}Transfer-Encoding: chunked\r\nConnection: close\r\n\r\n",
        cors_headers(state)
    );
    if stream.write_all(head.as_bytes()).is_err() {
        return Ok(());
    }
    let input = parse_input(req);
    let mut send_ok = true;
    // The event closure streams each pipeline event to the socket as it
    // happens; if the client disconnects, we cancel the run cooperatively.
    let out = run_pipeline(&input, &state.cancel, &mut |event| {
        if !send_ok {
            state.cancel.cancel();
            return;
        }
        let payload: Value = match &event {
            PipelineEvent::StageStarted(s) => json!({"type": "stage", "phase": "started", "stage": s}),
            PipelineEvent::StageFinished(s) => json!({"type": "stage", "phase": "finished", "stage": s}),
            PipelineEvent::DraftsGenerated(d) => json!({"type": "drafts", "drafts": d}),
            PipelineEvent::Completed(o) => json!({"type": "complete", "output": &**o}),
        };
        let line = format!("data: {}\n\n", payload);
        send_ok = write_chunk(stream, line.as_bytes());
    });
    store_output(state, &out.run, &out.drafts);
    let _ = write_chunk(stream, b"0\r\n\r\n");
    stream.flush()
}

fn handle_sse_agents(stream: &mut EngineStream, state: &Arc<EngineState>, req: &Request) -> std::io::Result<()> {
    // Shared duplicate-run guard with the 10-stage pipeline.
    let _guard = match RunGuard::try_acquire(&state.running) {
        Some(g) => g,
        None => {
            return json_response(stream, state, 409, "Conflict", &json!({
                "detail": "A run is already in progress (duplicate-run protection)."
            }))
        }
    };
    let head = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream; charset=utf-8\r\nCache-Control: no-cache\r\n{}Transfer-Encoding: chunked\r\nConnection: close\r\n\r\n",
        cors_headers(state)
    );
    if stream.write_all(head.as_bytes()).is_err() {
        return Ok(());
    }
    state.agent_cancel.reset();
    state.agent_paused.store(false, Ordering::SeqCst);
    let input: AgentRunInput = serde_json::from_value(req.body_json()).unwrap_or_default();
    if let (Some(d), Some(m)) = (input.daily_spend_limit_usd, input.monthly_spend_limit_usd) {
        state.ledger.tighten_caps(d, m);
    } else if let Some(d) = input.daily_spend_limit_usd {
        state.ledger.tighten_caps(d, 0.0);
    } else if let Some(m) = input.monthly_spend_limit_usd {
        state.ledger.tighten_caps(0.0, m);
    }
    let mut send_ok = true;
    let job = run_agents(&input, &state.agent_cancel, &state.agent_paused, &state.ledger, &mut |event| {
        if !send_ok {
            state.agent_cancel.cancel();
            return;
        }
        let payload: Value = match &event {
            AgentEvent::Started(a) => json!({"type": "agent_started", "agent": a}),
            AgentEvent::Finished(r) => json!({"type": "agent_finished", "result": &**r}),
            AgentEvent::Completed(j) => json!({"type": "job_complete", "job": &**j}),
        };
        let line = format!("data: {}\n\n", payload);
        send_ok = write_chunk(stream, line.as_bytes());
    });
    // Persist job + pending approvals + drafts in the in-memory store.
    {
        let new_approvals: Vec<Approval> = job.approvals.clone();
        {
            let mut store = lock_recover(&state.approvals);
            let mut all = new_approvals;
            all.extend(store.drain(..));
            *store = all;
        }
        {
            let mut jobs = lock_recover(&state.jobs);
            jobs.insert(0, job.clone());
            jobs.truncate(20);
        }
        {
            let mut store = lock_recover(&state.drafts);
            let mut all: Vec<Draft> = job.drafts.clone();
            all.extend(store.drain(..));
            *store = all;
        }
    }
    let _ = write_chunk(stream, b"0\r\n\r\n");
    stream.flush()
}

fn handle_decide(stream: &mut EngineStream, state: &Arc<EngineState>, req: &Request) -> std::io::Result<()> {
    let body = req.body_json();
    let id = body.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let decision = body.get("decision").and_then(|v| v.as_str()).unwrap_or("").to_string();
    if id.is_empty() || !matches!(decision.as_str(), "approve" | "reject") {
        return json_response(stream, state, 400, "Bad Request", &json!({"detail": "Expected { id, decision: approve|reject }."}));
    }
    let mut approvals = lock_recover(&state.approvals);
    match approvals.iter_mut().find(|a| a.id == id) {
        Some(ap) => {
            if ap.status != "pending" {
                return json_response(stream, state, 409, "Conflict", &json!({"detail": "This approval was already decided.", "approval": ap}));
            }
            ap.status = if decision == "approve" { "approved".to_string() } else { "rejected".to_string() };
            ap.decided_at = Some(now_iso());
            let out = ap.clone();
            drop(approvals);
            json_response(stream, state, 200, "OK", &json!({"approval": out, "note": "Approval recorded. Nothing is sent automatically — the owner sends approved items manually."}))
        }
        None => json_response(stream, state, 404, "Not Found", &json!({"detail": "Approval not found."})),
    }
}

/// Merge incoming records ahead of existing ones, de-duplicated by id
/// (incoming copy wins for the same id). Used by backup import.
pub fn merge_new_first<T: Clone>(existing: Vec<T>, incoming: Vec<T>, id_of: impl Fn(&T) -> String) -> Vec<T> {
    let mut have = std::collections::HashSet::new();
    let mut out: Vec<T> = Vec::new();
    for item in incoming {
        if have.insert(id_of(&item)) {
            out.push(item);
        }
    }
    for item in existing {
        if !have.contains(&id_of(&item)) {
            out.push(item);
        }
    }
    out
}

/// Engine snapshot for backup/restore (Phase 6). Contains operational data
/// only — the engine holds no passwords or session tokens to leak, and the
/// API/AI credentials live in env vars outside this snapshot.
pub fn backup_value(
    runs: &[ResearchRun],
    drafts: &[Draft],
    jobs: &[AgentJob],
    approvals: &[Approval],
    usage: &UsageSummary,
) -> Value {
    json!({
        "app": "x-growth-os",
        "schemaVersion": 2,
        "kind": "engine-snapshot",
        "exportedAt": now_iso(),
        "engine": "rust",
        "counts": {"runs": runs.len(), "drafts": drafts.len(), "agentJobs": jobs.len(), "approvals": approvals.len()},
        "runs": runs,
        "drafts": drafts,
        "agentJobs": jobs,
        "approvals": approvals,
        "usage": usage,
    })
}

fn parsed_field<T>(body: &Value, key: &str) -> Result<Option<Vec<T>>, String>
where
    T: serde::de::DeserializeOwned,
{
    match body.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(v) => serde_json::from_value(v.clone())
            .map(Some)
            .map_err(|e| format!("Field '{key}' is invalid: {e}")),
    }
}

/// Runs accepted by backup import: engine snapshots carry `runs` (array);
/// pipeline CLI output (e.g. from a scheduled run) carries a singular
/// `run` object plus a `drafts` array — both shapes import cleanly.
fn parse_import_runs(body: &Value) -> Result<Vec<ResearchRun>, String> {
    let mut runs = parsed_field::<ResearchRun>(body, "runs")?.unwrap_or_default();
    if runs.is_empty() {
        if let Some(run) = body.get("run").filter(|v| !v.is_null()) {
            let r: ResearchRun = serde_json::from_value(run.clone())
                .map_err(|e| format!("Field 'run' is invalid: {e}"))?;
            runs.push(r);
        }
    }
    Ok(runs)
}

fn handle_backup_import(stream: &mut EngineStream, state: &Arc<EngineState>, req: &Request) -> std::io::Result<()> {
    if RunGuard::is_running(&state.running) {
        return json_response(stream, state, 409, "Conflict", &json!({
            "detail": "A run is in progress — wait for it to finish before importing a backup."
        }));
    }
    if !req.body.is_empty() && serde_json::from_slice::<Value>(&req.body).is_err() {
        return json_response(stream, state, 400, "Bad Request", &json!({"detail": "Request body is not valid JSON."}));
    }
    let body = req.body_json();
    let parse_all = |label: &str| -> Result<Vec<Value>, (u16, String)> {
        match body.get(label) {
            None | Some(Value::Null) => Ok(Vec::new()),
            Some(Value::Array(a)) => Ok(a.clone()),
            Some(_) => Err((400, format!("Field '{label}' must be an array."))),
        }
    };
    for label in ["runs", "drafts", "agentJobs", "approvals"] {
        if let Err((code, msg)) = parse_all(label) {
            return json_response(stream, state, code, "Bad Request", &json!({"detail": msg}));
        }
    }
    let runs_in: Vec<ResearchRun> = match parse_import_runs(&body) {
        Ok(v) => v,
        Err(e) => return json_response(stream, state, 400, "Bad Request", &json!({"detail": e})),
    };
    let drafts_in: Vec<Draft> = match parsed_field(&body, "drafts") {
        Ok(v) => v.unwrap_or_default(),
        Err(e) => return json_response(stream, state, 400, "Bad Request", &json!({"detail": e})),
    };
    let jobs_in: Vec<AgentJob> = match parsed_field(&body, "agentJobs") {
        Ok(v) => v.unwrap_or_default(),
        Err(e) => return json_response(stream, state, 400, "Bad Request", &json!({"detail": e})),
    };
    let approvals_in: Vec<Approval> = match parsed_field(&body, "approvals") {
        Ok(v) => v.unwrap_or_default(),
        Err(e) => return json_response(stream, state, 400, "Bad Request", &json!({"detail": e})),
    };
    let (mut runs, mut drafts, mut jobs, mut approvals) = (
        lock_recover(&state.runs),
        lock_recover(&state.drafts),
        lock_recover(&state.jobs),
        lock_recover(&state.approvals),
    );
    *runs = merge_new_first(std::mem::take(&mut *runs), runs_in, |r| r.id.clone());
    *drafts = merge_new_first(std::mem::take(&mut *drafts), drafts_in, |d| d.id.clone());
    *jobs = merge_new_first(std::mem::take(&mut *jobs), jobs_in, |j| j.id.clone());
    jobs.truncate(20);
    *approvals = merge_new_first(std::mem::take(&mut *approvals), approvals_in, |a| a.id.clone());
    json_response(stream, state, 200, "OK", &json!({
        "imported": true,
        "counts": {"runs": runs.len(), "drafts": drafts.len(), "agentJobs": jobs.len(), "approvals": approvals.len()},
        "note": "Backup records merged into the engine store (de-duplicated by id).",
    }))
}

fn handle_score(stream: &mut EngineStream, state: &Arc<EngineState>, req: &Request) -> std::io::Result<()> {
    let body = req.body_json();
    let trend: crate::types::Trend = match serde_json::from_value(body["trend"].clone()) {
        Ok(t) => t,
        Err(e) => {
            return json_response(stream, state, 400, "Bad Request", &json!({"detail": format!("Invalid trend: {e}")}))
        }
    };
    let weights: Weights = serde_json::from_value(body["weights"].clone()).unwrap_or_default();
    let brand: Vec<String> = serde_json::from_value(body["brandKeywords"].clone()).unwrap_or_default();
    let refs: Vec<&str> = brand.iter().map(|s| s.as_str()).collect();
    let score = score_trend(&trend, &weights, &refs);
    json_response(stream, state, 200, "OK", &serde_json::to_value(score).unwrap_or(Value::Null))
}

fn handle_generate(stream: &mut EngineStream, state: &Arc<EngineState>, req: &Request) -> std::io::Result<()> {
    let body = req.body_json();
    let trends: Vec<crate::types::Trend> =
        serde_json::from_value(body["trends"].clone()).unwrap_or_else(|_| demo_trends());
    let voice: crate::types::VoiceConfig =
        serde_json::from_value(body["voice"].clone()).unwrap_or_default();
    let weights: Weights = serde_json::from_value(body["weights"].clone()).unwrap_or_default();
    let count = body["count"].as_u64().unwrap_or(8) as usize;
    let run_id = body["runId"].as_str();
    let drafts = generate_drafts(&trends, &voice, &weights, count, run_id);
    json_response(stream, state, 200, "OK", &json!({"drafts": drafts}))
}

fn handle_transform(stream: &mut EngineStream, state: &Arc<EngineState>, req: &Request) -> std::io::Result<()> {
    let body = req.body_json();
    let op = body["op"].as_str().unwrap_or("");
    let text = body["text"].as_str().unwrap_or("");
    let result: Value = match op {
        "shorten" => json!({"text": shorten_draft(text)}),
        "expand" => json!({"text": expand_draft(text)}),
        "improveHook" => json!({"text": improve_hook(text)}),
        "changeTone" => json!({"text": change_tone(text, body["tone"].as_str().unwrap_or(""))}),
        "toThread" => json!({"text": to_thread(text)}),
        "charCount" => json!({"count": char_count(text)}),
        "enforceLength" => json!({"text": enforce_length(text, body["length"].as_str().unwrap_or("Standard"))}),
        _ => {
            return json_response(stream, state, 400, "Bad Request", &json!({
                "detail": format!("Unknown op '{op}'. Use shorten|expand|improveHook|changeTone|toThread|charCount|enforceLength.")
            }))
        }
    };
    json_response(stream, state, 200, "OK", &result)
}


#[cfg(test)]
mod backup_tests {
    use super::*;
    use crate::usage::UsageLedger;

    #[test]
    fn backup_value_shape_and_no_secret_keys() {
        let usage = UsageLedger::new(0.0, 0.0).summary();
        let v = backup_value(&[], &[], &[], &[], &usage);
        assert_eq!(v["kind"], "engine-snapshot");
        assert_eq!(v["schemaVersion"], 2);
        let text = v.to_string();
        assert!(!text.contains("X_BEARER_TOKEN"), "no env/token names in snapshot");
        assert!(!text.to_lowercase().contains("password"), "no credential fields in snapshot");
    }

    #[test]
    fn parse_import_runs_accepts_snapshot_and_pipeline_shapes() {
        // Engine snapshot shape: runs: [...]
        let snap = json!({"runs": [{
            "id": "run-snap", "startedAt": "2026-01-01T00:00:00Z", "status": "COMPLETED",
            "stages": [], "trendsFound": 3, "opportunities": 1, "draftsGenerated": 8,
            "summary": "s", "provenance": "DEMO DATA"
        }]});
        let parsed = parse_import_runs(&snap).expect("snapshot shape must parse");
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].id, "run-snap");

        // Pipeline CLI output shape: singular run + drafts (scheduled runs)
        let pipe = json!({
            "engine": "rust",
            "run": {
                "id": "run-sched", "startedAt": "2026-01-02T00:00:00Z", "status": "COMPLETED",
                "stages": [], "trendsFound": 5, "opportunities": 2, "draftsGenerated": 8,
                "summary": "scheduled", "provenance": "DEMO DATA"
            },
            "drafts": []
        });
        let parsed = parse_import_runs(&pipe).expect("pipeline shape must parse");
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].id, "run-sched");

        // Neither shape -> empty (not an error)
        assert!(parse_import_runs(&json!({})).expect("empty ok").is_empty());
    }

    #[test]
    fn merge_new_first_dedupes_by_id_incoming_wins() {
        let existing = vec!["a".to_string(), "b".to_string()];
        let incoming = vec!["b".to_string(), "c".to_string()];
        let merged = merge_new_first(existing, incoming, |s| s.clone());
        assert_eq!(merged, vec!["b".to_string(), "c".to_string(), "a".to_string()]);
    }
}

#[cfg(test)]
mod request_tests {
    use super::*;
    use jsonwebtoken::{encode, EncodingKey, Header};

    #[derive(serde::Serialize)]
    struct TestClaims {
        sub: String,
        aal: String,
        aud: String,
        iss: String,
        exp: usize,
    }

    fn signed_test_token(secret: &str, owner: &str, aal: &str, aud: &str, iss: &str, exp: usize) -> String {
        encode(
            &Header::new(Algorithm::HS256),
            &TestClaims { sub: owner.into(), aal: aal.into(), aud: aud.into(), iss: iss.into(), exp },
            &EncodingKey::from_secret(secret.as_bytes()),
        ).unwrap()
    }

    fn auth_request(token: Option<&str>) -> Request {
        Request {
            method: "GET".into(),
            path: "/runs".into(),
            query: None,
            headers: token.map(|value| vec![("Authorization".into(), format!("Bearer {value}"))]).unwrap_or_default(),
            body: Vec::new(),
        }
    }

    #[test]
    fn missing_supabase_production_configuration_is_rejected() {
        assert!(parse_supabase_auth_config("", "", "").is_ok_and(|config| config.is_none()));
        assert!(parse_supabase_auth_config("https://project.supabase.co", "", "secret").is_err());
        assert!(parse_supabase_auth_config("http://project.supabase.co", "owner", "secret").is_err());
    }

    #[test]
    fn supabase_auth_requires_signed_aal2_owner_and_valid_registered_claims() {
        let secret = "unit-test-secret-with-sufficient-entropy";
        let config = SupabaseAuthConfig {
            url: "https://project.supabase.co".into(),
            owner_id: "owner-1".into(),
            jwt_secret: secret.into(),
        };
        let issuer = "https://project.supabase.co/auth/v1";
        let future = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() as usize + 300;
        let valid = signed_test_token(secret, "owner-1", "aal2", "authenticated", issuer, future);
        assert!(verify_supabase_aal2(&auth_request(Some(&valid)), &config).is_ok());
        let mut uppercase_scheme = auth_request(Some(&valid));
        uppercase_scheme.headers[0].1 = format!("BEARER {valid}");
        assert!(verify_supabase_aal2(&uppercase_scheme, &config).is_ok());
        assert_eq!(verify_supabase_aal2(&auth_request(None), &config).unwrap_err().0, 401);

        let aal1 = signed_test_token(secret, "owner-1", "aal1", "authenticated", issuer, future);
        assert_eq!(verify_supabase_aal2(&auth_request(Some(&aal1)), &config).unwrap_err().0, 403);
        let expired = signed_test_token(secret, "owner-1", "aal2", "authenticated", issuer, future - 600);
        assert_eq!(verify_supabase_aal2(&auth_request(Some(&expired)), &config).unwrap_err().0, 401);
        let wrong_owner = signed_test_token(secret, "other", "aal2", "authenticated", issuer, future);
        assert_eq!(verify_supabase_aal2(&auth_request(Some(&wrong_owner)), &config).unwrap_err().0, 403);
        let wrong_aud = signed_test_token(secret, "owner-1", "aal2", "other", issuer, future);
        assert_eq!(verify_supabase_aal2(&auth_request(Some(&wrong_aud)), &config).unwrap_err().0, 401);
        let wrong_issuer = signed_test_token(secret, "owner-1", "aal2", "authenticated", "https://attacker.example/auth/v1", future);
        assert_eq!(verify_supabase_aal2(&auth_request(Some(&wrong_issuer)), &config).unwrap_err().0, 401);
        let bad_signature = signed_test_token("different-secret", "owner-1", "aal2", "authenticated", issuer, future);
        assert_eq!(verify_supabase_aal2(&auth_request(Some(&bad_signature)), &config).unwrap_err().0, 401);
    }

    fn loopback_pair() -> (TcpStream, TcpStream) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let client = TcpStream::connect(addr).unwrap();
        let (server, _) = listener.accept().unwrap();
        (client, server)
    }

    #[test]
    fn read_request_rejects_oversized_body_without_reading_it() {
        let (mut client, server) = loopback_pair();
        client
            .write_all(b"POST /backup/import HTTP/1.1\r\nContent-Length: 999999999\r\n\r\n")
            .unwrap();
        // No body is ever sent: with the cap, read_request must refuse
        // immediately instead of blocking for (or buffering) the body.
        let mut server = EngineStream::Plain(server);
        assert!(read_request(&mut server).is_none());
    }

    #[test]
    fn read_request_parses_small_body() {
        let (mut client, server) = loopback_pair();
        client
            .write_all(b"POST /x HTTP/1.1\r\nContent-Length: 5\r\n\r\nhello")
            .unwrap();
        let mut server = EngineStream::Plain(server);
        let req = read_request(&mut server).expect("valid request must parse");
        assert_eq!(req.body, b"hello");
    }

    #[test]
    fn browser_origin_must_match_configured_cors_origin() {
        let state = EngineState::new(None, "http://localhost:5173".into());
        let request = |origin: Option<&str>| Request {
            method: "GET".into(),
            path: "/runs".into(),
            query: None,
            headers: origin
                .map(|value| vec![("Origin".into(), value.into())])
                .unwrap_or_default(),
            body: Vec::new(),
        };

        assert!(origin_allowed(&request(None), &state));
        assert!(origin_allowed(&request(Some("http://localhost:5173")), &state));
        assert!(!origin_allowed(&request(Some("https://attacker.example")), &state));
    }

    #[test]
    fn request_rate_limiter_blocks_over_limit_and_expires_old_requests() {
        let start = Instant::now();
        let mut limiter = RequestRateLimiter::default();
        for i in 0..MAX_REQUESTS_PER_MINUTE {
            assert!(limiter.allow_at(start + Duration::from_millis(i as u64)));
        }
        assert!(!limiter.allow_at(start + Duration::from_secs(1)));
        assert!(limiter.allow_at(start + REQUEST_RATE_WINDOW));
    }

    #[test]
    fn tls_config_rejects_missing_certificate_and_key_files() {
        let missing = std::env::temp_dir().join("x-growth-os-missing-cert.pem");
        let missing_key = std::env::temp_dir().join("x-growth-os-missing-key.pem");
        assert!(load_tls_config(
            missing.to_str().unwrap(),
            missing_key.to_str().unwrap()
        )
        .is_err());
    }

    #[test]
    fn tls_config_rejects_invalid_pem_content() {
        let dir = std::env::temp_dir();
        let cert = dir.join("x-growth-os-invalid-cert.pem");
        let key = dir.join("x-growth-os-invalid-key.pem");
        std::fs::write(&cert, b"not a certificate").unwrap();
        std::fs::write(&key, b"not a private key").unwrap();
        assert!(load_tls_config(cert.to_str().unwrap(), key.to_str().unwrap()).is_err());
        let _ = std::fs::remove_file(cert);
        let _ = std::fs::remove_file(key);
    }
}
