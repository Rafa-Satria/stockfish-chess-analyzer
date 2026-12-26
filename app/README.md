# Stockfish Chess Analyzer

Full-stack chess game analyzer that reviews **Chess.com games or pasted PGNs using Stockfish only**.
**No AI/LLM features, no Gemini/OpenAI keys, no external engine API calls.** Stockfish runs locally on your machine (or inside your Docker container).

## Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19 + Vite + TypeScript (strict) + Tailwind CSS |
| Board | `react-chessboard` v5 |
| Chess validation (client) | `chess.js` |
| Backend | FastAPI (Python 3.11+), `uvicorn` |
| Chess parsing & UCI | `python-chess` |
| Engine | Local **Stockfish** binary (path via `.env`, auto-discovery fallback) |
| HTTP (PubAPI) | `httpx` (async) |
| Jobs | Background jobs with polling progress + cancellation (`/api/jobs`) |

---

## Quick Start (Docker — easiest, Stockfish included)

```bash
docker compose up --build
```

Open **http://localhost:8000**. Stockfish is installed inside the container at `/usr/games/stockfish`.

---

## Quick Start (Local, without Docker)

### 1. Install Stockfish

- **macOS:** `brew install stockfish` (binary usually at `/opt/homebrew/bin/stockfish` or `/usr/local/bin/stockfish`)
- **Ubuntu / Debian:** `sudo apt install stockfish` (binary at `/usr/games/stockfish` or `/usr/bin/stockfish`)
- **Windows:** Download the official binary from <https://stockfishchess.org/download/> (or `winget install` an official Stockfish package), extract it, and set `STOCKFISH_PATH` in `.env`, e.g.:
  ```env
  STOCKFISH_PATH=C:/Tools/stockfish/stockfish.exe
  ```
  > Use forward slashes or escaped backslashes in `.env`.

### 2. Configure `.env`

```bash
# macOS / Linux
cp .env.example .env
```

Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Edit `.env` and set `STOCKFISH_PATH` if needed and `CHESSCOM_USER_AGENT` to identify your app/contact email.

### 3. Backend dependencies & run (development)

Python 3.11+ required.

**macOS / Linux:**
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

**Windows PowerShell:**
```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

### 4. Frontend dependencies & dev server (second terminal)

Node 20+ required.

```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173**. Vite proxies `/api/*` to `http://127.0.0.1:8000` automatically.

### Single-command dev runner (after backend venv + frontend `npm install` are set up)

From the project root:

```bash
npm run dev
```

Starts FastAPI on `8000` and Vite on `5173`, and shuts both down together on Ctrl+C.

### Single-server production mode (FastAPI serves the built React app too)

```bash
npm run build     # builds frontend into frontend/dist
npm start         # serves UI + API at http://localhost:8000
```

Or manually: `cd frontend && npm run build` then `cd ../backend && uvicorn main:app --port 8000`.

---

## How to get a PGN for a Chess.com game

1. **Chess.com link:** open the game on Chess.com → paste its URL (live, daily, and analysis URLs are supported).
2. **Important limitation of `game/live/{id}` links:** numeric Chess.com URLs do **not** contain the player’s username or date, and the official PubAPI has no “get game by numeric ID” endpoint. To make URL lookup succeed reliably:
   - Expand **“Username & archive month lookup”** and enter either player’s Chess.com username (and year/month if the game is older than 12 months), **or**
   - Switch to **Paste PGN**: on Chess.com open the game → **Share / Download** → **PGN** → copy and paste it here.
   - When server-side page scraping is blocked by Chess.com’s browser check (common on cloud servers), the app tells you clearly and offers one-click **Switch to Paste PGN**.

---

## API Endpoints

### `POST /api/analyze` (synchronous, spec-compatible)

Request:
```json
{
  "url": "https://www.chess.com/game/live/123456789",
  "username": "optional_player_username",
  "year": 2025,
  "month": 12,
  "depth": 20
}
```
(`username`, `year`, `month`, `depth` are optional; `year` and `month` must be supplied together. `depth` defaults to `20`, allowed range `8–30`.)

### `POST /api/analyze-pgn` (synchronous, spec-compatible)

Request:
```json
{ "pgn": "[Event \"Live Chess\"]...", "depth": 20 }
```

Both synchronous endpoints return:

