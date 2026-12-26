# Stockfish Chess Analyzer

This repository contains a full-stack React/Vite frontend and FastAPI backend under `app/`. Run project commands from `app/` unless a command explicitly changes directory.

## Commands

### Setup

- Backend: `cd app/backend`, create/activate a Python 3.11+ venv, then `pip install -r requirements.txt`.
- Frontend: `cd app/frontend && npm install`.
- Local Stockfish is required for analysis tests and real analysis. Set `STOCKFISH_PATH` in `app/.env` or `app/backend/.env` when it is not on `PATH`.

### Development and build

- Single-command dev runner: `cd app && npm run dev`. It starts FastAPI on port 8000 and Vite on port 5173, using `app/backend/.venv` when present.
- Frontend-only dev server: `cd app/frontend && npm run dev`.
- Backend-only dev server: `cd app/backend && python -m uvicorn main:app --reload --port 8000`.
- Production build: `cd app && npm run build` (runs `tsc -b && vite build` in `frontend/`).
- Production single server: `cd app && npm start` (builds when needed, then serves `frontend/dist` through FastAPI on port 8000).
- Docker: `cd app && docker compose up --build`.

### Tests and checks

- Full backend suite: `cd app && npm run test:backend`. This invokes `python -m unittest discover -s tests -v` in `app/backend`.
- Single backend test: from `app/backend`, run `python -m unittest tests.test_analyzer.TestThresholds.test_spec_boundaries -v`. Replace the dotted target with another test class/method; on Windows use `py -3` instead of `python` if needed.
- Frontend type check: `cd app && npm --prefix frontend run typecheck`.
- The frontend build already runs TypeScript project build checks before Vite.
- There is no configured lint command.

Tests use `unittest`, not pytest. Tests that require a real Stockfish binary skip when it is unavailable.

## Architecture

- `app/backend/main.py` owns the FastAPI app, Pydantic request models, API error envelope, async job registry, cancellation, and production static-SPA serving.
- `app/backend/analyzer.py` owns PGN parsing, Stockfish process pooling, move-by-move analysis, centipawn-loss classification, accuracy, and result serialization.
- `app/backend/chess_com.py` parses Chess.com URLs and retrieves PGNs through PubAPI archives or a best-effort public-page fallback. It also owns monthly cache and rate-limit handling.
- `app/frontend/src/App.tsx` owns the main UI state, creates background jobs, polls them, handles cancellation, and persists the last result in local storage.
- `app/frontend/src/lib/api.ts` is the fetch/API boundary. `app/frontend/src/types/analysis.ts` mirrors the backend JSON contract.
- `app/frontend/src/components/` contains the board, form, evaluation graph/bar, move list, engine lines, summary, and shortcut UI.
- `app/frontend/src/lib/chessUtils.ts` contains client-side PGN/URL validation and board utilities; `constants.ts` contains classification styles and static UI constants.
- In development, Vite proxies `/api` to FastAPI. In production, FastAPI serves `frontend/dist`; `FRONTEND_DIST` overrides the dist location.

## Repository-specific conventions

- Keep the backend JSON contract stable. API errors use `{detail, message, code, hint}` and exact user-facing messages are part of the contract, especially URL, game-not-found, rate-limit, and Stockfish-missing errors.
- Keep `app/frontend/src/types/analysis.ts` synchronized with backend result/job JSON. The frontend API client should remain the only fetch layer for application API calls.
- Blocking Stockfish work runs in a worker thread via `asyncio.to_thread`. Async jobs use `app.state.job_semaphore` to limit concurrent engine work and pass `cancel_event` into `analyze_pgn`.
- `analyze_pgn` is intentionally single-pass: analyze the starting position once, reuse that result as move 1's before-position, then analyze each resulting position once. Preserve the same `chess.Board` object so UCI history remains available for repetition and 50-move rules.
- Evaluations are stored as side-to-move scores in `analyzer.py`. Convert to mover/White perspective deliberately: mover loss is `score_before_mover - (-score_after_stm)`, and White-perspective output uses `_to_white_pov`.
- Preserve the exact CPL thresholds and forced-mate handling in `analyzer.py`; classification and accuracy regressions are tested in `backend/tests/test_analyzer.py`.
- `main.py` catches `AnalyzerError` and `ChessComError` through the common error response path. Do not replace domain errors with generic exceptions or silent fallbacks.
- Frontend TypeScript is strict and `noUnused*` is enabled. Use the `@/*` alias for `frontend/src` imports and keep component props/types explicit.
- Backend tests are contract/regression tests: exact error messages, API schemas, async job behavior, Chess.com parsing/fetching, CPL signs, classification boundaries, mate handling, and cancellation.
