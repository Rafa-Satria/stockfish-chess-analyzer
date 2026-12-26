"""Stockfish engine pool and move-by-move PGN analysis.

Core correctness guarantees:
  * Evaluations are converted to a single consistent point of view before comparing:
    centipawn loss is computed in the MOVER's point of view using score.pov(mover_color).
  * Each position is analyzed ONCE at the requested depth (default 20). The evaluation
    after move N is reused as the before-move evaluation for move N+1, halving engine
    calls while keeping identical positions at identical depth. Full move history is
    preserved on one chess.Board instance so repetition / 50-move rules stay accurate.
  * Stockfish only. No AI/LLM APIs or third-party analysis services are used.
"""

from __future__ import annotations

import atexit
import io
import math
import os
import queue
import shutil
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Callable, Iterator, Optional

import chess
import chess.engine
import chess.pgn

STOCKFISH_MISSING_MESSAGE = "Stockfish not found. Install: brew install stockfish"
DEFAULT_DEPTH = 20
MIN_DEPTH = 8
MAX_DEPTH = 30
PV_LENGTH = 5
# Centipawn equivalent assigned to a forced mate for CPL math. Bounded so missed mates
# classify cleanly as blunders without producing unreadable 99,990 CP losses.
MATE_SCORE_CP = 2000

CLASSIFICATIONS = (
    "Best",
    "Excellent",
    "Good",
    "Inaccuracy",
    "Mistake",
    "Blunder",
)

CLASSIFICATION_THRESHOLDS = {
    "Best": "0-10",
    "Excellent": "11-25",
    "Good": "26-50",
    "Inaccuracy": "51-100",
    "Mistake": "101-300",
    "Blunder": ">300",
}


