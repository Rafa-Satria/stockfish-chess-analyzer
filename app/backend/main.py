"""FastAPI entrypoint for the Stockfish chess analyzer.

Serves:
  * REST API under /api/* (health, analyze, analyze-pgn, async progress jobs)
  * Built frontend from ../frontend/dist (single-server production mode)
"""

from __future__ import annotations

import asyncio
import logging
import os
import threading
import time
import uuid
from collections import OrderedDict
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from analyzer import (
    DEFAULT_DEPTH,
    MAX_DEPTH,
    MIN_DEPTH,
    AnalysisCancelledError,
    AnalyzerError,
    StockfishManager,
    analyze_pgn,
)
from chess_com import ChessComError, fetch_pgn_from_url

BACKEND_DIR = Path(__file__).resolve().parent
ROOT_DIR = BACKEND_DIR.parent

load_dotenv(ROOT_DIR / ".env")
load_dotenv(BACKEND_DIR / ".env")

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO"),
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger("chess-analyzer")


class AnalyzeUrlRequest(BaseModel):
    url: str = Field(..., description="Chess.com game URL")
    username: Optional[str] = Field(None, description="Optional player username for PubAPI lookup")
    year: Optional[int] = Field(None, ge=1990, le=2100)
    month: Optional[int] = Field(None, ge=1, le=12)
    depth: Optional[int] = Field(None, ge=MIN_DEPTH, le=MAX_DEPTH)


class AnalyzePgnRequest(BaseModel):
    pgn: str = Field(..., min_length=1)
    depth: Optional[int] = Field(None, ge=MIN_DEPTH, le=MAX_DEPTH)


class CreateJobRequest(BaseModel):
    url: Optional[str] = None
    pgn: Optional[str] = None
    username: Optional[str] = None
    year: Optional[int] = Field(None, ge=1990, le=2100)
    month: Optional[int] = Field(None, ge=1, le=12)
    depth: Optional[int] = Field(None, ge=MIN_DEPTH, le=MAX_DEPTH)


@dataclass
class JobState:
    id: str
    status: str = "queued"  # queued | running | completed | failed | cancelled
    stage: str = "queued"  # queued | fetching | analyzing | done
    progress_current: int = 0
    progress_total: int = 0
    progress_label: str = "Waiting for an engine slot…"
    result: Optional[dict[str, Any]] = None
    error: Optional[str] = None
    error_code: Optional[str] = None
    hint: Optional[str] = None
    created_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)
    cancel_event: threading.Event = field(default_factory=threading.Event)


class JobRegistry:
    def __init__(self, max_jobs: int = 50) -> None:
        self._jobs: OrderedDict[str, JobState] = OrderedDict()
        self._lock = threading.Lock()
        self._max_jobs = max_jobs

    def create(self) -> JobState:
        job = JobState(id=uuid.uuid4().hex[:12])
        with self._lock:
            self._jobs[job.id] = job
            self._prune_locked()
        return job

    def get(self, job_id: str) -> Optional[JobState]:
        with self._lock:
            return self._jobs.get(job_id)

    def _prune_locked(self) -> None:
        now = time.time()
        expired = [
            jid
            for jid, j in self._jobs.items()
            if j.status in ("completed", "failed", "cancelled") and now - j.updated_at > 1800
        ]
        for jid in expired:
            self._jobs.pop(jid, None)
        while len(self._jobs) >= self._max_jobs:
            oldest_id, oldest = next(iter(self._jobs.items()))
            if oldest.status in ("queued", "running"):
                break
            self._jobs.pop(oldest_id, None)

    @staticmethod
    def to_dict(job: JobState) -> dict[str, Any]:
        total = job.progress_total
        current = job.progress_current
        percent = 100 if job.status == "completed" else (
            int(round(current * 100 / total)) if total > 0 else 0
        )
        return {
            "jobId": job.id,
            "status": job.status,
            "stage": job.stage,
            "progress": {
                "current": current,
                "total": total,
                "percent": max(0, min(100, percent)),
                "label": job.progress_label,
            },
            "result": job.result if job.status == "completed" else None,
            "error": job.error,
            "errorCode": job.error_code,
            "hint": job.hint,
        }


def error_payload(message: str, code: str, hint: Optional[str] = None) -> dict[str, Any]:
    return {"detail": message, "message": message, "code": code, "hint": hint}


def error_response(exc: AnalyzerError | ChessComError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content=error_payload(exc.message, exc.code, exc.hint),
    )


