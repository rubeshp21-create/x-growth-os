"""
X GROWTH OS — Backend (LEGACY — superseded by the Rust automation engine in /engine; kept for reference. The Overview workflow now runs in Rust: cd engine && cargo run --release -- serve)

Modular monolith: FastAPI + Pydantic + SQLite (stdlib sqlite3, no ORM needed).
Responsibilities:
  - Serve intelligence data (demo adapter today, X API adapter when configured)
  - Persist research runs, drafts, competitors, settings
  - Hold secrets server-side via environment variables ONLY (never in frontend)

Run:
    cd backend && pip install -r requirements.txt && uvicorn main:app --reload --port 8000
Secrets: copy .env.example -> .env and fill locally. .env is gitignored.
Local tokenless use requires XGROWTH_ALLOW_TOKENLESS_LOOPBACK=1; proxy or
remote deployments must set XGROWTH_API_TOKEN.
"""
from __future__ import annotations

import hmac
import ipaddress
import json
import os
import sqlite3
import time
import uuid
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
import jwt

try:  # optional .env loading without requiring python-dotenv
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).with_name(".env"))
except Exception:
    pass

APP_VERSION = "1.0.0"
DB_PATH = Path(os.environ.get("XGROWTH_DB", Path(__file__).with_name("x_growth_os.db")))
DATA_SOURCE = os.environ.get("DATA_SOURCE", "demo")  # demo | x_api
API_TOKEN = os.environ.get("XGROWTH_API_TOKEN", "")  # required only when backend is remotely exposed
RATE_LIMIT_PER_MIN = int(os.environ.get("RATE_LIMIT_PER_MIN", "120"))

app = FastAPI(title="X GROWTH OS", version=APP_VERSION)
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(","),
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Content-Type", "Authorization", "X-Growth-OS-Token"],
)

# ---------------- storage ----------------

def db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db() -> None:
    with closing(db()) as c, c:
        c.executescript(
            """
            CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, created_at TEXT, payload TEXT);
            CREATE TABLE IF NOT EXISTS drafts (id TEXT PRIMARY KEY, created_at TEXT, payload TEXT);
            CREATE TABLE IF NOT EXISTS competitors (id TEXT PRIMARY KEY, created_at TEXT, payload TEXT);
            CREATE TABLE IF NOT EXISTS settings (id TEXT PRIMARY KEY, payload TEXT);
            CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);
            """
        )

init_db()

def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()

def put(table: str, _id: str, payload: Any) -> None:
    with closing(db()) as c, c:
        c.execute(f"INSERT OR REPLACE INTO {table} (id, created_at, payload) VALUES (?, ?, ?)",
                  (_id, now_iso(), json.dumps(payload)))

def get_all(table: str) -> list[Any]:
    with closing(db()) as c:
        rows = c.execute(f"SELECT payload FROM {table} ORDER BY created_at DESC").fetchall()
    return [json.loads(r["payload"]) for r in rows]

def delete_row(table: str, _id: str) -> bool:
    with closing(db()) as c, c:
        n = c.execute(f"DELETE FROM {table} WHERE id = ?", (_id,)).rowcount
    return n > 0

def is_loopback_host(host: str) -> bool:
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        return False
    return address.is_loopback or (
        isinstance(address, ipaddress.IPv6Address)
        and address.ipv4_mapped is not None
        and address.ipv4_mapped.is_loopback
    )

# ---------------- security: optional token + simple rate limit ----------------

def verify_supabase_aal2(request: Request) -> None:
    """Verify a Supabase access token and its signed AAL claim server-side."""
    supabase_url = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
    owner_id = os.environ.get("SUPABASE_OWNER_ID", "").strip()
    if not supabase_url or not owner_id:
        raise HTTPException(status_code=503, detail="Supabase URL and owner ID must be configured.")
    authorization = request.headers.get("authorization", "")
    if not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Supabase bearer token required.")
    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Supabase bearer token required.")
    try:
        jwt_secret = os.environ.get("SUPABASE_JWT_SECRET", "").strip()
        issuer = f"{supabase_url}/auth/v1"
        if jwt_secret:
            claims = jwt.decode(
                token,
                jwt_secret,
                algorithms=["HS256"],
                audience="authenticated",
                issuer=issuer,
                options={"require": ["exp", "sub", "aud", "iss", "aal"]},
            )
        else:
            jwks_client = jwt.PyJWKClient(f"{supabase_url}/auth/v1/.well-known/jwks.json")
            signing_key = jwks_client.get_signing_key_from_jwt(token)
            if signing_key.algorithm_name not in {"ES256", "RS256"}:
                raise jwt.InvalidTokenError("Unsupported signing key type.")
            claims = jwt.decode(
                token,
                signing_key.key,
                algorithms=["ES256", "RS256"],
                audience="authenticated",
                issuer=issuer,
                options={"require": ["exp", "sub", "aud", "iss", "aal"]},
            )
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Session expired.")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid Supabase session.")
    except Exception:
        raise HTTPException(status_code=401, detail="Could not verify Supabase session.")

    if claims.get("aal") != "aal2":
        raise HTTPException(status_code=403, detail="AAL2 MFA verification required.")
    subject = claims.get("sub")
    if subject != owner_id:
        raise HTTPException(status_code=403, detail="Owner-only access denied.")
    if not subject:
        raise HTTPException(status_code=401, detail="Supabase session has no user identity.")

