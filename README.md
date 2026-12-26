# Stockfish Chess Analyzer

**Full-stack chess game analyzer powered by Stockfish only — no LLM, no external AI APIs.**

<!-- Replace YOUR_USERNAME in the CI badge URL below with your GitHub username (and repo name if different) after pushing. -->
[![CI](https://github.com/YOUR_USERNAME/Stockfish-Chess-Analyzer/actions/workflows/ci.yml/badge.svg)](https://github.com/YOUR_USERNAME/Stockfish-Chess-Analyzer/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-blue?logo=python&logoColor=white)](https://www.python.org/downloads/)
[![Node 20+](https://img.shields.io/badge/Node-20%2B-green?logo=node.js&logoColor=white)](https://nodejs.org/)

Paste a game PGN or provide a Chess.com game URL and get a move-by-move review powered entirely by a local Stockfish engine: centipawn-loss classifications, best moves, principal variations, eval graph, and per-side accuracy. Stockfish runs as a local subprocess (on your machine or inside Docker), not through any cloud engine or AI API.

## Screenshots

<!-- TODO: add screenshot of analysis UI -->

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19 + Vite + TypeScript (strict, `noUnused*` enabled) + Tailwind CSS |
| Chessboard UI | `react-chessboard` v5 |
| Client-side chess | `chess.js` (PGN/URL validation, board utilities) |
| Backend API | FastAPI + Uvicorn (Python 3.11+; CI and Docker use 3.12) |
| Chess parsing & UCI | `python-chess` (PGN parsing, board state, UCI engine protocol) |
| Engine | Local **Stockfish** binary (subprocess pool; path via `STOCKFISH_PATH` or auto-detection) |
| Chess.com PubAPI HTTP | `httpx` (async) with monthly archive caching |
| Long-running analysis | Background jobs with progress polling and cancellation (`/api/jobs`) |

## Quick Start

### Option A — Docker (simplest; Stockfish included)

From the repository root:

```bash
docker compose up --build
```

Open **http://localhost:8000**. The single container installs Stockfish via `apt` (`/usr/games/stockfish`), builds the React frontend, and serves both the UI and API on port 8000. (`cd app && docker compose up --build` works too.)

### Option B — Local development

Prerequisites:
- **Python 3.11+** (3.12 recommended, matches CI/Docker)
- **Node.js 20+**
- **Stockfish binary**:
  - macOS: `brew install stockfish`
  - Debian/Ubuntu: `sudo apt install stockfish`
  - Windows: download from <https://stockfishchess.org/download/> and extract, then set `STOCKFISH_PATH` in `app/.env` (use forward slashes in the path).

1. **Backend virtualenv and dependencies** (from the repository root). The dev/test scripts automatically use `app/backend/.venv` when it exists:
   ```bash
   python3 -m venv app/backend/.venv          # Windows: py -3 -m venv app/backend/.venv
   source app/backend/.venv/bin/activate      # Windows: app\backend\.venv\Scripts\activate
   pip install -r app/backend/requirements.txt
   ```
2. **Environment file** — backend loads `app/.env` and `app/backend/.env` (not the repo-root `.env`), so copy the template there:
   ```bash
   cp .env.example app/.env                   # Windows: copy .env.example app\.env
   ```
   Set `STOCKFISH_PATH` if Stockfish is not auto-detected and put your contact email in `CHESSCOM_USER_AGENT`.
3. **Frontend dependencies:**
   ```bash
   cd app/frontend && npm install
   ```
4. **Run dev servers** (single command from `app/`):
   ```bash
   cd app && npm run dev
   ```
   - Vite UI: **http://localhost:5173** (proxies `/api` to FastAPI on `127.0.0.1:8000`)
   - FastAPI: **http://127.0.0.1:8000** (`Ctrl+C` stops both)

**Production single-server mode** (FastAPI serves the built frontend and API together on port 8000), from `app/`:

```bash
npm run build
npm start
```

Other scripts in `app/package.json`: `npm run test:backend` (runs backend `unittest` suite).

## API Overview

All endpoints are under `/api`. In production the API and built SPA share port 8000; in development Vite proxies `/api` from port 5173 to FastAPI. Full interactive schema is available at `/docs` (Swagger UI) when running the server.

| Method & path | Purpose |
| --- | --- |
| `GET /api/health` | Stockfish availability, resolved binary path/name, pool & engine tuning, default depth |
| `POST /api/analyze` | Synchronously fetch a Chess.com game by URL and analyze it |
| `POST /api/analyze-pgn` | Synchronously analyze a pasted PGN string |
| `POST /api/jobs` | Queue a background analysis job (exactly one of `url` or `pgn`) → `202` |
| `GET /api/jobs/{job_id}` | Poll job status, progress, and final result |
| `POST /api/jobs/{job_id}/cancel` | Cancel a queued or running job between positions |

### Health

```http
GET /api/health
```
```json
{
  "status": "ok",
  "stockfish": {
    "available": true,
    "path": "/usr/games/stockfish",
    "name": "Stockfish 19",
    "threads": 2,
    "hashMb": 256,
    "poolSize": 1,
    "defaultDepth": 20,
    "message": null
  }
}
```

### Analyze by URL or PGN (synchronous)

`POST /api/analyze` request (`username`, `year`, `month`, `depth` optional; `depth` range `8–30`, default `20`; `year` and `month` must be given together):
```json
{
  "url": "https://www.chess.com/game/live/123456789",
  "username": "hikaru",
  "year": 2025,
  "month": 12,
  "depth": 20
}
```

`POST /api/analyze-pgn` request:
```json
{ "pgn": "[Event \"Casual\"]\n\n1. e4 e5 2. Nf3 *", "depth": 20 }
```

Both return the same result shape (abbreviated here to show structure; one entry per played ply in `analysis`):
```json
{
  "success": true,
  "engine": {
    "name": "Stockfish",
    "depth": 20,
    "pvLength": 5,
    "mateScoreCp": 2000,
    "analysisMode": "single-pass-depth-per-position"
  },
  "game": {
    "white": "Alice",
    "black": "Bob",
    "result": "*",
    "date": "Unknown",
    "totalPlies": 2
  },
  "accuracy": { "white": 100.0, "black": 99.2 },
  "analysis": [
    {
      "ply": 1,
      "moveNumber": 1,
      "player": "white",
      "san": "e4",
      "uci": "e2e4",
      "fen": "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
      "evaluation": 0.32,
      "bestMove": "e4",
      "classification": "Best",
      "centipawnLoss": 0,
      "pv": ["e4", "e5", "Nc3"],
      "pvAfter": ["c5", "Nf3", "Nc6"],
      "depth": 20
    }
  ],
  "evalHistory": [0.29, 0.32, 0.28]
}
```
`evaluation` and `evalHistory` are in **pawns from White's perspective**; `evaluation` describes the position *after* the move. `counts` also returns per-player counts for each classification label.

### Background jobs (used by the UI)

Create (`POST /api/jobs` — body accepts the same fields as `/api/analyze` or `/api/analyze-pgn`):
```json
{ "pgn": "[Event \"Casual\"]\n\n1. e4 e5 2. Nf3 *", "depth": 15 }
```
Response (`202`):
```json
{ "jobId": "9f1c2a3b4d5e", "status": "queued" }
```

Poll (`GET /api/jobs/9f1c2a3b4d5e`):
```json
{
  "jobId": "9f1c2a3b4d5e",
  "status": "running",
  "stage": "analyzing",
  "progress": { "current": 2, "total": 2, "percent": 100, "label": "Analyzing move 2 of 2 (last: e5)" },
  "result": null,
  "error": null,
  "errorCode": null,
  "hint": null
}
```
`status` is one of `queued | running | completed | failed | cancelled`; when `status` is `"completed"`, `result` holds the full analysis JSON above.

Cancel (`POST /api/jobs/9f1c2a3b4d5e/cancel`):
```json
{ "ok": true, "status": "cancelled" }
```

Errors use HTTP `400` / `404` / `422` / `429` / `503` with a stable envelope:
```json
{
  "detail": "Please provide a valid Chess.com game URL",
  "message": "Please provide a valid Chess.com game URL",
  "code": "INVALID_URL",
  "hint": null
}
```
> Tip for numeric Chess.com `game/live/{id}` URLs: numeric IDs alone cannot be resolved via Chess.com's official PubAPI. Supply `username` (and `year`/`month` for older games), expand the username/month fields in the UI, or paste the PGN directly.

## How It Works

1. **Single-pass analysis at fixed depth.** Starting position is analyzed once, and each resulting position after every ply is analyzed once at the requested fixed depth (default `20`, range `8–30`). Move *N*'s after-position evaluation is reused as move *N+1*'s before-position evaluation, so *N* moves require only *N+1* engine searches instead of *2N*. A single `chess.Board` instance is pushed continuously so Stockfish receives full move history for repetition and 50-move-rule detection. Terminal positions (checkmate, stalemate, dead position) are scored analytically without sending an invalid search to the engine.
2. **POV-correct centipawn loss.** Stockfish scores are stored side-to-move; before comparing, both are converted to the mover's point of view (the opponent is to move after the ply):
   - `score_after_mover = -score_after_stm`
   - `centipawn_loss = max(0, score_before_mover - score_after_mover)`
   - Forced mates use bounded `mateScoreCp = 2000` for CPL math while real mate distances (`mate`, `mateBefore`) are returned separately for `+M3` display.
3. **Classification thresholds (centipawns lost):**

   | Classification | Centipawn loss (CPL) |
   | --- | --- |
   | Best | 0–10 (also an exact engine top-choice match) |
   | Excellent | 11–25 |
   | Good | 26–50 |
   | Inaccuracy | 51–100 |
   | Mistake | 101–300 |
   | Blunder | >300 |

4. **Win-probability accuracy model.** Centipawn evaluations are mapped to win expectancy with the logistic model `win% = 50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)` (with `cp` clamped to `[-1500, 1500]`). For each move, win-percentage drop from mover's POV (`win_loss = max(0, win_before - win_after)`) is converted to a per-move accuracy score `103.1668 * exp(-0.04354 * win_loss) - 3.1669`, clamped to `0–100`, then averaged per player. CPL thresholds determine move badges; accuracy summarizes overall game quality.
5. **PubAPI fetching & caching.** Monthly Chess.com PubAPI archives are cached in memory (30 minutes) with in-flight request deduplication, bounded concurrency (max 4 months at a time), and early exit once the game ID is found. Chess960/variant games are rejected cleanly.

## Project Structure

```text
.
├── .github/
│   └── workflows/
│       └── ci.yml                 # CI: backend tests, frontend typecheck/build, Docker image build
├── .env.example                   # Documented backend env template (placeholders only)
├── .gitignore                     # Python + Node ignores, .env and Stockfish binary exclusions
├── AGENTS.md                      # Repository conventions for AI coding agents
├── CONTRIBUTING.md                # Test commands and PR guidelines
├── LICENSE                        # MIT license (project source code)
├── README.md
├── docker-compose.yml             # Root compose entry point (builds ./app context)
└── app/
    ├── Dockerfile                 # Node 20 frontend build -> Python 3.12 + apt Stockfish runtime
    ├── docker-compose.yml         # Same backend service when invoked from app/
    ├── package.json               # Convenience scripts: dev / build / start / test:backend
    ├── scripts/                   # Cross-platform runners for dev, single-server start, tests
    ├── backend/
    │   ├── main.py                # FastAPI app, REST endpoints, job registry, SPA serving
    │   ├── analyzer.py            # Stockfish pool, single-pass analysis, CPL, classifications, accuracy
    │   ├── chess_com.py           # Chess.com URL parsing + PubAPI client + caching/rate-limit handling
    │   ├── requirements.txt       # Pinned runtime dependencies (==)
    │   ├── requirements-dev.txt   # Dev/test dependency entry point
    │   └── tests/                 # unittest contract & regression tests
    └── frontend/
        ├── package.json           # Vite scripts, react-chessboard v5, chess.js, Tailwind
        ├── package-lock.json      # Committed lockfile for reproducible npm ci builds
        ├── vite.config.ts         # Dev server config + /api proxy to FastAPI
        └── src/
            ├── App.tsx            # Main UI state, background job polling & cancellation
            ├── lib/               # api.ts (fetch boundary), chessUtils.ts, constants.ts
            ├── types/             # TypeScript mirror of backend JSON contract
            └── components/        # Board, form, eval bar/graph, move list, engine lines, summary
```

## Environment Variables

Backend loads `.env` from `app/.env` and/or `app/backend/.env` (process environment variables take precedence). Copy `.env.example` to `app/.env` to get started.

| Variable | Code default | Purpose |
| --- | --- | --- |
| `STOCKFISH_PATH` | auto-detect (`PATH`, `/usr/bin/stockfish`, `/usr/games/stockfish`, etc.) | Path to the Stockfish UCI executable. Blank or non-existent values fall back to auto-search |
| `STOCKFISH_THREADS` | `min(4, cpu_count)` | UCI `Threads` per Stockfish engine instance |
| `STOCKFISH_HASH` | `256` | UCI `Hash` size in MB (falls back to 32 if the engine rejects it) |
| `STOCKFISH_POOL_SIZE` | `1` | Number of parallel Stockfish processes; also caps concurrent analysis jobs |
| `CHESSCOM_USER_AGENT` | `ChessAnalyzer/1.0 (your@email.com)` | `User-Agent` header for Chess.com PubAPI requests (set a real contact email) |
| `CHESSCOM_MAX_MONTHS` | `12` | Number of recent monthly archives searched when `year`/`month` are omitted |
| `CORS_ORIGINS` | `""` (localhost `5173`/`3000` origins always included) | Extra comma-separated allowed CORS origins |
| `FRONTEND_DIST` | `app/frontend/dist` | Directory containing the built frontend (`index.html` + `assets/`). Relative paths resolve from process CWD (`app/backend` in `npm run dev`/`npm start`); Docker sets `/app/frontend/dist` |
| `LOG_LEVEL` | `INFO` | Python logging level (`DEBUG`, `INFO`, `WARNING`, etc.) |
| `MAX_PLIES` | `800` | Maximum plies analyzed per game |

Optional frontend-only variable (in `app/frontend/.env`, see `app/frontend/.env.example`): `VITE_API_BASE_URL` overrides the API origin when hosting frontend and backend on different domains (leave blank for same-origin `/api`).

## License

This project's own source code is licensed under the **[MIT License](LICENSE)**.

- **Stockfish is licensed under [GPLv3](https://github.com/official-stockfish/Stockfish/blob/master/Copying.txt).** In this project Stockfish runs as an **independent subprocess** communicating over the standard UCI protocol; it is not linked into or bundled with the MIT-licensed Python/JavaScript source code.
- **Redistribution warning:** if you distribute or publish Stockfish binaries yourself (for example in a GitHub release, a committed repository, or a downloadable bundle), **you must comply with the GPLv3** — including providing the corresponding source code (or a valid written offer / proper download source), preserving copyright and license notices, and including `Copying.txt` (GPLv3 license text). Stockfish binaries are intentionally excluded from this repository via `.gitignore`. Building the Docker image from source (`docker compose build`) downloads Stockfish from the Debian package repository at build time rather than redistributing a binary from this repo.

## Disclaimer

This project is **not affiliated with, endorsed by, or sponsored by Chess.com**. Chess.com is a trademark of Chess.com, LLC. Only Chess.com's public PubAPI and publicly accessible game pages are queried, subject to their availability and rate limits.
