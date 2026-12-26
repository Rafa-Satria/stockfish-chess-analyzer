import { ExternalLink } from "lucide-react";
import type { AnalysisResult, Classification, PlayerColor } from "@/types/analysis";
import { ALL_CLASSIFICATIONS, CLASSIFICATION_STYLES } from "@/lib/constants";

export interface SummaryPanelProps {
  result: AnalysisResult;
  onJumpToClassification: (cls: Classification, player: PlayerColor) => void;
}

function formatTimeControl(tc: string | null | undefined): string {
  if (!tc) return "";
  if (tc.includes("/")) return tc.startsWith("1/") ? "Daily / Correspondence" : tc;
  const m = tc.match(/^(\d+)(?:\+(\d+))?$/);
  if (m) {
    const base = Number(m[1]);
    const inc = m[2] ? Number(m[2]) : 0;
    if (base >= 60 && base % 60 === 0) return `${base / 60}${inc ? ` + ${inc}` : ""} min`;
    return `${base}s${inc ? ` + ${inc}s` : ""}`;
  }
  return tc;
}

export function SummaryPanel({ result, onJumpToClassification }: SummaryPanelProps) {
  const { game, accuracy, counts } = result;
  const tc = formatTimeControl(game.timeControl);

  const countBtn = (cls: Classification, player: PlayerColor, n: number) => (
    <button
      type="button"
      disabled={n === 0}
      onClick={() => onJumpToClassification(cls, player)}
      title={n > 0 ? `Jump to next ${player} ${cls.toLowerCase()} move` : `No ${cls.toLowerCase()} moves for ${player}`}
      className={`min-w-[44px] min-h-[32px] rounded px-2 font-mono text-xs tabular transition-colors ${
        n > 0
          ? "bg-panel2 text-ink hover:ring-1 hover:ring-brand border border-line"
          : "text-dim/50 cursor-default"
      }`}
    >
      {n}
    </button>
  );

  return (
    <div className="space-y-3">
      <div className="rounded-panel border border-line bg-panel p-3.5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted">Game</span>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-semibold text-ink bg-panel2 border border-line px-2 py-0.5 rounded">
              {game.result}
            </span>
            {game.sourceUrl && (
              <a
                href={game.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-brand hover:text-brand-hover min-h-[32px]"
                title="Open original game on Chess.com"
              >
                Chess.com <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-3.5 h-3.5 shrink-0 rounded-[3px] bg-[#eeeed2] border border-black/30" />
              <span className="font-medium text-ink truncate">{game.white}</span>
            </div>
            <div className="font-mono text-xs text-muted shrink-0 tabular">
              {game.whiteRating ?? ""}
              <span className="ml-2 font-semibold text-ink">{accuracy.white.toFixed(1)}%</span>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-3.5 h-3.5 shrink-0 rounded-[3px] bg-[#3c3a37] border border-[#6b6760]" />
              <span className="font-medium text-ink truncate">{game.black}</span>
            </div>
            <div className="font-mono text-xs text-muted shrink-0 tabular">
              {game.blackRating ?? ""}
              <span className="ml-2 font-semibold text-ink">{accuracy.black.toFixed(1)}%</span>
            </div>
          </div>
        </div>

        <div className="mt-3 pt-2.5 border-t border-lineSoft flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-dim">
          <span>{game.date}</span>
          {tc && <><span>·</span><span className="font-mono">{tc}</span></>}
          {game.eco && <><span>·</span><span className="font-mono text-muted">{game.eco}</span></>}
        </div>

        {/* Accuracy bars */}
        <div className="mt-3 grid grid-cols-2 gap-3">
          {(["white", "black"] as PlayerColor[]).map((p) => (
            <div key={p} className="rounded bg-[#1c1b19] border border-lineSoft p-2.5">
              <div className="text-[11px] text-muted capitalize">{p} accuracy</div>
              <div className="font-mono text-xl font-semibold text-ink tabular leading-tight mt-0.5">
                {accuracy[p].toFixed(1)}
                <span className="text-xs text-muted font-normal ml-0.5">/100</span>
              </div>
              <div className="mt-2 h-1.5 rounded-full bg-panel2 overflow-hidden">
                <div className="h-full bg-brand transition-[width] duration-300" style={{ width: `${Math.max(0, Math.min(100, accuracy[p]))}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-panel border border-line bg-panel p-3.5">
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted">Move quality</span>
          <span className="text-[10px] text-dim">Click a count to jump</span>
        </div>
        <div className="grid grid-cols-[1fr_3.2rem_3.2rem] items-center gap-y-1.5 text-xs">
          <span className="text-[10px] uppercase text-dim font-semibold">Class</span>
          <span className="text-center text-[10px] uppercase text-dim font-semibold">W</span>
          <span className="text-center text-[10px] uppercase text-dim font-semibold">B</span>
          {ALL_CLASSIFICATIONS.map((cls) => {
            const s = CLASSIFICATION_STYLES[cls];
            return (
              <div key={cls} className="contents">
                <span className="flex items-center gap-2 py-0.5 text-ink">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: s.dot }}
                  />
                  {s.label}
                </span>
                <div className="flex justify-center">{countBtn(cls, "white", counts.white[cls] || 0)}</div>
                <div className="flex justify-center">{countBtn(cls, "black", counts.black[cls] || 0)}</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