_rate: dict[str, list[float]] = {}

@app.middleware("http")
async def rate_limit(request: Request, call_next):
    if request.url.path in ("/health", "/"):
        return await call_next(request)
    ip = request.client.host if request.client else "unknown"
    hits = [t for t in _rate.get(ip, []) if time.time() - t < 60]
    if len(hits) >= RATE_LIMIT_PER_MIN:
        return JSONResponseLike(429, {"detail": "Rate limit exceeded. Slow down and retry."})
    hits.append(time.time())
    _rate[ip] = hits
    return await call_next(request)

class JSONResponseLike:
    """Tiny helper to avoid importing starlette specifics everywhere."""
    def __init__(self, status: int, body: dict):
        from fastapi.responses import JSONResponse
        self._r = JSONResponse(status_code=status, content=body)
    async def __call__(self, scope, receive, send):  # pragma: no cover
        await self._r(scope, receive, send)

def require_auth(
    request: Request,
):
    """Require a signed Supabase AAL2 session for protected API routes."""
    verify_supabase_aal2(request)


def require_token(request: Request, x_growth_os_token: str | None = Header(default=None)) -> None:
    """If XGROWTH_API_TOKEN is set, every non-health request must present it.

    Reverse-proxy mode requires a configured token. Tokenless mode is restricted
    to an explicitly enabled direct-loopback deployment.
    """
    proxy_mode = os.environ.get("XGROWTH_PROXY_MODE", "").strip().lower() in {"1", "true", "yes", "on"}
    require_tls = os.environ.get("XGROWTH_REQUIRE_TLS", "").strip().lower() in {"1", "true", "yes", "on"}
    if proxy_mode and not require_tls:
        raise HTTPException(status_code=401, detail="Set XGROWTH_REQUIRE_TLS=1 for proxy mode.")
    if API_TOKEN:
        if not x_growth_os_token or not hmac.compare_digest(x_growth_os_token, API_TOKEN):
            raise HTTPException(status_code=401, detail="Missing or invalid X-Growth-OS-Token.")
        if require_tls and getattr(request, "url", None) is not None and request.url.scheme != "https":
            raise HTTPException(status_code=401, detail="HTTPS is required for this deployment.")
        return
    if proxy_mode:
        raise HTTPException(status_code=401, detail="Configure XGROWTH_API_TOKEN for proxy mode.")
    headers = getattr(request, "headers", {})
    malformed_proxy_headers = any(
        name.lower() == "forwarded"
        or name.lower().startswith("x-forwarded-")
        or name.lower() in {
            "x-real-ip",
            "x-client-ip",
            "cf-connecting-ip",
            "true-client-ip",
            "x-envoy-external-address",
        }
        for name in headers
    )
    if malformed_proxy_headers:
        raise HTTPException(status_code=401, detail="Configure XGROWTH_API_TOKEN when using a proxy.")
    configured_bind_host = os.environ.get("XGROWTH_BIND_HOST", os.environ.get("HOST", "")).strip()
    if configured_bind_host and not is_loopback_host(configured_bind_host):
        raise HTTPException(status_code=401, detail="Configure XGROWTH_API_TOKEN for non-loopback access.")
    host = request.client.host if request.client else ""
    if not is_loopback_host(host):
        raise HTTPException(status_code=401, detail="Configure XGROWTH_API_TOKEN for non-loopback access.")
    explicit_loopback = os.environ.get("XGROWTH_ALLOW_TOKENLESS_LOOPBACK", "").strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }
    if not explicit_loopback:
        raise HTTPException(status_code=401, detail="Configure XGROWTH_API_TOKEN or explicitly enable tokenless loopback mode.")

# ---------------- models ----------------

class RunIn(BaseModel):
    status: str = "COMPLETED"
    stages: list[dict[str, Any]] = Field(default_factory=list)
    summary: str = ""
    provenance: str = "DEMO DATA"

class DraftIn(BaseModel):
    text: str
    format: str = "Short Post"
    status: str = "draft"
    score: dict[str, Any] = Field(default_factory=dict)
    trendTopic: str | None = None
    sourceUrl: str | None = None

class CompetitorIn(BaseModel):
    handle: str
    name: str | None = None
    url: str | None = None
    niche: str = "General"

