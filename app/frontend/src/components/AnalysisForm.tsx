import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { AlertCircle, ChevronDown, ChevronUp, Link2, Loader2, Swords, X, FileText } from "lucide-react";
import type { JobRequest } from "@/types/analysis";
import { validatePgnClient, validateUrlClient } from "@/lib/chessUtils";

export interface FormErrorInfo {
  message: string;
  hint?: string;
  code?: string;
}

export interface AnalysisFormProps {
  inputMode: "url" | "pgn";
  onInputModeChange: (mode: "url" | "pgn") => void;
  isRunning: boolean;
  progress: { current: number; total: number; percent: number; label: string } | null;
  stage: string;
  error: FormErrorInfo | null;
  onClearError: () => void;
  onSubmitJob: (req: JobRequest) => void;
  onCancelJob: () => void;
  samplePgn: string;
  stockfishAvailable: boolean | null;
  onRetryStockfish: () => void;
}

const DEPTH_OPTIONS = [
  { value: 12, label: "Depth 12 · Fast" },
  { value: 15, label: "Depth 15 · Quick" },
  { value: 18, label: "Depth 18 · Balanced" },
  { value: 20, label: "Depth 20 · Standard" },
  { value: 24, label: "Depth 24 · Deep" },
];

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

export function AnalysisForm({
  inputMode,
  onInputModeChange,
  isRunning,
  progress,
  stage,
  error,
  onClearError,
  onSubmitJob,
  onCancelJob,
  samplePgn,
  stockfishAvailable,
  onRetryStockfish,
}: AnalysisFormProps) {
  const [url, setUrl] = useState("");
  const [pgn, setPgn] = useState("");
  const [username, setUsername] = useState("");
  const [year, setYear] = useState("");
  const [month, setMonth] = useState("");
  const [depth, setDepth] = useState(20);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const usernameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (error?.code === "GAME_NOT_FOUND") {
      setShowAdvanced(true);
    }
  }, [error]);

  const activeError: FormErrorInfo | null = localError
    ? { message: localError }
    : error;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (isRunning) return;
    setLocalError(null);
    onClearError();

    const yNum = year.trim() ? Number(year.trim()) : undefined;
    const mNum = month ? Number(month) : undefined;
    if ((yNum === undefined) !== (mNum === undefined)) {
      setLocalError("Fill in both year and month for archive lookup, or leave both blank.");
      setShowAdvanced(true);
      return;
    }
    if (yNum !== undefined && (yNum < 1990 || yNum > 2100)) {
      setLocalError("Year must be between 1990 and 2100.");
      setShowAdvanced(true);
      return;
    }

    if (inputMode === "url") {
      if (username.trim() && !/^[A-Za-z0-9_-]{1,25}$/.test(username.trim())) {
        setLocalError("Username must be 1–25 characters (letters, numbers, - or _).");
        setShowAdvanced(true);
        return;
      }
      const err = validateUrlClient(url);
      if (err) {
        setLocalError(err);
        return;
      }
      onSubmitJob({
        url: url.trim(),
        ...(username.trim() ? { username: username.trim() } : {}),
        ...(yNum !== undefined && mNum !== undefined ? { year: yNum, month: mNum } : {}),
        depth,
      });
    } else {
      const err = validatePgnClient(pgn);
      if (err) {
        setLocalError(err);
        return;
      }
      onSubmitJob({ pgn, depth });
    }
  };

  const shownPercent = stage === "fetching" && !progress?.total ? 6 : progress?.percent ?? 0;

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-panel border border-line bg-panel p-4"
      noValidate
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="text-sm font-semibold text-ink whitespace-nowrap">New game analysis</h2>
        <label className="flex items-center gap-1.5 text-xs text-muted" title="Higher depth is stronger and more accurate, but takes longer per position">
          <span className="sr-only">Stockfish analysis depth</span>
          <select
            value={depth}
            onChange={(e) => setDepth(Number(e.target.value))}
            disabled={isRunning}
            aria-label="Stockfish depth"
            className="min-h-[36px] rounded border border-line bg-panel2 px-1.5 py-1 text-xs font-mono text-ink focus:border-brand shrink-0"
          >
            {DEPTH_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </label>
      </div>

      {stockfishAvailable === false && (
        <div className="mb-3 rounded border border-[#6b3b38] bg-[#2c211f] p-2.5 text-xs" role="alert">
          <p className="font-semibold text-[#f27d7d]">Stockfish not found on the backend.</p>
          <p className="text-muted mt-0.5">Install Stockfish and point STOCKFISH_PATH in .env to it.</p>
          <button
            type="button"
            onClick={onRetryStockfish}
            className="mt-2 min-h-[32px] rounded bg-panel2 border border-line px-2.5 font-medium text-ink hover:border-brand"
          >
            Retry engine check
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-1 p-1 rounded-md bg-[#1c1b19] border border-lineSoft mb-3" role="tablist" aria-label="Input method">
        <button
          type="button"
          role="tab"
          aria-selected={inputMode === "url"}
          onClick={() => { onInputModeChange("url"); setLocalError(null); }}
          className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded text-xs font-semibold transition-colors ${
            inputMode === "url" ? "bg-panel2 text-ink shadow-xs" : "text-muted hover:text-ink"
          }`}
        >
          <Link2 className="w-3.5 h-3.5" aria-hidden="true" /> Chess.com URL
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={inputMode === "pgn"}
          onClick={() => { onInputModeChange("pgn"); setLocalError(null); }}
          className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded text-xs font-semibold transition-colors ${
            inputMode === "pgn" ? "bg-panel2 text-ink shadow-xs" : "text-muted hover:text-ink"
          }`}
        >
          <FileText className="w-3.5 h-3.5" aria-hidden="true" /> Paste PGN
        </button>
      </div>

      {inputMode === "url" ? (
        <div>
          <label htmlFor="chesscom-url" className="block text-xs font-medium text-muted mb-1.5">
            Chess.com game URL
          </label>
          <input
            id="chesscom-url"
            type="text"
            inputMode="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            disabled={isRunning}
            placeholder="https://www.chess.com/game/live/123456789"
            autoComplete="off"
            spellCheck={false}
            className="w-full min-h-[44px] rounded-md border border-line bg-[#1c1b19] px-3 py-2 text-sm font-mono text-ink placeholder:text-dim/70 focus:border-brand disabled:opacity-60"
          />
          <p className="mt-1.5 text-[11.5px] leading-snug text-dim">
            Supports live, daily, and analysis links. Add a player’s username below if you only have an ID link.
          </p>
        </div>
      ) : (
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="pgn-input" className="text-xs font-medium text-muted">Game PGN</label>
            <button
              type="button"
              disabled={isRunning}
              onClick={() => { setPgn(""); setLocalError(null); }}
              className="min-h-[28px] text-[11px] text-muted hover:text-ink disabled:opacity-50"
            >
              Clear
            </button>
          </div>
          <textarea
            id="pgn-input"
            value={pgn}
            onChange={(e) => setPgn(e.target.value)}
            disabled={isRunning}
            rows={6}
            spellCheck={false}
            placeholder={'[Event "Live Chess"]\n[White "player1"]\n[Black "player2"]\n\n1. e4 e5 2. Nf3 ...'}
            className="w-full rounded-md border border-line bg-[#1c1b19] px-3 py-2 font-mono text-xs text-ink placeholder:text-dim/60 focus:border-brand disabled:opacity-60"
          />
        </div>
      )}

      {/* Advanced PubAPI lookup options */}
      <div className="mt-2.5">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          aria-expanded={showAdvanced}
          className="min-h-[36px] flex items-center gap-1 text-xs font-medium text-muted hover:text-ink"
        >
          {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          Username &amp; archive month lookup (optional)
        </button>
        {showAdvanced && (
          <div className="mt-1.5 grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div className="sm:col-span-1">
              <label htmlFor="cc-username" className="sr-only">Chess.com username</label>
              <input
                id="cc-username"
                ref={usernameRef}
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={isRunning}
                placeholder="Username"
                autoComplete="off"
                className="w-full min-h-[40px] rounded border border-line bg-[#1c1b19] px-2.5 text-xs text-ink placeholder:text-dim"
              />
            </div>
            <div>
              <label htmlFor="cc-year" className="sr-only">Game year</label>
              <input
                id="cc-year"
                type="number"
                min={1990}
                max={2100}
                value={year}
                onChange={(e) => setYear(e.target.value)}
                disabled={isRunning}
                placeholder="Year (e.g. 2024)"
                className="w-full min-h-[40px] rounded border border-line bg-[#1c1b19] px-2.5 text-xs font-mono text-ink placeholder:text-dim"
              />
            </div>
            <div>
              <label htmlFor="cc-month" className="sr-only">Game month</label>
              <select
                id="cc-month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                disabled={isRunning}
                className="w-full min-h-[40px] rounded border border-line bg-[#1c1b19] px-2 text-xs text-ink"
              >
                <option value="">Month</option>
                {MONTHS.map((m, i) => (
                  <option key={m} value={String(i + 1).padStart(2, "0")}>{m}</option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>

      {activeError && (
        <div className="mt-3 rounded-md border border-[#6b3b38] bg-[#2c211f] p-3 text-xs" role="alert">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-[#f27d7d] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-[#f27d7d]">{activeError.message}</p>
              {activeError.hint && <p className="mt-1 text-muted leading-relaxed">{activeError.hint}</p>}
              <div className="mt-2.5 flex flex-wrap gap-2">
                {inputMode === "url" && (
                  <>
                    <button
                      type="button"
                      onClick={() => { setShowAdvanced(true); setTimeout(() => usernameRef.current?.focus(), 0); }}
                      className="min-h-[36px] rounded bg-panel2 border border-line px-2.5 font-medium text-ink hover:border-brand"
                    >
                      Add player username
                    </button>
                    <button
                      type="button"
                      onClick={() => { onInputModeChange("pgn"); setLocalError(null); onClearError(); }}
                      className="min-h-[36px] rounded bg-brand px-2.5 font-semibold text-brand-ink hover:bg-brand-hover"
                    >
                      Switch to Paste PGN
                    </button>
                  </>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => { setLocalError(null); onClearError(); }}
              aria-label="Dismiss error"
              className="min-h-[28px] min-w-[28px] flex items-center justify-center text-muted hover:text-ink"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {isRunning && (
        <div className="mt-3 rounded-md border border-line bg-[#1c1b19] p-3" aria-live="polite">
          <div className="flex items-center justify-between text-xs mb-2">
            <span className="text-ink font-medium">
              {stage === "fetching"
                ? "Fetching game from Chess.com…"
                : stage === "queued"
                  ? "Queued for engine…"
                  : progress?.label || "Running Stockfish…"}
            </span>
            <span className="font-mono text-brand tabular font-semibold">{shownPercent}%</span>
          </div>
          <div className="h-2 w-full rounded-full bg-panel2 overflow-hidden">
            <div
              className={`h-full bg-brand transition-[width] duration-200 ease-out ${
                stage === "fetching" && !progress?.total ? "animate-pulse" : ""
              }`}
              style={{ width: `${Math.max(4, shownPercent)}%` }}
            />
          </div>
          <p className="mt-2 text-[11px] text-dim">
            Depth {depth} Stockfish search runs locally on your backend CPU. You can cancel at any time.
          </p>
        </div>
      )}

      <div className="mt-4 flex items-center gap-2">
        {!isRunning ? (
          <>
            <button
              type="submit"
              disabled={stockfishAvailable === false}
              className="flex-1 min-h-[44px] rounded-md bg-brand px-4 text-sm font-semibold text-brand-ink hover:bg-brand-hover active:brightness-95 transition-colors disabled:opacity-50 disabled:hover:bg-brand"
            >
              {inputMode === "url" ? "Analyze game" : "Analyze PGN"}
            </button>
            <button
              type="button"
              onClick={() => {
                setLocalError(null);
                onClearError();
                onInputModeChange("pgn");
                setPgn(samplePgn);
                onSubmitJob({ pgn: samplePgn, depth });
              }}
              disabled={stockfishAvailable === false}
              title="Analyze Paul Morphy's Opera Game (1858) as a demo"
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-md border border-line bg-panel2 px-3 text-xs font-semibold text-ink hover:border-brand disabled:opacity-50 transition-colors"
            >
              <Swords className="w-3.5 h-3.5 text-brand" aria-hidden="true" /> Sample game
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onCancelJob}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-md border border-[#6b3b38] bg-[#2c211f] px-4 text-sm font-semibold text-[#f27d7d] hover:bg-[#3b2927] transition-colors"
          >
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Cancel analysis
          </button>
        )}
      </div>
    </form>
  );
}
