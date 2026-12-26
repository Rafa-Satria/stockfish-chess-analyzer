import { useEffect, useState } from "react";
import { Cpu, RotateCcw } from "lucide-react";
import { applySanMoves, formatEval } from "@/lib/chessUtils";

export interface EngineLinesProps {
  positionFen: string;
  pv: string[];
  evaluation: number;
  mate: number | null;
  depth: number;
  contextLabel: string;
  onPreviewPosition: (fen: string | null) => void;
}

export function EngineLines({
  positionFen,
  pv,
  evaluation,
  mate,
  depth,
  contextLabel,
  onPreviewPosition,
}: EngineLinesProps) {
  const [previewCount, setPreviewCount] = useState(0);
  const pvKey = pv.join(" ");

  useEffect(() => {
    setPreviewCount(0);
    onPreviewPosition(null);
  }, [positionFen, pvKey, onPreviewPosition]);

  const previewTo = (count: number) => {
    if (count <= 0) {
      setPreviewCount(0);
      onPreviewPosition(null);
      return;
    }
    const fen = applySanMoves(positionFen, pv, count);
    if (fen) {
      setPreviewCount(count);
      onPreviewPosition(fen);
    }
  };

  return (
    <div className="rounded-panel border border-line bg-panel p-3">
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted">
          <Cpu className="w-3.5 h-3.5 text-brand" aria-hidden="true" />
          <span>Engine Lines</span>
        </div>
        <div className="flex items-center gap-1.5 font-mono text-xs tabular">
          <span className="rounded bg-panel2 border border-line px-1.5 py-0.5 text-muted">Depth {depth}</span>
          <span
            className={`rounded px-2 py-0.5 font-semibold ${
              evaluation >= 0 ? "bg-[#eeeed2] text-[#1c1b19]" : "bg-[#3c3a37] text-[#f0ebe6]"
            }`}
          >
            {formatEval(evaluation, mate)}
          </span>
        </div>
      </div>

      <p className="text-xs text-muted mb-2">{contextLabel}</p>

      {pv.length === 0 ? (
        <p className="text-sm text-dim py-1">Terminal position — no continuation line available.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5 font-mono text-xs">
            {pv.map((san, idx) => {
              const active = previewCount > idx;
              return (
                <button
                  key={`${idx}-${san}`}
                  type="button"
                  onClick={() => previewTo(idx + 1)}
                  aria-pressed={active}
                  className={`min-h-[36px] px-2.5 py-1 rounded border transition-colors ${
                    active
                      ? "bg-[#353b28] border-brand text-[#b8ee8b]"
                      : "bg-panel2 border-line text-ink hover:border-brand/70"
                  }`}
                  title={`Preview Stockfish line through move ${idx + 1}: ${san}`}
                >
                  {san}
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 mt-2.5 text-[11px] text-dim">
            <span>{previewCount > 0 ? `Previewing PV move ${previewCount} of ${pv.length}` : "Click a line move to preview it on the board"}</span>
            {previewCount > 0 ? (
              <button
                type="button"
                onClick={() => previewTo(0)}
                className="inline-flex items-center gap-1 text-brand hover:text-brand-hover font-medium min-h-[32px] px-1.5"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" /> Reset board
              </button>
            ) : (
              <button
                type="button"
                onClick={() => previewTo(pv.length)}
                className="text-brand hover:text-brand-hover font-medium min-h-[32px] px-1.5"
              >
                Play full line
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
