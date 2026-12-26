import { useEffect, useMemo, useRef, useState } from "react";
import type { Classification, MoveAnalysis } from "@/types/analysis";
import { CLASSIFICATION_STYLES } from "@/lib/constants";
import { formatEval } from "@/lib/chessUtils";

type FilterKey = "all" | "blunder" | "mistake" | "inaccuracy";

export interface MoveListProps {
  analysis: MoveAnalysis[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
}

function Badge({ cls }: { cls: Classification }) {
  const s = CLASSIFICATION_STYLES[cls];
  return (
    <span
      className="inline-flex items-center rounded px-1.5 py-[1px] text-[10px] font-semibold leading-4 whitespace-nowrap"
      style={{ backgroundColor: s.bg, color: s.text, border: `1px solid ${s.border}` }}
      title={cls}
    >
      {s.shortLabel}
    </span>
  );
}

export function MoveList({ analysis, currentPly, onSelectPly }: MoveListProps) {
  const [filter, setFilter] = useState<FilterKey>("all");
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<Record<number, HTMLButtonElement | null>>({});

  const moveCounts = useMemo(() => {
    const c = { blunder: 0, mistake: 0, inaccuracy: 0 };
    for (const m of analysis) {
      if (m.classification === "Blunder") c.blunder++;
      else if (m.classification === "Mistake") c.mistake++;
      else if (m.classification === "Inaccuracy") c.inaccuracy++;
    }
    return c;
  }, [analysis]);

  const rows = useMemo(() => {
    const grouped: { moveNumber: number; white?: MoveAnalysis; black?: MoveAnalysis }[] = [];
    for (const m of analysis) {
      let row = grouped[grouped.length - 1];
      if (!row || row.moveNumber !== m.moveNumber) {
        row = { moveNumber: m.moveNumber };
        grouped.push(row);
      }
      if (m.player === "white") row.white = m;
      else row.black = m;
    }

    if (filter === "all") return grouped.map((r) => ({ ...r, dimWhite: false, dimBlack: false }));
    const match = (m?: MoveAnalysis) => {
      if (!m) return false;
      if (filter === "blunder") return m.classification === "Blunder";
      if (filter === "mistake") return m.classification === "Mistake" || m.classification === "Blunder";
      return (
        m.classification === "Inaccuracy" ||
        m.classification === "Mistake" ||
        m.classification === "Blunder"
      );
    };
    return grouped
      .filter((r) => match(r.white) || match(r.black))
      .map((r) => ({
        ...r,
        dimWhite: Boolean(r.white && !match(r.white)),
        dimBlack: Boolean(r.black && !match(r.black)),
      }));
  }, [analysis, filter]);

  // Scroll only the move-list container (never the whole page).
  useEffect(() => {
    const container = containerRef.current;
    const active =
      buttonRefs.current[currentPly] ||
      (currentPly > 0 ? buttonRefs.current[analysis[currentPly - 1]?.ply] : null);
    if (!container || !active) return;
    const cTop = container.scrollTop;
    const cBottom = cTop + container.clientHeight;
    const elTop = active.offsetTop;
    const elBottom = elTop + active.offsetHeight;
    if (elTop < cTop) container.scrollTop = Math.max(0, elTop - 8);
    else if (elBottom > cBottom) container.scrollTop = elBottom - container.clientHeight + 8;
  }, [currentPly, analysis]);

  const selected = currentPly > 0 ? analysis[currentPly - 1] : null;

  const renderMoveButton = (m: MoveAnalysis | undefined, dim: boolean) => {
    if (!m) {
      return <div className="min-h-[44px] flex items-center px-2 text-dim font-mono text-xs">…</div>;
    }
    if (dim) {
      return (
        <div className="min-h-[44px] flex items-center px-2 text-dim/60 font-mono text-xs" title="Outside selected filter">
          {m.san}
        </div>
      );
    }
    const active = currentPly === m.ply;
    return (
      <div className="relative group">
        <button
          type="button"
          ref={(el) => {
            buttonRefs.current[m.ply] = el;
          }}
          onClick={() => onSelectPly(m.ply)}
          aria-current={active ? "true" : undefined}
          aria-label={`Move ${m.moveNumber} ${m.player}: ${m.san}, ${m.classification}, loss ${m.centipawnLoss} centipawns`}
          className={`w-full min-h-[44px] flex items-center justify-between gap-1 rounded px-2 py-1.5 text-left transition-colors duration-150 ${
            active
              ? "bg-panel2 ring-1 ring-brand text-ink"
              : "hover:bg-panel2/80 text-ink"
          }`}
        >
          <span className="font-mono text-[13px] font-medium">{m.san}</span>
          <Badge cls={m.classification} />
        </button>
        {/* Hover/focus detail tooltip */}
        <div className="pointer-events-none absolute left-0 right-0 bottom-full mb-1 z-30 hidden group-hover:block group-focus-within:block rounded border border-line bg-[#1c1b19] px-2.5 py-2 text-xs shadow-xl">
          <div className="font-semibold text-ink mb-0.5">
            {m.moveNumber}{m.player === "white" ? "." : "..."} {m.san} — {m.classification}
          </div>
          <div className="font-mono text-[11px] text-muted">
            Loss {m.centipawnLoss} cp · Eval {formatEval(m.evaluation, m.mate)}
          </div>
          {m.bestMove && m.bestMove !== m.san && (
            <div className="font-mono text-[11px] text-[#9bd66b]">Best: {m.bestMove}</div>
          )}
          {m.pv.length > 0 && (
            <div className="font-mono text-[11px] text-muted truncate">PV: {m.pv.join(" ")}</div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col rounded-panel border border-line bg-panel overflow-hidden">
      <div className="px-3 pt-2.5 pb-2 border-b border-lineSoft space-y-2">
        <span className="block text-xs font-semibold uppercase tracking-wider text-muted">Moves</span>
        <div className="flex items-center gap-1 flex-wrap">
          {(
            [
              { key: "all", label: `All (${analysis.length})` },
              { key: "inaccuracy", label: `Inacc+ (${moveCounts.inaccuracy})` },
              { key: "mistake", label: `Mistakes+ (${moveCounts.mistake})` },
              { key: "blunder", label: `Blunders (${moveCounts.blunder})` },
            ] as { key: FilterKey; label: string }[]
          ).map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              aria-pressed={filter === f.key}
              className={`min-h-[32px] rounded px-2 text-[11px] font-medium transition-colors ${
                filter === f.key
                  ? "bg-brand text-brand-ink font-semibold"
                  : "bg-panel2 text-muted hover:text-ink border border-line"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-[2.4rem_1fr_1fr] px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-dim border-b border-lineSoft bg-panel">
        <span>#</span>
        <span className="px-2 flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-[2px] bg-[#eeeed2] inline-block border border-black/40" /> White
        </span>
        <span className="px-2 flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-[2px] bg-[#3c3a37] inline-block border border-[#6b6760]" /> Black
        </span>
      </div>

      <div ref={containerRef} className="relative max-h-[360px] xl:max-h-[420px] overflow-y-auto px-2 py-1">
        {rows.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted">
            No moves match this filter. Click <button type="button" onClick={() => setFilter("all")} className="text-brand underline underline-offset-2">All</button> to reset.
          </div>
        ) : (
          rows.map((row) => (
            <div key={`${row.moveNumber}-${row.white?.ply ?? 0}`} className="grid grid-cols-[2.4rem_1fr_1fr] items-center">
              <span className="font-mono text-xs text-dim tabular">{row.moveNumber}.</span>
              {renderMoveButton(row.white, Boolean(row.dimWhite))}
              {renderMoveButton(row.black, Boolean(row.dimBlack))}
            </div>
          ))
        )}
      </div>

      {/* Persistent selected-move detail (also serves touch devices without hover) */}
      <div className="border-t border-lineSoft bg-[#211f1d] px-3 py-2 text-xs min-h-[68px]">
        {selected ? (
          <div className="space-y-0.5 font-mono text-[11.5px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-ink font-semibold">
                {selected.moveNumber}{selected.player === "white" ? "." : "..."} {selected.san} · {selected.classification}
              </span>
              <span className="text-muted tabular">Loss {selected.centipawnLoss} cp</span>
            </div>
            <div className="text-muted">
              Best: <span className="text-[#9bd66b]">{selected.bestMove ?? "—"}</span>
              <span className="mx-2 text-dim">|</span>
              Eval {formatEval(selected.evaluation, selected.mate)}
            </div>
            <div className="text-muted truncate" title={selected.pv.join(" ")}>
              Best line: {selected.pv.length ? selected.pv.join(" ") : "—"}
            </div>
          </div>
        ) : (
          <div className="text-muted">Start position — click any move to inspect centipawn loss, best move, and line.</div>
        )}
      </div>
    </div>
  );
}