```json
{
  "success": true,
  "game": {
    "white": "username1",
    "black": "username2",
    "result": "1-0",
    "date": "2024-01-15"
  },
  "analysis": [
    {
      "moveNumber": 1,
      "player": "white",
      "san": "e4",
      "fen": "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
      "evaluation": 0.3,
      "bestMove": "e4",
      "classification": "Best",
      "centipawnLoss": 0,
      "pv": ["e4", "e5", "Nf3", "Nc6"]
    }
  ],
  "evalHistory": [0.2, 0.3],
  "accuracy": { "white": 92.5, "black": 87.3 }
}
```

Additional fields returned for the UI (all optional to ignore):
- `ply`, `uci`, `fenBefore`, `evaluationBefore`, `mate`, `mateBefore`, `bestMoveUci`, `pvUci`, `pvAfter`, `pvAfterUci`, `depth` on each move
  - `evaluation` is **White’s perspective in pawns** for the position **after** the move (`fen`).
  - `bestMove` is SAN (e.g. `"e4"`), `bestMoveUci` is UCI (e.g. `"e2e4"`).
  - `pv` is the engine best line **before** the move (from the decision position); `pvAfter` is Stockfish’s line **from `fen`** (the after-move position displayed on the board).
- `evalHistory[0]` is the initial position’s White-perspective eval, so `evalHistory` has `moves + 1` entries.
- `counts` per player per classification, `initialEvaluation`, `initialPv`, `engine` metadata.

Error responses return HTTP status codes (400 / 404 / 422 / 429 / 503) with:
```json
{ "detail": "Exact message", "message": "Exact message", "code": "ERROR_CODE", "hint": "Actionable next step" }
```
Spec error messages are preserved verbatim:
- Invalid URL → `Please provide a valid Chess.com game URL`
- Game not found → `Could not fetch game. Check URL or paste PGN manually.`
- Stockfish missing → `Stockfish not found. Install: brew install stockfish`
- Rate limit (429 from Chess.com) → `Chess.com API rate limit. Wait 5 minutes or paste PGN.`

### Background jobs (used by the frontend for live progress + cancel)

- `POST /api/jobs` → body `{ "url"?: string, "pgn"?: string, "username"?: string, "year"?: number, "month"?: number, "depth"?: number }` (exactly one of `url`/`pgn`). Returns `202` `{ "jobId": "..." }`.
- `GET /api/jobs/{jobId}` → `{ "status": "queued|running|completed|failed|cancelled", "stage": ..., "progress": { "current", "total", "percent", "label" }, "result": ..., "error": ..., "errorCode": ..., "hint": ... }`.
- `POST /api/jobs/{jobId}/cancel` → cancels a queued or running job cleanly between positions.

### `GET /api/health`

Returns Stockfish availability, resolved binary path, engine name (e.g. `Stockfish 19`), threads, hash size, pool size, and default depth. Server starts even when Stockfish isn’t installed yet, so the UI can guide setup and retry via health check once installed.

---

## Stockfish Analysis Logic (and two fixes to the pasted spec)

1. **Perspective-correct centipawn loss.** The original snippet compared `score_before` (relative to side to move *before* pushing) with `score_after` (relative to the *opponent*, now to move). For White’s blunder `+0.3 → -9.5` that formula computes `30 - (+950)` → clamped to **0 CPL → “Best”**. This app converts both evaluations to the mover’s point of view:
   - `score_before_mover = score_before_stm` (mover is to move)
   - `score_after_mover = -score_after_stm` (opponent is now to move)
   - `centipawn_loss = max(0, score_before_mover - score_after_mover)`
2. **Single-pass per position at the same depth.** Instead of running Stockfish *twice* per move (before and after), the evaluation after move N is reused as the before-move evaluation for move N+1. Every position is still analyzed at full requested depth (default **20**), and total engine searches drop from `2N` to `N+1`. The same `chess.Board` object is pushed continuously so Stockfish receives the full move list for repetition and 50-move rule accuracy.
3. **Forced mates:** mate scores use `MATE_SCORE_CP = 2000` for bounded CPL math (so missed mates classify cleanly without `99,980` CP numbers) and real mate distances are also returned (`mate` fields) for `+M3` / `Mate` display. Terminal positions (checkmate/stalemate/insufficient material/automatic draws) are evaluated analytically without sending an illegal search to Stockfish.
4. **Classification thresholds** (exact spec values):