@asynccontextmanager
async def lifespan(app: FastAPI):
    manager = StockfishManager()
    app.state.stockfish_manager = manager
    app.state.jobs = JobRegistry()
    pool_size = int(os.getenv("STOCKFISH_POOL_SIZE", "1"))
    app.state.job_semaphore = asyncio.Semaphore(max(1, pool_size))

    # Warm up Stockfish in a worker thread; never crash the API if not installed yet.
    health = await asyncio.to_thread(manager.status)
    if health["available"]:
        logger.info("Stockfish ready: %s (%s)", health["name"], health["path"])
    else:
        logger.warning("Stockfish unavailable at startup: %s", health["message"])

    yield
    manager.close_all()


app = FastAPI(
    title="Stockfish Chess Analyzer",
    version="1.0.0",
    description="Chess game analysis using Stockfish only. No AI/LLM features.",
    lifespan=lifespan,
)

cors_env = os.getenv("CORS_ORIGINS", "")
origins = [o.strip() for o in cors_env.split(",") if o.strip()] + [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:3000",
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(dict.fromkeys(origins)),
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content=error_payload(
            "Invalid request parameters. Check depth (8-30) and input fields.",
            "VALIDATION_ERROR",
            str(exc.errors()[:2]),
        ),
    )


async def _run_analysis_job(
    job: JobState,
    req: CreateJobRequest,
    manager: StockfishManager,
    sem: asyncio.Semaphore,
    registry: JobRegistry,
) -> None:
    try:
        async with sem:
            if job.cancel_event.is_set() or job.status == "cancelled":
                job.status = "cancelled"
                job.stage = "done"
                job.progress_label = "Cancelled"
                job.updated_at = time.time()
                return

            job.status = "running"
            job.stage = "fetching"
            job.progress_label = "Fetching game from Chess.com…" if req.url else "Parsing PGN…"
            job.updated_at = time.time()

            pgn_text: Optional[str] = req.pgn
            source_url: Optional[str] = None
            if req.url:
                pgn_text, _parsed, source_url = await fetch_pgn_from_url(
                    req.url,
                    username=req.username,
                    year=req.year,
                    month=req.month,
                )

            if job.cancel_event.is_set():
                raise AnalysisCancelledError()

            job.stage = "analyzing"
            job.progress_total = 0
            job.progress_label = "Starting Stockfish…"
            depth = req.depth if req.depth is not None else DEFAULT_DEPTH

            def progress_cb(current: int, total: int, san: str) -> None:
                job.progress_current = current
                job.progress_total = total
                job.progress_label = f"Analyzing move {current} of {total} (last: {san})"
                job.updated_at = time.time()
            result = await asyncio.to_thread(
                analyze_pgn,
                pgn_text or "",
                depth,
                manager=manager,
                source_url=source_url or req.url,
                progress_cb=progress_cb,
                cancel_event=job.cancel_event,
            )
            job.result = result
            job.status = "completed"
            job.stage = "done"
            job.progress_current = result["game"]["totalPlies"]
            job.progress_total = result["game"]["totalPlies"]
            job.progress_label = "Analysis complete"
    except AnalysisCancelledError:
        job.status = "cancelled"
        job.stage = "done"
        job.progress_label = "Analysis cancelled"
    except (AnalyzerError, ChessComError) as exc:
        job.status = "failed"
        job.stage = "done"
        job.error = exc.message
        job.error_code = exc.code
        job.hint = exc.hint
    except asyncio.CancelledError:
        job.status = "cancelled"
        job.stage = "done"
        job.progress_label = "Analysis cancelled"
    except Exception as exc:
        logger.exception("Unexpected job failure")
        job.status = "failed"
        job.stage = "done"
        job.error = f"Analysis failed unexpectedly: {exc}"
        job.error_code = "INTERNAL_ERROR"
    finally:
        job.updated_at = time.time()


@app.get("/api/health")
async def health() -> dict[str, Any]:
    manager: StockfishManager = app.state.stockfish_manager
    sf_status = await asyncio.to_thread(manager.status)
    return {
        "status": "ok" if sf_status["available"] else "degraded",
        "stockfish": sf_status,
    }


@app.post("/api/analyze")
async def analyze_url(body: AnalyzeUrlRequest) -> JSONResponse:
    manager: StockfishManager = app.state.stockfish_manager
    try:
        pgn_text, _parsed, canonical_url = await fetch_pgn_from_url(
            body.url,
            username=body.username,
            year=body.year,
            month=body.month,
        )
        result = await asyncio.to_thread(
            analyze_pgn,
            pgn_text,
            body.depth if body.depth is not None else DEFAULT_DEPTH,
            manager=manager,
            source_url=canonical_url,
        )
        return JSONResponse(content=result)
    except (AnalyzerError, ChessComError) as exc:
        return error_response(exc)
    except Exception as exc:
        logger.exception("Unexpected /api/analyze failure")
        return JSONResponse(
            status_code=500,
            content=error_payload(f"Analysis failed: {exc}", "INTERNAL_ERROR"),
        )


