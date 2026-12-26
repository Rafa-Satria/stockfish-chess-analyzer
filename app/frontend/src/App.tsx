import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpDown,
  ChevronsLeft,
  ChevronsRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Keyboard,
  Pause,
  Play,
} from "lucide-react";
import { Chess } from "chess.js";

import type {
  AnalysisResult,
  Classification,
  HealthResponse,
  JobRequest,
  PlayerColor,
} from "@/types/analysis";
import { ApiError, cancelJob, createJob, getHealth, getJob } from "@/lib/api";
import {
  BOARD_THEMES,
  CLASSIFICATION_THRESHOLDS_TEXT,
  CLASSIFICATION_STYLES,
  SAMPLE_PGN,
} from "@/lib/constants";
import type { BoardThemeKey } from "@/lib/constants";
import {
  findInitialPly,
  formatEval,
  getMaterialBalance,
} from "@/lib/chessUtils";

import { AnalysisForm } from "@/components/AnalysisForm";
import type { FormErrorInfo } from "@/components/AnalysisForm";
import { ChessBoard } from "@/components/ChessBoard";
import { EvalBar } from "@/components/EvalBar";
import { EvalGraph } from "@/components/EvalGraph";
import { EngineLines } from "@/components/EngineLines";
import { MoveList } from "@/components/MoveList";
import { SummaryPanel } from "@/components/SummaryPanel";
import { ShortcutsDialog } from "@/components/ShortcutsDialog";

const STORAGE_KEY = "cpl_analyzer_last_result_v1";

function computeSamplePreviewFen(): string {
  const c = new Chess();
  const moves = [
    "e4", "e5", "Nf3", "d6", "d4", "Bg4", "dxe5", "Bxf3",
    "Qxf3", "dxe5", "Bc4", "Nf6", "Qb3", "Qe7", "Nc3", "c6",
    "Bg5", "b5", "Nxb5", "cxb5", "Bxb5+", "Nbd7", "O-O-O",
  ];
  for (const m of moves) {
    try {
      c.move(m);
    } catch {
      break;
    }
  }
  return c.fen();
}

function loadSavedResult(): AnalysisResult | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AnalysisResult;
    if (parsed && parsed.game && Array.isArray(parsed.analysis) && parsed.analysis.length > 0) {
      return parsed;
    }
  } catch {
    // Corrupted or unavailable storage -> ignore.
  }
  return null;
}