# ---------------- data-source adapters ----------------

class DemoAdapter:
    """Clearly-labeled demo data. Replaced by XApiAdapter when DATA_SOURCE=x_api."""
    name = "demo"
    def trends(self) -> list[dict[str, Any]]:
        return [{"topic": "Demo adapter active — configure X API for live trends",
                 "provenance": "DEMO DATA", "source": "backend-demo-adapter"}]
    def account_metrics(self) -> dict[str, Any]:
        return {"available": False, "reason": "X API not configured (DATA_SOURCE=demo)"}

class XApiAdapter:
    """Skeleton for the real X API integration.

    IMPLEMENTATION NOTES (deliberately not faked):
    - Auth: OAuth 2.0 user context for account endpoints; app-only bearer for
      public search where the plan allows. Tokens come from env vars only.
    - Respect plan rate limits: cache aggressively, incremental sync by
      since_id / pagination cursors, honor 429 reset headers with backoff.
    - Never return fabricated analytics: missing fields stay null and the
      frontend renders them as UNAVAILABLE.
    """
    name = "x_api"
    def __init__(self) -> None:
        self.bearer = os.environ.get("X_BEARER_TOKEN", "")
    def trends(self) -> list[dict[str, Any]]:
        if not self.bearer:
            raise HTTPException(503, "X_BEARER_TOKEN not configured on the backend.")
        raise HTTPException(501, "XApiAdapter.trends: implement against your plan's endpoints (see README).")
    def account_metrics(self) -> dict[str, Any]:
        raise HTTPException(501, "XApiAdapter.account_metrics: implement with authorized user context (see README).")

def adapter():
    return XApiAdapter() if DATA_SOURCE == "x_api" else DemoAdapter()

# ---------------- routes ----------------

@app.get("/")
def root() -> dict[str, Any]:
    return {"app": "X GROWTH OS", "version": APP_VERSION, "data_source": DATA_SOURCE,
            "auth_required": True, "docs": "/docs"}

@app.get("/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "version": APP_VERSION, "data_source": DATA_SOURCE,
            "x_api_configured": bool(os.environ.get("X_BEARER_TOKEN")), "time": now_iso()}

@app.get("/trends", dependencies=[Depends(require_auth)])
def trends() -> dict[str, Any]:
    return {"source": adapter().name, "provenance": "DEMO DATA" if DATA_SOURCE == "demo" else "VERIFIED DATA",
            "items": adapter().trends()}

@app.get("/account/metrics", dependencies=[Depends(require_auth)])
def account_metrics() -> dict[str, Any]:
    return adapter().account_metrics()

@app.post("/runs", dependencies=[Depends(require_auth)])
def create_run(body: RunIn) -> dict[str, Any]:
    run = {"id": f"run-{uuid.uuid4().hex[:8]}", "created_at": now_iso(), **body.model_dump()}
    put("runs", run["id"], run)
    return run

@app.get("/runs", dependencies=[Depends(require_auth)])
def list_runs() -> list[Any]:
    return get_all("runs")

@app.delete("/runs/{run_id}", dependencies=[Depends(require_auth)])
def delete_run(run_id: str) -> dict[str, Any]:
    if not delete_row("runs", run_id):
        raise HTTPException(404, "Run not found.")
    return {"deleted": run_id}

@app.post("/drafts", dependencies=[Depends(require_auth)])
def create_draft(body: DraftIn) -> dict[str, Any]:
    d = {"id": f"draft-{uuid.uuid4().hex[:8]}", "created_at": now_iso(), **body.model_dump()}
    put("drafts", d["id"], d)
    return d

@app.get("/drafts", dependencies=[Depends(require_auth)])
def list_drafts() -> list[Any]:
    return get_all("drafts")

@app.post("/competitors", dependencies=[Depends(require_auth)])
def create_competitor(body: CompetitorIn) -> dict[str, Any]:
    handle = body.handle if body.handle.startswith("@") else "@" + body.handle.lstrip("@")
    c = {"id": f"comp-{uuid.uuid4().hex[:8]}", "handle": handle,
         "name": body.name or handle, "url": body.url or f"https://x.com/{handle[1:]}",
         "niche": body.niche, "created_at": now_iso(), "provenance": "ESTIMATED ANALYSIS"}
    put("competitors", c["id"], c)
    return c

@app.get("/competitors", dependencies=[Depends(require_auth)])
def list_competitors() -> list[Any]:
    return get_all("competitors")

@app.get("/export", dependencies=[Depends(require_auth)])
def export_all() -> dict[str, Any]:
    """Full backup. Contains NO credentials by construction."""
    return {"exported_at": now_iso(), "version": APP_VERSION,
            "runs": get_all("runs"), "drafts": get_all("drafts"), "competitors": get_all("competitors")}