| Class | CPL (cp) |
| --- | --- |
| Best | 0–10 (also exact engine top choice) |
| Excellent | 11–25 |
| Good | 26–50 |
| Inaccuracy | 51–100 |
| Mistake | 101–300 |
| Blunder | >300 |

5. **Accuracy (0–100):** per-move win-probability drop is converted to an accuracy score (`103.1668 * exp(-0.04354 * winLoss) - 3.1669`, clamped `0–100`) and averaged per player. CPL thresholds determine badges; accuracy summarizes overall game quality.
6. **Caching & rate limits:** monthly PubAPI responses are cached in memory for 30 minutes with in-flight request deduplication; month batches fetch max 4 concurrently and stop as soon as the game ID matches. HTTP 429 from Chess.com maps immediately to the rate-limit error message. Only standard chess PGNs are supported (Chess960/variants are rejected with a clear message). Multi-game PGN text analyzes the first game.

---

## Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `STOCKFISH_PATH` | auto-search (`/usr/bin/stockfish`, `/usr/games/stockfish`, `PATH`, etc.) | Stockfish UCI binary path |
| `STOCKFISH_THREADS` | `min(4, cpu_count)` | UCI `Threads` per engine |
| `STOCKFISH_HASH` | `256` | UCI `Hash` (MB); falls back to 32 if engine rejects |
| `STOCKFISH_POOL_SIZE` | `1` | Number of parallel Stockfish processes (raise on multi-core machines to run parallel jobs faster) |
| `CHESSCOM_USER_AGENT` | `ChessAnalyzer/1.0 (your@email.com)` | User-Agent for PubAPI calls |
| `CHESSCOM_MAX_MONTHS` | `12` | Recent months searched when year/month omitted |
| `CORS_ORIGINS` | localhost Vite origins | Extra comma-separated allowed origins |
| `FRONTEND_DIST` | `../frontend/dist` | Where FastAPI looks for built frontend files |
| `VITE_API_BASE_URL` (frontend `.env`) | empty (same-origin `/api`) | Set only if hosting frontend separately from FastAPI |

Note on `.env.example`: `STOCKFISH_THREADS=4` and `STOCKFISH_HASH=512` follow your spec (on a 2-core machine set `STOCKFISH_THREADS=2` for better throughput; without `.env`, code defaults to `min(4, cpu_count)`). If Stockfish path in `.env` points to a file that does not exist, the app falls back to common system locations automatically; the active path is logged on startup and reported by `/api/health`.

---

## Tests

Backend tests use real Stockfish when available (`unittest`, zero extra test dependencies):

```bash
cd backend
python -m unittest discover -s tests -v
```

Covers URL parsing and validation, exact error messages, classification boundaries, White and Black blunder CPL signs (POV regression tests), checkmate handling, cancellation, PubAPI fetch with username, sync spec endpoints, and async jobs.

---

## Project Structure

```
.
├── backend/
│   ├── main.py              # FastAPI app, REST endpoints, job manager, static SPA serving
│   ├── analyzer.py          # Stockfish engine pool, POV-correct CPL, classifications, accuracy
│   ├── chess_com.py         # URL parser + Chess.com PubAPI client + page fallback
│   ├── requirements.txt
│   └── tests/
├── frontend/
│   ├── package.json
│   ├── index.html
│   └── src/
│       ├── App.tsx
│       ├── lib/             # api client, chess.js helpers, constants
│       └── components/
│           ├── ChessBoard.tsx
│           ├── EvalBar.tsx
│           ├── EvalGraph.tsx
│           ├── MoveList.tsx
│           ├── EngineLines.tsx
│           ├── AnalysisForm.tsx
│           ├── SummaryPanel.tsx
│           └── ShortcutsDialog.tsx
├── Dockerfile
├── docker-compose.yml
├── package.json             # root convenience scripts (dev / build / start)
└── .env.example
```

## Credits & Licenses

- Stockfish (GPLv3) runs as a separate UCI subprocess and is not bundled into source archives.
- Chess.com is a trademark of Chess.com, LLC. This project uses only the public Chess.com PubAPI and is **not affiliated with or endorsed by Chess.com**.