@app.post("/api/analyze-pgn")
async def analyze_pgn_endpoint(body: AnalyzePgnRequest) -> JSONResponse:
    manager: StockfishManager = app.state.stockfish_manager
    try:
        result = await asyncio.to_thread(
            analyze_pgn,
            body.pgn,
            body.depth if body.depth is not None else DEFAULT_DEPTH,
            manager=manager,
        )
        return JSONResponse(content=result)
    except (AnalyzerError, ChessComError) as exc:
        return error_response(exc)
    except Exception as exc:
        logger.exception("Unexpected /api/analyze-pgn failure")
        return JSONResponse(
            status_code=500,
            content=error_payload(f"Analysis failed: {exc}", "INTERNAL_ERROR"),
        )


@app.post("/api/jobs", status_code=202)
async def create_job(body: CreateJobRequest) -> JSONResponse:
    has_url = bool(body.url and body.url.strip())
    has_pgn = bool(body.pgn and body.pgn.strip())
    if has_url == has_pgn:
        return JSONResponse(
            status_code=400,
            content=error_payload(
                "Provide exactly one of 'url' or 'pgn'.",
                "AMBIGUOUS_INPUT",
            ),
        )
    # Validate URL format before queuing a background job so bad URLs fail immediately.
    if has_url:
        from chess_com import parse_chesscom_url

        try:
            parse_chesscom_url(
                body.url or "",
                username_override=body.username,
                year_override=body.year,
                month_override=body.month,
            )
        except ChessComError as exc:
            return error_response(exc)

    registry: JobRegistry = app.state.jobs
    manager: StockfishManager = app.state.stockfish_manager
    sem: asyncio.Semaphore = app.state.job_semaphore
    job = registry.create()
    asyncio.create_task(_run_analysis_job(job, body, manager, sem, registry))
    return JSONResponse(status_code=202, content={"jobId": job.id, "status": job.status})


@app.get("/api/jobs/{job_id}")
async def get_job(job_id: str) -> JSONResponse:
    registry: JobRegistry = app.state.jobs
    job = registry.get(job_id)
    if job is None:
        return JSONResponse(
            status_code=404,
            content=error_payload("Analysis job not found.", "JOB_NOT_FOUND"),
        )
    return JSONResponse(content=JobRegistry.to_dict(job))


@app.post("/api/jobs/{job_id}/cancel")
async def cancel_job(job_id: str) -> JSONResponse:
    registry: JobRegistry = app.state.jobs
    job = registry.get(job_id)
    if job is None:
        return JSONResponse(
            status_code=404,
            content=error_payload("Analysis job not found.", "JOB_NOT_FOUND"),
        )
    if job.status in ("queued", "running"):
        job.cancel_event.set()
        if job.status == "queued":
            job.status = "cancelled"
            job.stage = "done"
            job.progress_label = "Cancelled while queued"
            job.updated_at = time.time()
    return JSONResponse(content={"ok": True, "status": job.status})


# ---------------------------------------------------------------------------
# Static frontend serving (production single-server mode)
# ---------------------------------------------------------------------------
frontend_dist = Path(
    os.getenv("FRONTEND_DIST", str(ROOT_DIR / "frontend" / "dist"))
).resolve()

app.mount(
    "/assets",
    StaticFiles(directory=str(frontend_dist / "assets"), check_dir=False),
    name="assets",
)


@app.api_route("/{full_path:path}", methods=["GET", "HEAD"], include_in_schema=False)
async def serve_frontend(full_path: str):
    if full_path.startswith("api/") or full_path == "api":
        return JSONResponse(status_code=404, content={"detail": "Not Found"})

    index_file = frontend_dist / "index.html"
    if not index_file.is_file():
        return JSONResponse(
            content={
                "status": "api-only",
                "message": (
                    "Backend is running. Start the frontend dev server with "
                    "'npm --prefix frontend run dev' (http://localhost:5173), or run "
                    "'npm run build' to serve the production UI from FastAPI."
                ),
            }
        )

    if full_path:
        candidate = (frontend_dist / full_path).resolve()
        if candidate.is_relative_to(frontend_dist) and candidate.is_file():
            if candidate.suffix == ".webmanifest":
                return FileResponse(candidate, media_type="application/manifest+json")
            return FileResponse(candidate)

    return FileResponse(index_file)