class AnalyzerError(Exception):
    def __init__(
        self,
        message: str,
        *,
        status_code: int = 400,
        code: str = "ANALYSIS_ERROR",
        hint: Optional[str] = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code
        self.hint = hint


class StockfishUnavailableError(AnalyzerError):
    def __init__(self, hint: Optional[str] = None) -> None:
        super().__init__(
            STOCKFISH_MISSING_MESSAGE,
            status_code=503,
            code="STOCKFISH_MISSING",
            hint=hint
            or (
                "macOS: brew install stockfish · Ubuntu/Debian: sudo apt install stockfish · "
                "Windows: download Stockfish from stockfishchess.org and set STOCKFISH_PATH "
                "in .env (e.g. C:/Tools/stockfish/stockfish.exe)."
            ),
        )


class AnalysisCancelledError(Exception):
    pass


def classify_cpl(centipawn_loss: int, is_engine_best: bool = False) -> str:
    """Classify a move using the spec's centipawn-loss thresholds."""
    if is_engine_best or centipawn_loss <= 10:
        return "Best"
    if centipawn_loss <= 25:
        return "Excellent"
    if centipawn_loss <= 50:
        return "Good"
    if centipawn_loss <= 100:
        return "Inaccuracy"
    if centipawn_loss <= 300:
        return "Mistake"
    return "Blunder"


def _to_white_pov(score_stm: int, turn: chess.Color) -> int:
    return score_stm if turn == chess.WHITE else -score_stm


def _round_pawns(cp: int) -> float:
    value = round(cp / 100.0, 2)
    return 0.0 if value == 0 else value


def _win_percent(cp: int) -> float:
    """Win expectancy (0-100) from centipawns; standard logistic model used in reviews."""
    cp = max(-1500, min(1500, cp))
    return 50.0 + 50.0 * (2.0 / (1.0 + math.exp(-0.00368208 * cp)) - 1.0)


def _move_accuracy_from_win_loss(win_loss: float) -> float:
    acc = 103.1668 * math.exp(-0.04354 * win_loss) - 3.1669
    return max(0.0, min(100.0, acc))


def resolve_stockfish_path() -> Optional[str]:
    env_path = os.getenv("STOCKFISH_PATH", "").strip().strip('"').strip("'")
    candidates: list[str] = []
    if env_path:
        candidates.append(env_path)
    which_path = shutil.which("stockfish")
    if which_path:
        candidates.append(which_path)
    candidates.extend(
        [
            "/usr/bin/stockfish",
            "/usr/games/stockfish",
            "/usr/local/bin/stockfish",
            "/opt/homebrew/bin/stockfish",
            str(Path(__file__).resolve().parent / "stockfish"),
            str(Path(__file__).resolve().parent / "stockfish.exe"),
        ]
    )
    for path in candidates:
        if path and os.path.isfile(path):
            return path
    return None


def _terminal_score_stm(board: chess.Board) -> Optional[int]:
    if board.is_checkmate():
        return -MATE_SCORE_CP  # side to move is mated
    if (
        board.is_stalemate()
        or board.is_insufficient_material()
        or board.is_seventyfive_moves()
        or board.is_fivefold_repetition()
    ):
        return 0
    return None


class StockfishManager:
    """Thread-safe pool of persistent Stockfish UCI processes."""

    def __init__(
        self,
        path: Optional[str] = None,
        pool_size: Optional[int] = None,
        threads: Optional[int] = None,
        hash_mb: Optional[int] = None,
    ) -> None:
        self._explicit_path = path
        self._pool_size = max(
            1, pool_size or int(os.getenv("STOCKFISH_POOL_SIZE", "1"))
        )
        default_threads = min(4, os.cpu_count() or 2)
        self._threads = max(
            1, threads or int(os.getenv("STOCKFISH_THREADS", str(default_threads)))
        )
        self._hash_mb = max(
            16, hash_mb or int(os.getenv("STOCKFISH_HASH", "256"))
        )
        self._pool: queue.LifoQueue[chess.engine.SimpleEngine] = queue.LifoQueue()
        self._all_engines: set[chess.engine.SimpleEngine] = set()
        self._created = 0
        self._lock = threading.Lock()
        atexit.register(self.close_all)
        self._status_lock = threading.Lock()
        self._available = False
        self._last_check = 0.0
        self._engine_path: Optional[str] = None
        self._engine_name: Optional[str] = None
        self._last_error: Optional[str] = None

    def _spawn(self, path: str) -> chess.engine.SimpleEngine:
        engine = chess.engine.SimpleEngine.popen_uci(path, timeout=20)
        try:
            try:
                engine.configure({"Threads": self._threads, "Hash": self._hash_mb})
            except chess.engine.EngineError:
                # Low-memory or restricted builds: retry with a smaller hash table.
                engine.configure({"Threads": self._threads, "Hash": 32})
        except Exception:
            try:
                engine.close()
            except Exception:
                pass
            raise
        return engine

    def ensure_available(self, force: bool = False) -> bool:
        now = time.monotonic()
        with self._status_lock:
            if self._available and self._pool.qsize() + self._created > 0:
                # Healthy engines are already alive (checked on lease return).
                return True
            if not force and self._last_check and now - self._last_check < 5.0:
                return self._available

            self._last_check = now
            path = self._explicit_path if self._explicit_path and os.path.isfile(self._explicit_path) else resolve_stockfish_path()
            if not path:
                self._available = False
                self._engine_path = None
                self._last_error = STOCKFISH_MISSING_MESSAGE
                return False

            try:
                engine = self._spawn(path)
            except Exception as exc:
                self._available = False
                self._engine_path = path
                self._last_error = str(exc)
                return False

            with self._lock:
                self._pool.put(engine)
                self._all_engines.add(engine)
                self._created += 1
            self._engine_path = path
            self._engine_name = str(engine.id.get("name", "Stockfish"))
            self._available = True
            self._last_error = None
            return True

    def _engine_alive(self, engine: chess.engine.SimpleEngine) -> bool:
        try:
            engine.ping()
            return True
        except Exception:
            return False

    @contextmanager
    def lease(self) -> Iterator[chess.engine.SimpleEngine]:
        if not self.ensure_available():
            raise StockfishUnavailableError()

        engine: Optional[chess.engine.SimpleEngine] = None
        try:
            engine = self._pool.get_nowait()
        except queue.Empty:
            created_here = False
            with self._lock:
                if self._created < self._pool_size:
                    self._created += 1
                    created_here = True
            if created_here:
                path = self._engine_path or resolve_stockfish_path()
                if not path:
                    with self._lock:
                        self._created -= 1
                    raise StockfishUnavailableError()
                try:
                    engine = self._spawn(path)
                    with self._lock:
                        self._all_engines.add(engine)
                except Exception as exc:
                    with self._lock:
                        self._created -= 1
                    raise AnalyzerError(
                        "Stockfish engine failed to start.",
                        status_code=503,
                        code="STOCKFISH_ERROR",
                        hint=str(exc),
                    ) from exc
            else:
                engine = self._pool.get(timeout=900)

        broken = False
        try:
            yield engine
        except Exception:
            broken = not self._engine_alive(engine)
            raise
        finally:
            if broken or not self._engine_alive(engine):
                try:
                    engine.close()
                except Exception:
                    pass
                with self._lock:
                    self._all_engines.discard(engine)
                    self._created = max(0, self._created - 1)
            else:
                self._pool.put(engine)

    def status(self) -> dict[str, Any]:
        available = self.ensure_available()
        return {
            "available": available,
            "path": self._engine_path,
            "name": self._engine_name,
            "threads": self._threads,
            "hashMb": self._hash_mb,
            "poolSize": self._pool_size,
            "defaultDepth": DEFAULT_DEPTH,
            "message": None if available else (self._last_error or STOCKFISH_MISSING_MESSAGE),
        }

    def close_all(self) -> None:
        # Non-blocking close on every tracked engine closes UCI pipes and stops each
        # background asyncio loop so Python never hangs on non-daemon threads at exit.
        with self._lock:
            engines = list(self._all_engines)
            self._all_engines.clear()
            self._created = 0
        while True:
            try:
                self._pool.get_nowait()
            except queue.Empty:
                break
        for engine in engines:
            try:
                engine.close()
            except Exception:
                pass
        self._available = False


_default_manager: Optional[StockfishManager] = None
_default_manager_lock = threading.Lock()


def get_default_manager() -> StockfishManager:
    global _default_manager
    with _default_manager_lock:
        if _default_manager is None:
            _default_manager = StockfishManager()
        return _default_manager


def _analyse_board(
    engine: chess.engine.SimpleEngine, board: chess.Board, depth: int
) -> dict[str, Any]:
    terminal_score = _terminal_score_stm(board)
    if terminal_score is not None:
        return {
            "score_stm": terminal_score,
            "mate_white": 0 if board.is_checkmate() else None,
            "pv_moves": [],
            "pv_san": [],
            "pv_uci": [],
            "terminal": True,
        }

    info = engine.analyse(board, chess.engine.Limit(depth=depth))
    score_stm = int(info["score"].pov(board.turn).score(mate_score=MATE_SCORE_CP))
    mate_white = info["score"].pov(chess.WHITE).mate()

    pv_moves: list[chess.Move] = []
    pv_san: list[str] = []
    pv_uci: list[str] = []
    b_copy = board.copy(stack=False)
    for m in list(info.get("pv") or [])[:PV_LENGTH]:
        if m not in b_copy.legal_moves:
            break
        pv_moves.append(m)
        pv_san.append(b_copy.san(m))
        pv_uci.append(m.uci())
        b_copy.push(m)

    best_move = pv_moves[0] if pv_moves else info.get("bestmove")
    if best_move is not None and pv_moves and pv_moves[0] != best_move:
        best_move = pv_moves[0]

    return {
        "score_stm": score_stm,
        "mate_white": mate_white,
        "best_move": best_move,
        "pv_moves": pv_moves,
        "pv_san": pv_san,
        "pv_uci": pv_uci,
        "terminal": False,
    }


def _format_date(raw: Optional[str]) -> str:
    if not raw or "?" in raw:
        return "Unknown"
    parts = raw.split(".")
    if len(parts) == 3 and all(p.isdigit() for p in parts):
        return f"{parts[0]}-{parts[1]}-{parts[2]}"
    return raw


def _parse_rating(value: Optional[str]) -> Optional[int]:
    if value and value.isdigit():
        return int(value)
    return None


def analyze_pgn(
    pgn_text: str,
    depth: int = DEFAULT_DEPTH,
    *,
    manager: Optional[StockfishManager] = None,
    source_url: Optional[str] = None,
    progress_cb: Optional[Callable[[int, int, str], None]] = None,
    cancel_event: Optional[threading.Event] = None,
) -> dict[str, Any]:
    if not pgn_text or not pgn_text.strip():
        raise AnalyzerError(
            "PGN text is empty. Paste a valid game PGN.", code="EMPTY_PGN", status_code=422
        )
    if not isinstance(depth, int) or isinstance(depth, bool) or not (MIN_DEPTH <= depth <= MAX_DEPTH):
        raise AnalyzerError(
            f"Depth must be an integer between {MIN_DEPTH} and {MAX_DEPTH}.",
            code="INVALID_DEPTH",
            status_code=400,
        )

    max_plies = int(os.getenv("MAX_PLIES", "800"))
    mgr = manager or get_default_manager()

    cleaned = pgn_text.replace("\x00", "").lstrip("\ufeff").strip()
    try:
        game = chess.pgn.read_game(io.StringIO(cleaned))
    except Exception as exc:
        raise AnalyzerError(
            f"Could not parse PGN: {exc}", code="INVALID_PGN", status_code=422
        ) from exc

    if game is None:
        raise AnalyzerError(
            "Could not parse PGN. Make sure the text contains valid PGN headers and moves.",
            code="INVALID_PGN",
            status_code=422,
        )
    if game.errors:
        raise AnalyzerError(
            f"Could not parse PGN move data: {game.errors[0]}",
            code="INVALID_PGN",
            status_code=422,
        )

    variant = (game.headers.get("Variant") or "Standard").strip().lower()
    if variant not in ("standard", "chess", "from position"):
        raise AnalyzerError(
            f"Unsupported chess variant '{game.headers.get('Variant')}'. Only standard chess games are supported.",
            code="UNSUPPORTED_VARIANT",
            status_code=422,
        )

    board = game.board()
    if board.chess960:
        raise AnalyzerError(
            "Chess960 games are not supported by this analyzer.",
            code="UNSUPPORTED_VARIANT",
            status_code=422,
        )

    moves = list(game.mainline_moves())
    if not moves:
        raise AnalyzerError(
            "PGN contains no moves to analyze.", code="EMPTY_PGN", status_code=422
        )
    if len(moves) > max_plies:
        raise AnalyzerError(
            f"Game has {len(moves)} half-moves; maximum supported is {max_plies}.",
            code="GAME_TOO_LONG",
            status_code=422,
        )

    total_plies = len(moves)
    initial_fen = board.fen()
    headers = game.headers
    white_name = headers.get("White") or "White"
    black_name = headers.get("Black") or "Black"
    if white_name == "?":
        white_name = "White"
    if black_name == "?":
        black_name = "Black"
    meta = {
        "white": white_name,
        "black": black_name,
        "result": headers.get("Result", "*"),
        "date": _format_date(headers.get("Date")),
        "whiteRating": _parse_rating(headers.get("WhiteElo")),
        "blackRating": _parse_rating(headers.get("BlackElo")),
        "event": headers.get("Event", "Chess Game"),
        "site": headers.get("Site"),
        "timeControl": headers.get("TimeControl"),
        "eco": headers.get("ECO"),
        "ecoUrl": headers.get("ECOUrl"),
        "initialFen": initial_fen,
        "sourceUrl": source_url,
        "totalPlies": total_plies,
    }

    analysis: list[dict[str, Any]] = []
    counts: dict[str, dict[str, int]] = {
        "white": {c: 0 for c in CLASSIFICATIONS},
        "black": {c: 0 for c in CLASSIFICATIONS},
    }
    accuracy_sum: dict[str, float] = {"white": 0.0, "black": 0.0}
    accuracy_n: dict[str, int] = {"white": 0, "black": 0}

    with mgr.lease() as engine:
        # Analyze the starting position once; its result is reused for move 1.
        current = _analyse_board(engine, board, depth)
        initial_eval_white = _round_pawns(_to_white_pov(current["score_stm"], board.turn))
        eval_history: list[float] = [initial_eval_white]
        initial_pv_san: list[str] = list(current["pv_san"])
        initial_pv_uci: list[str] = list(current["pv_uci"])
        initial_best_uci = current["pv_uci"][0] if current["pv_uci"] else None
        initial_best_san = current["pv_san"][0] if current["pv_san"] else None
        initial_mate_white: Optional[int] = current["mate_white"]

        for idx, move in enumerate(moves):
            if cancel_event is not None and cancel_event.is_set():
                raise AnalysisCancelledError()

            ply = idx + 1
            mover_color = board.turn
            player = "white" if mover_color == chess.WHITE else "black"
            move_number = board.fullmove_number
            san = board.san(move)
            played_uci = move.uci()
            fen_before = board.fen()

            best_move_obj: Optional[chess.Move] = current.get("best_move")
            if best_move_obj is not None and best_move_obj not in board.legal_moves:
                best_move_obj = None
            best_move_uci = best_move_obj.uci() if best_move_obj else None
            best_move_san = board.san(best_move_obj) if best_move_obj else None
            pv_before = list(current["pv_san"])
            pv_uci_before = list(current["pv_uci"])

            score_before_mover = int(current["score_stm"])
            score_before_white = _to_white_pov(score_before_mover, mover_color)
            mate_before_white: Optional[int] = current["mate_white"]

            # Push on the SAME board object to preserve UCI move history (repetition/50-move).
            board.push(move)

            after = _analyse_board(engine, board, depth)
            score_after_stm = int(after["score_stm"])
            score_after_mover = -score_after_stm  # opponent is now to move
            score_after_white = _to_white_pov(score_after_stm, board.turn)

            # Centipawn loss from the mover's point of view (never opponent's).
            cpl = max(0, score_before_mover - score_after_mover)
            cpl = int(min(cpl, MATE_SCORE_CP * 2))
            is_best = best_move_uci is not None and played_uci == best_move_uci
            classification = classify_cpl(cpl, is_best)

            # Accuracy from mover win-probability drop (bounded CPL input inside model).
            win_before = _win_percent(score_before_mover)
            win_after = _win_percent(score_after_mover)
            win_loss = max(0.0, win_before - win_after)
            accuracy_sum[player] += _move_accuracy_from_win_loss(win_loss)
            accuracy_n[player] += 1
            counts[player][classification] += 1

            eval_after_pawns = _round_pawns(score_after_white)
            eval_history.append(eval_after_pawns)

            analysis.append(
                {
                    "ply": ply,
                    "moveNumber": move_number,
                    "player": player,
                    "san": san,
                    "uci": played_uci,
                    "fen": board.fen(),
                    "fenBefore": fen_before,
                    "evaluation": eval_after_pawns,
                    "evaluationBefore": _round_pawns(score_before_white),
                    "mate": after["mate_white"],
                    "mateBefore": mate_before_white,
                    "bestMove": best_move_san,
                    "bestMoveUci": best_move_uci,
                    "classification": classification,
                    "centipawnLoss": cpl,
                    "pv": pv_before,
                    "pvUci": pv_uci_before,
                    "pvAfter": list(after["pv_san"]),
                    "pvAfterUci": list(after["pv_uci"]),
                    "depth": depth,
                }
            )

            current = after
            if progress_cb is not None:
                progress_cb(ply, total_plies, san)

    accuracy_white = (
        round(accuracy_sum["white"] / accuracy_n["white"], 1) if accuracy_n["white"] else 100.0
    )
    accuracy_black = (
        round(accuracy_sum["black"] / accuracy_n["black"], 1) if accuracy_n["black"] else 100.0
    )

    return {
        "success": True,
        "engine": {
            "name": "Stockfish",
            "depth": depth,
            "pvLength": PV_LENGTH,
            "mateScoreCp": MATE_SCORE_CP,
            "analysisMode": "single-pass-depth-per-position",
        },
        "game": meta,
        "initialEvaluation": initial_eval_white,
        "initialMate": initial_mate_white,
        "initialBestMove": initial_best_san,
        "initialBestMoveUci": initial_best_uci,
        "initialPv": initial_pv_san,
        "initialPvUci": initial_pv_uci,
        "analysis": analysis,
        "evalHistory": eval_history,
        "accuracy": {"white": accuracy_white, "black": accuracy_black},
        "counts": counts,
    }
