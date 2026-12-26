import { formatEval } from "@/lib/chessUtils";

export interface EvalBarProps {
  /** Evaluation in pawns from White's point of view (positive = White better). */
  evaluation: number;
  mate: number | null;
}

export function EvalBar({ evaluation, mate }: EvalBarProps) {
  // White on top, black on bottom (per spec). Sigmoid-like linear map capped to ±10 pawns.
  let whiteShare = Math.max(4, Math.min(96, 50 + 50 * (evaluation / 10)));
  if (mate !== null && mate !== undefined) {
    whiteShare = evaluation >= 0 ? 97 : 3;
  }

  const whiteLeads = evaluation >= 0;
  const label =
    mate !== null && mate !== undefined
      ? formatEval(evaluation, mate, { plusSign: false })
      : (Object.is(evaluation, -0) ? 0 : evaluation).toFixed(1).replace(/^-0\.0$/, "0.0");

  return (
    <div
      className="relative w-7 sm:w-8 shrink-0 self-stretch flex flex-col rounded-[4px] overflow-hidden border border-black/40 bg-[#262421]"
      role="meter"
      aria-label={`White advantage evaluation bar: ${label}`}
      aria-valuemin={-10}
      aria-valuemax={10}
      aria-valuenow={Number(Math.max(-10, Math.min(10, evaluation)).toFixed(2))}
      title={`Stockfish evaluation (White perspective): ${formatEval(evaluation, mate)}`}
    >
      {/* White portion (top) */}
      <div
        className="w-full bg-[#eeeed2] transition-[height] duration-200 ease-out"
        style={{ height: `${whiteShare}%` }}
      />
      {/* Black portion (bottom) */}
      <div className="w-full flex-1 bg-[#2b2927]" />

      {/* Score readout anchored at the leading side's end */}
      <div
        className={`absolute left-0 right-0 flex justify-center font-mono text-[9px] sm:text-[9.5px] font-semibold tabular leading-tight py-0.5 transition-[top,bottom] duration-200 ${
          whiteLeads
            ? "top-0 bg-[#eeeed2] text-[#1c1b19]"
            : "bottom-0 bg-[#2b2927] text-[#f0ebe6]"
        }`}
      >
        {label}
      </div>
    </div>
  );
}
