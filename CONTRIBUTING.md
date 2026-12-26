# Contributing

Thanks for helping improve Stockfish Chess Analyzer. All application paths below are relative to `app/` unless noted otherwise.

## Local setup

1. Install **Stockfish** (apt/brew package, or a binary from <https://stockfishchess.org/download/>) and **Node.js 20+** / **Python 3.11+**.
2. Copy `.env.example` to `app/.env` (or `app/backend/.env`) and set `STOCKFISH_PATH` if Stockfish is not auto-detected.
3. Install dependencies:
   - Backend (run from repo root): create a venv at `app/backend/.venv`, activate it, then `pip install -r app/backend/requirements-dev.txt`.
   - Frontend: `cd app/frontend && npm ci`.

## Running tests and checks

Run backend commands from `app/backend/` with your venv active (or set `PYTHONPATH=.`), and frontend commands from `app/frontend/`:

- Full backend test suite (also runnable via `cd app && npm run test:backend`):
  ```bash
  cd app/backend
  python -m unittest discover -s tests -v
  ```
  Tests use Python's built-in `unittest` and `requirements-dev.txt` installs everything they need. Real-engine tests run when Stockfish is available and skip otherwise. Note: `tests/test_chess_com.py` makes live requests to Chess.com's public endpoints; from residential IPs where Chess.com's web page fallback is reachable, `test_missing_username_returns_exact_spec_error` can fail because the fallback finds the game without a username. From typical datacenter/CI IPs the web fallback is blocked and it passes.
- Frontend type check and production build (from `app/frontend/`):
  ```bash
  npm run typecheck
  npm run build
  ```
- Docker build check (from repo root):
  ```bash
  docker build -f app/Dockerfile -t stockfish-analyzer:ci ./app
  ```

## Pull request conventions

- Branch off `main` (e.g. `feat/move-list-filter` or `fix/url-parsing`) and open PRs against `main`. CI runs backend tests on Python 3.12 with Stockfish, frontend typecheck + build on Node 20, and a Docker build — all must pass.
- Keep PRs small and focused on one change, with clear commit messages describing the *why*.
- Preserve the backend JSON contract and exact user-facing error strings (`{detail, message, code, hint}`), CPL classification thresholds, and POV conventions. If you intentionally change a response field, update `app/frontend/src/types/analysis.ts` and `app/frontend/src/lib/api.ts` together with regression tests.
- Add or update `unittest` regression tests in `app/backend/tests/` for bug fixes and contract changes. Do not weaken tests just to make them pass.
- Keep `frontend/package-lock.json` and `backend/requirements.txt` reproducible (pin new backend dependencies to exact `==` versions).
- Never commit `.env` files, API keys, `.venv`, `node_modules`, or Stockfish executables (including `stockfish-windows-x86-64-universal.exe`).
- By contributing code to this repository you agree it is licensed under the MIT license. Keep any bundled or redistributed Stockfish binaries separate and compliant with GPLv3.