export default function App() {
  const initialSaved = useMemo(() => loadSavedResult(), []);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthChecking, setHealthChecking] = useState(false);
  const [result, setResult] = useState<AnalysisResult | null>(initialSaved);
  const [inputMode, setInputMode] = useState<"url" | "pgn">("url");

  const [isRunning, setIsRunning] = useState(false);
  const [jobStage, setJobStage] = useState("idle");
  const [progress, setProgress] = useState<{
    current: number;
    total: number;
    percent: number;
    label: string;
  } | null>(null);
  const [formError, setFormError] = useState<FormErrorInfo | null>(null);
  const [notice, setNotice] = useState<string | null>(
    initialSaved ? "Restored your previous analysis from this browser." : null
  );
  const [formOpen, setFormOpen] = useState(!initialSaved);

  const [currentPly, setCurrentPly] = useState<number>(() =>
    initialSaved ? findInitialPly(initialSaved.analysis) : 0
  );
  const [viewMode, setViewMode] = useState<"after" | "before">("after");
  const [orientation, setOrientation] = useState<"white" | "black">("white");
  const [showBestArrow, setShowBestArrow] = useState(true);
  const [showPlayedArrow, setShowPlayedArrow] = useState(true);
  const [boardTheme, setBoardTheme] = useState<BoardThemeKey>("green");
  const [isPlaying, setIsPlaying] = useState(false);
  const [previewFen, setPreviewFen] = useState<string | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const jobIdRef = useRef<string | null>(null);
  const pollTokenRef = useRef(0);

  const stockfishAvailable = health ? health.stockfish.available : null;

  const refreshHealth = useCallback(async () => {
    setHealthChecking(true);
    try {
      const h = await getHealth();
      setHealth(h);
    } catch {
      setHealth(null);
    } finally {
      setHealthChecking(false);
    }
  }, []);

  useEffect(() => {
    void refreshHealth();
  }, [refreshHealth]);

  // Persist last completed analysis locally so page reloads don't lose a 1-minute run.
  useEffect(() => {
    if (!result) return;
    try {
      const serialized = JSON.stringify(result);
      if (serialized.length < 3_500_000) localStorage.setItem(STORAGE_KEY, serialized);
    } catch {
      // Quota exceeded or storage disabled -> non-fatal.
    }
  }, [result]);

  const handleSubmitJob = useCallback(async (req: JobRequest) => {
    setFormError(null);
    setNotice(null);
    setIsRunning(true);
    setJobStage("queued");
    setProgress(null);
    setFormOpen(true);

    if (jobIdRef.current) {
      void cancelJob(jobIdRef.current);
      jobIdRef.current = null;
    }
    const token = ++pollTokenRef.current;

    try {
      const id = await createJob(req);
      if (token !== pollTokenRef.current) {
        void cancelJob(id);
        return;
      }
      jobIdRef.current = id;

      while (token === pollTokenRef.current) {
        const st = await getJob(id);
        if (token !== pollTokenRef.current) return;
        setJobStage(st.stage);
        setProgress(st.progress);

        if (st.status === "completed" && st.result) {
          setResult(st.result);
          setCurrentPly(findInitialPly(st.result.analysis));
          setViewMode("after");
          setPreviewFen(null);
          setIsPlaying(false);
          setIsRunning(false);
          jobIdRef.current = null;
          return;
        }
        if (st.status === "failed") {
          setFormError({
            message: st.error || "Analysis failed.",
            hint: st.hint || undefined,
            code: st.errorCode || undefined,
          });
          setIsRunning(false);
          jobIdRef.current = null;
          if (st.errorCode === "STOCKFISH_MISSING") void refreshHealth();
          return;
        }
        if (st.status === "cancelled") {
          setIsRunning(false);
          setJobStage("idle");
          setNotice("Analysis cancelled.");
          jobIdRef.current = null;
          return;
        }

        await new Promise((resolve) => setTimeout(resolve, 450));
      }
    } catch (err) {
      if (token !== pollTokenRef.current) return;
      setIsRunning(false);
      setJobStage("idle");
      jobIdRef.current = null;
      if (err instanceof ApiError) {
        setFormError({ message: err.message, hint: err.hint, code: err.code });
      } else {
        setFormError({
          message:
            "Could not reach the analysis backend. Make sure FastAPI is running (uvicorn main:app --port 8000).",
        });
      }
    }
  }, [refreshHealth]);

  const handleCancelJob = useCallback(async () => {
    pollTokenRef.current += 1;
    const id = jobIdRef.current;
    jobIdRef.current = null;
    if (id) await cancelJob(id);
    setIsRunning(false);
    setJobStage("idle");
    setNotice("Analysis cancelled.");
  }, []);

  // Stop background job polling cleanly when leaving the page.
  useEffect(() => {
    return () => {
      pollTokenRef.current += 1;
      if (jobIdRef.current) void cancelJob(jobIdRef.current);
    };
  }, []);

  const maxPly = result ? result.analysis.length : 0;

  const selectPly = useCallback((ply: number) => {
    if (!result) return;
    const clamped = Math.max(0, Math.min(result.analysis.length, ply));
    setIsPlaying(false);
    setPreviewFen(null);
    setCurrentPly(clamped);
  }, [result]);

  // Autoplay timer
  useEffect(() => {
    if (!isPlaying || !result) return;
    const id = window.setInterval(() => {
      setCurrentPly((prev) => {
        if (prev >= result.analysis.length) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 1200);
    return () => window.clearInterval(id);
  }, [isPlaying, result]);

  const toggleAutoplay = useCallback(() => {
    if (!result) return;
    setPreviewFen(null);
    if (!isPlaying && currentPly >= result.analysis.length) {
      setCurrentPly(0);
    }
    setViewMode("after");
    setIsPlaying((v) => !v);
  }, [result, isPlaying, currentPly]);

  const toggleFlip = useCallback(() => {
    setOrientation((o) => (o === "white" ? "black" : "white"));
  }, []);

  const toggleViewMode = useCallback(() => {
    if (!result || currentPly === 0) return;
    setPreviewFen(null);
    setViewMode((v) => (v === "after" ? "before" : "after"));
  }, [result, currentPly]);

  // Global keyboard shortcuts (skipped while typing in inputs or when dialog is open).
  useEffect(() => {
    if (shortcutsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!result) return;

      if (e.key === "ArrowRight") {
        e.preventDefault();
        selectPly(currentPly + 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        selectPly(currentPly - 1);
      } else if (e.key === "Home") {
        e.preventDefault();
        selectPly(0);
      } else if (e.key === "End") {
        e.preventDefault();
        selectPly(result.analysis.length);
      } else if (e.key === " ") {
        e.preventDefault();
        toggleAutoplay();
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        toggleFlip();
      } else if (e.key === "b" || e.key === "B") {
        e.preventDefault();
        toggleViewMode();
      } else if (e.key === "Escape") {
        setPreviewFen(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [result, currentPly, shortcutsOpen, selectPly, toggleAutoplay, toggleFlip, toggleViewMode]);

  const handleJumpToClassification = useCallback(
    (cls: Classification, player: PlayerColor) => {
      if (!result) return;
      const matches = result.analysis.filter(
        (m) => m.classification === cls && m.player === player
      );
      if (!matches.length) return;
      const next = matches.find((m) => m.ply > currentPly) || matches[0];
      selectPly(next.ply);
    },
    [result, currentPly, selectPly]
  );

  const getMateForPly = useCallback(
    (ply: number): number | null => {
      if (!result) return null;
      if (ply <= 0) return result.initialMate;
      return result.analysis[ply - 1]?.mate ?? null;
    },
    [result]
  );

  const handlePreviewPosition = useCallback((fen: string | null) => {
    setPreviewFen(fen);
    if (fen) setIsPlaying(false);
  }, []);

  // Derived position for current selection + before/after view mode
  const currentItem = result && currentPly > 0 ? result.analysis[currentPly - 1] : null;
  const isBefore = Boolean(currentItem && viewMode === "before");

  const displayFen = result
    ? currentItem
      ? isBefore
        ? currentItem.fenBefore
        : currentItem.fen
      : result.game.initialFen
    : "";

  const displayEval = result
    ? currentItem
      ? isBefore
        ? currentItem.evaluationBefore
        : currentItem.evaluation
      : result.initialEvaluation
    : 0;

  const displayMate = result
    ? currentItem
      ? isBefore
        ? currentItem.mateBefore
        : currentItem.mate
      : result.initialMate
    : null;

  const displayPv = result
    ? currentItem
      ? isBefore
        ? currentItem.pv
        : currentItem.pvAfter
      : result.initialPv
    : [];

  const bestMoveUciForBoard = currentItem ? currentItem.bestMoveUci : result?.initialBestMoveUci ?? null;
  const playedMoveUciForBoard = currentItem ? currentItem.uci : null;

  const boardFen = previewFen || displayFen;
  const materialBalance = useMemo(
    () => (boardFen ? getMaterialBalance(boardFen) : 0),
    [boardFen]
  );

  const turnToMove = useMemo(() => {
    try {
      return new Chess(boardFen).turn() === "w" ? "white" : "black";
    } catch {
      return "white";
    }
  }, [boardFen]);

  const topColor: PlayerColor = orientation === "white" ? "black" : "white";
  const bottomColor: PlayerColor = orientation === "white" ? "white" : "black";

  const renderPlayerStrip = (color: PlayerColor) => {
    if (!result) return null;
    const isWhite = color === "white";
    const name = isWhite ? result.game.white : result.game.black;
    const rating = isWhite ? result.game.whiteRating : result.game.blackRating;
    const lead = isWhite ? materialBalance : -materialBalance;
    const isTurn = !previewFen && turnToMove === color;

    return (
      <div className="flex items-center justify-between gap-2 py-1 px-0.5 min-h-[36px]">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-3.5 h-3.5 rounded-[3px] shrink-0 ${
              isWhite ? "bg-[#eeeed2] border border-black/40" : "bg-[#2b2927] border border-[#6b6760]"
            }`}
          />
          <span className="font-semibold text-sm text-ink truncate">{name}</span>
          {rating !== null && <span className="font-mono text-xs text-muted tabular">({rating})</span>}
          {lead > 0 && (
            <span className="font-mono text-xs text-[#9bd66b] bg-[#353b28] border border-[#4b5936] rounded px-1.5 tabular">
              +{lead}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 text-[11px] font-mono text-dim shrink-0">
          {isTurn && (
            <span className="inline-flex items-center gap-1 text-brand">
              <span className="w-1.5 h-1.5 rounded-full bg-brand" /> to move
            </span>
          )}
          {result.accuracy[color].toFixed(1)}% acc
        </div>
      </div>
    );
  };

  const boardContextLabel = currentItem
    ? isBefore
      ? `Best continuation BEFORE ${currentItem.moveNumber}${currentItem.player === "white" ? "." : "..."} ${currentItem.san}`
      : `Engine continuation AFTER ${currentItem.moveNumber}${currentItem.player === "white" ? "." : "..."} ${currentItem.san}`
    : "Best continuation from the starting position";

  const engineNameLabel = health?.stockfish.name || "Stockfish";

  return (
    <div className="min-h-dvh bg-app text-ink flex flex-col">
      {/* Top bar */}
      <header className="sticky top-0 z-40 border-b border-line bg-app/95 backdrop-blur-sm">
        <div className="max-w-[1840px] mx-auto px-3 sm:px-5 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img src="/icon.svg" alt="" className="w-8 h-8 rounded-md shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-bold tracking-tight text-ink truncate">
                  Stockfish Chess Analyzer
                </h1>
                <span className="hidden md:inline-flex rounded bg-[#353b28] border border-[#4b5936] px-1.5 py-0.5 text-[10px] font-semibold text-[#9bd66b]">
                  Engine only · No AI
                </span>
              </div>
              <p className="hidden sm:block text-[11px] text-dim leading-tight">Depth-based review of Chess.com games &amp; PGNs</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {result && (
              <button
                type="button"
                onClick={() => {
                  setFormOpen(true);
                  setTimeout(() => {
                    document.getElementById("analysis-form-section")?.scrollIntoView({
                      behavior: "smooth",
                      block: "start",
                    });
                  }, 50);
                }}
                className="min-h-[40px] rounded-md border border-line bg-panel px-3 text-xs font-semibold text-ink hover:border-brand"
              >
                New game
              </button>
            )}
            <button
              type="button"
              onClick={() => void refreshHealth()}
              disabled={healthChecking}
              title={
                health?.stockfish.available
                  ? `${engineNameLabel} at ${health.stockfish.path} · Threads ${health.stockfish.threads} · Hash ${health.stockfish.hashMb}MB (click to re-check)`
                  : health?.stockfish.message || "Checking Stockfish status…"
              }
              className="min-h-[40px] inline-flex items-center gap-2 rounded-md border border-line bg-panel px-2.5 text-xs font-medium text-ink hover:border-brand disabled:opacity-70"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  stockfishAvailable === true
                    ? "bg-brand"
                    : stockfishAvailable === false
                      ? "bg-[#e05d5d]"
                      : "bg-[#e7c541] animate-pulse"
                }`}
              />
              <span className="hidden sm:inline">
                {stockfishAvailable === true
                  ? `${engineNameLabel} · ready`
                  : stockfishAvailable === false
                    ? "Stockfish offline"
                    : "Checking engine…"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-md border border-line bg-panel text-muted hover:text-ink hover:border-brand"
            >
              <Keyboard className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main content */}
      {result ? (
        <main className="flex-1 w-full max-w-[1840px] mx-auto px-3 sm:px-5 py-4">
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(285px,310px)_minmax(0,1fr)_minmax(320px,370px)] gap-4 items-start">
            {/* Center / board column (first on mobile) */}
            <div className="order-1 lg:order-2 space-y-3 min-w-0">
              {notice && (
                <div className="flex items-center justify-between gap-2 rounded-md border border-line bg-panel px-3 py-2 text-xs text-muted">
                  <span>{notice}</span>
                  <button type="button" onClick={() => setNotice(null)} className="text-ink hover:text-brand font-medium">
                    Dismiss
                  </button>
                </div>
              )}

              <div className="rounded-panel border border-line bg-panel p-2 sm:p-3 mx-auto w-full lg:max-w-[min(100%,calc(100dvh-300px))]">
                {renderPlayerStrip(topColor)}
                <div className="flex items-stretch gap-2 sm:gap-2.5">
                  <EvalBar evaluation={displayEval} mate={displayMate} />
                  <div className="flex-1 min-w-0 relative">
                    <ChessBoard
                      fen={boardFen}
                      orientation={orientation}
                      playedMoveUci={playedMoveUciForBoard}
                      bestMoveUci={bestMoveUciForBoard}
                      classification={currentItem ? currentItem.classification : null}
                      showBestArrow={showBestArrow && !previewFen}
                      showPlayedArrow={showPlayedArrow && !previewFen}
                      boardTheme={boardTheme}
                      previewMode={Boolean(previewFen)}
                    />
                    {previewFen && (
                      <div className="absolute top-2 left-2 right-2 z-20 flex items-center justify-between gap-2 rounded bg-[#1c1b19]/95 border border-brand/60 px-2.5 py-1.5 text-xs">
                        <span className="text-ink font-medium">Engine line preview</span>
                        <button
                          type="button"
                          onClick={() => setPreviewFen(null)}
                          className="min-h-[28px] rounded bg-brand px-2 font-semibold text-brand-ink"
                        >
                          Back to game
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                {renderPlayerStrip(bottomColor)}
              </div>

              {/* Board controls */}
              <div className="rounded-panel border border-line bg-panel p-2 sm:px-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => selectPly(0)}
                    disabled={currentPly === 0}
                    aria-label="Jump to starting position"
                    title="Start (Home)"
                    className="min-w-[40px] min-h-[44px] flex items-center justify-center rounded text-muted hover:text-ink hover:bg-panel2 disabled:opacity-35"
                  >
                    <ChevronsLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => selectPly(currentPly - 1)}
                    disabled={currentPly === 0}
                    aria-label="Previous move"
                    title="Previous (←)"
                    className="min-w-[40px] min-h-[44px] flex items-center justify-center rounded text-muted hover:text-ink hover:bg-panel2 disabled:opacity-35"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={toggleAutoplay}
                    aria-label={isPlaying ? "Pause playback" : "Play game moves"}
                    title="Play / pause (Space)"
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded bg-brand text-brand-ink hover:bg-brand-hover"
                  >
                    {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => selectPly(currentPly + 1)}
                    disabled={currentPly >= maxPly}
                    aria-label="Next move"
                    title="Next (→)"
                    className="min-w-[40px] min-h-[44px] flex items-center justify-center rounded text-muted hover:text-ink hover:bg-panel2 disabled:opacity-35"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => selectPly(maxPly)}
                    disabled={currentPly >= maxPly}
                    aria-label="Jump to final position"
                    title="End (End)"
                    className="min-w-[40px] min-h-[44px] flex items-center justify-center rounded text-muted hover:text-ink hover:bg-panel2 disabled:opacity-35"
                  >
                    <ChevronsRight className="w-4 h-4" />
                  </button>
                  <span className="ml-1 font-mono text-xs text-muted tabular hidden sm:inline">
                    {currentPly}/{maxPly}
                  </span>
                </div>

                <div className="flex items-center flex-wrap gap-1.5">
                  {/* Before / After position toggle */}
                  <div className="flex items-center rounded bg-[#1c1b19] border border-lineSoft p-0.5" role="group" aria-label="Position timing">
                    <button
                      type="button"
                      disabled={currentPly === 0}
                      onClick={() => { if (viewMode !== "before") toggleViewMode(); }}
                      aria-pressed={isBefore}
                      title="Show position before the selected move was played (B)"
                      className={`min-h-[34px] px-2 rounded text-[11px] font-semibold disabled:opacity-40 ${
                        isBefore ? "bg-panel2 text-ink" : "text-muted hover:text-ink"
                      }`}
                    >
                      Before
                    </button>
                    <button
                      type="button"
                      disabled={currentPly === 0}
                      onClick={() => { if (viewMode !== "after") toggleViewMode(); }}
                      aria-pressed={!isBefore}
                      title="Show position after the selected move (B)"
                      className={`min-h-[34px] px-2 rounded text-[11px] font-semibold disabled:opacity-40 ${
                        !isBefore ? "bg-panel2 text-ink" : "text-muted hover:text-ink"
                      }`}
                    >
                      After
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={toggleFlip}
                    title="Flip board orientation (F)"
                    className="min-h-[38px] inline-flex items-center gap-1 rounded border border-line bg-panel2 px-2 text-xs font-medium text-ink hover:border-brand"
                  >
                    <ArrowUpDown className="w-3.5 h-3.5 text-muted" /> Flip
                  </button>
                </div>

                <div className="flex items-center flex-wrap gap-2 w-full sm:w-auto pt-1.5 sm:pt-0 border-t sm:border-t-0 border-lineSoft">
                  <button
                    type="button"
                    onClick={() => setShowBestArrow((v) => !v)}
                    aria-pressed={showBestArrow}
                    className={`min-h-[36px] inline-flex items-center gap-1.5 rounded px-2 text-xs font-medium border ${
                      showBestArrow
                        ? "border-[#4b5936] bg-[#353b28] text-[#9bd66b]"
                        : "border-line bg-panel2 text-muted"
                    }`}
                  >
                    <span className="w-3 h-0.5 bg-[#15803d] inline-block" /> Best arrow
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPlayedArrow((v) => !v)}
                    aria-pressed={showPlayedArrow}
                    className={`min-h-[36px] inline-flex items-center gap-1.5 rounded px-2 text-xs font-medium border ${
                      showPlayedArrow
                        ? "border-[#4b5936] bg-[#353b28] text-[#9bd66b]"
                        : "border-line bg-panel2 text-muted"
                    }`}
                  >
                    <span
                      className="w-3 h-0.5 inline-block"
                      style={{
                        backgroundColor:
                          currentItem &&
                          currentItem.classification !== "Best" &&
                          currentItem.classification !== "Excellent"
                            ? CLASSIFICATION_STYLES[currentItem.classification].arrow
                            : "#15803d",
                      }}
                    />
                    Played arrow
                  </button>
                  <div className="flex items-center gap-1 ml-1" role="group" aria-label="Board color theme">
                    {(Object.keys(BOARD_THEMES) as BoardThemeKey[]).map((key) => {
                      const t = BOARD_THEMES[key];
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setBoardTheme(key)}
                          aria-pressed={boardTheme === key}
                          aria-label={`Board theme ${t.label}`}
                          title={`${t.label} board`}
                          className={`min-w-[36px] min-h-[36px] rounded flex items-center justify-center ${
                            boardTheme === key ? "ring-2 ring-brand" : "hover:bg-panel2"
                          }`}
                        >
                          <span
                            className="w-4 h-4 rounded-[2px] border border-black/40 block"
                            style={{ backgroundColor: t.dark }}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <EvalGraph
                evalHistory={result.evalHistory}
                analysis={result.analysis}
                currentPly={currentPly}
                onSelectPly={selectPly}
                getMate={getMateForPly}
              />

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-dim px-0.5 font-mono">
                <span>
                  {isBefore
                    ? `Viewing position BEFORE move (eval ${formatEval(displayEval, displayMate)})`
                    : `Viewing position AFTER move (eval ${formatEval(displayEval, displayMate)})`}
                </span>
                <span>Depth {result.engine.depth} · Green arrow = best · Colored arrow = played</span>
              </div>
            </div>

            {/* Right column: engine lines + move list */}
            <div className="order-2 lg:order-3 space-y-3 min-w-0">
              <EngineLines
                positionFen={displayFen}
                pv={displayPv}
                evaluation={displayEval}
                mate={displayMate}
                depth={result.engine.depth}
                contextLabel={boardContextLabel}
                onPreviewPosition={handlePreviewPosition}
              />
              <MoveList analysis={result.analysis} currentPly={currentPly} onSelectPly={selectPly} />
            </div>

            {/* Left column: input + summary */}
            <div className="order-3 lg:order-1 space-y-3 min-w-0" id="analysis-form-section">
              <div>
                <button
                  type="button"
                  onClick={() => setFormOpen((v) => !v)}
                  aria-expanded={formOpen}
                  className="w-full min-h-[44px] rounded-panel border border-line bg-panel px-3.5 flex items-center justify-between text-sm font-semibold text-ink hover:border-brand mb-2"
                >
                  <span>New analysis</span>
                  {formOpen ? <ChevronUp className="w-4 h-4 text-muted" /> : <ChevronDown className="w-4 h-4 text-muted" />}
                </button>
                {formOpen && (
                  <AnalysisForm
                    inputMode={inputMode}
                    onInputModeChange={setInputMode}
                    isRunning={isRunning}
                    progress={progress}
                    stage={jobStage}
                    error={formError}
                    onClearError={() => setFormError(null)}
                    onSubmitJob={(req) => void handleSubmitJob(req)}
                    onCancelJob={() => void handleCancelJob()}
                    samplePgn={SAMPLE_PGN}
                    stockfishAvailable={stockfishAvailable}
                    onRetryStockfish={() => void refreshHealth()}
                  />
                )}
              </div>
              <SummaryPanel result={result} onJumpToClassification={handleJumpToClassification} />
            </div>
          </div>
        </main>
      ) : (
        /* Landing / setup state — no results yet */
        <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-5 py-6 sm:py-10">
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] gap-6 items-start">
            <div className="space-y-4">
              <div className="space-y-1.5">
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink">
                  Game review powered purely by Stockfish.
                </h2>
                <p className="text-sm sm:text-base text-muted max-w-xl">
                  Paste a Chess.com game link or PGN. Your backend runs Stockfish at depth 20 on every position — no LLM, no cloud AI API, no guesswork.
                </p>
              </div>

              <AnalysisForm
                inputMode={inputMode}
                onInputModeChange={setInputMode}
                isRunning={isRunning}
                progress={progress}
                stage={jobStage}
                error={formError}
                onClearError={() => setFormError(null)}
                onSubmitJob={(req) => void handleSubmitJob(req)}
                onCancelJob={() => void handleCancelJob()}
                samplePgn={SAMPLE_PGN}
                stockfishAvailable={stockfishAvailable}
                onRetryStockfish={() => void refreshHealth()}
              />

              {notice && (
                <div className="rounded-md border border-line bg-panel px-3 py-2 text-xs text-muted flex justify-between gap-2">
                  <span>{notice}</span>
                  <button type="button" onClick={() => setNotice(null)} className="text-ink hover:text-brand">Dismiss</button>
                </div>
              )}
            </div>

            <div className="space-y-4 min-w-0">
              <div className="rounded-panel border border-line bg-panel p-3 sm:p-4">
                <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wider text-muted">Sample position preview</div>
                    <div className="text-xs text-dim">Morphy vs. Duke Karl &amp; Count Isouard · Paris Opera, 1858</div>
                  </div>
                  <span className="font-mono text-[11px] text-muted">Board preview</span>
                </div>
                <div className="max-w-[480px] mx-auto">
                  <ChessBoard
                    fen={computeSamplePreviewFen()}
                    orientation="white"
                    playedMoveUci={null}
                    bestMoveUci={null}
                    classification={null}
                    showBestArrow={false}
                    showPlayedArrow={false}
                    boardTheme="green"
                  />
                </div>
                <p className="mt-3 text-xs text-muted text-center">
                  Click <strong className="text-ink">Sample game</strong> to run real Stockfish on this 17-move miniature (~33 positions).
                </p>
              </div>

              <div className="rounded-panel border border-line bg-panel p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted mb-2.5">
                  Move classification thresholds (centipawn loss)
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {CLASSIFICATION_THRESHOLDS_TEXT.map(({ cls, range }) => {
                    const s = CLASSIFICATION_STYLES[cls];
                    return (
                      <div
                        key={cls}
                        className="flex items-center justify-between rounded px-2.5 py-1.5 text-xs"
                        style={{ backgroundColor: s.bg, border: `1px solid ${s.border}` }}
                      >
                        <span className="font-semibold" style={{ color: s.text }}>{cls}</span>
                        <span className="font-mono text-[11px]" style={{ color: s.text }}>{range}</span>
                      </div>
                    );
                  })}
                </div>
                <ul className="mt-3 space-y-1 text-xs text-muted list-disc pl-4">
                  <li>CPL is measured in the <strong className="text-ink">mover’s point of view</strong> before vs. after the move.</li>
                  <li>Each position is analyzed once at your chosen depth and reused for the next move’s baseline.</li>
                  <li>Accuracy uses a win-probability model (0–100). Best move arrows come from Stockfish PV.</li>
                </ul>
              </div>
            </div>
          </div>
        </main>
      )}

      <footer className="border-t border-line py-3 px-4 text-center text-[11px] text-dim">
        Local Stockfish analysis only · No LLM or external AI APIs · Not affiliated with Chess.com
      </footer>

      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}
