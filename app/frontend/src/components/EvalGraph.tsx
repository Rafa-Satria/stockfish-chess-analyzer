import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent } from "react";
import type { MoveAnalysis } from "@/types/analysis";
import { CLASSIFICATION_STYLES } from "@/lib/constants";
import { formatEval } from "@/lib/chessUtils";

export interface EvalGraphProps {
  evalHistory: number[];
  analysis: MoveAnalysis[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
  getMate?: (ply: number) => number | null;
}

const PAD_LEFT = 30;
const PAD_RIGHT = 10;
const PAD_TOP = 12;
const PAD_BOTTOM = 22;
const CLAMP_PAWNS = 10;

export function EvalGraph({
  evalHistory,
  analysis,
  currentPly,
  onSelectPly,
  getMate,
}: EvalGraphProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(680);
  const [hoverPly, setHoverPly] = useState<number | null>(null);
  const height = 158;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setWidth(Math.max(260, Math.floor(el.clientWidth)));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const totalPlies = Math.max(1, evalHistory.length - 1);
  const plotW = Math.max(50, width - PAD_LEFT - PAD_RIGHT);
  const plotH = height - PAD_TOP - PAD_BOTTOM;
  const midY = PAD_TOP + plotH / 2;

  const xOf = (ply: number) => PAD_LEFT + (ply / totalPlies) * plotW;
  const yOf = (val: number) => {
    const clamped = Math.max(-CLAMP_PAWNS, Math.min(CLAMP_PAWNS, val));
    return midY - (clamped / CLAMP_PAWNS) * (plotH / 2);
  };

  const points = useMemo(
    () => evalHistory.map((val, ply) => ({ x: xOf(ply), y: yOf(val), val, ply })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [evalHistory, width, totalPlies]
  );

  const linePath = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const areaPath = `${linePath} L${xOf(evalHistory.length - 1).toFixed(1)},${midY.toFixed(1)} L${PAD_LEFT},${midY.toFixed(1)} Z`;

  const plyFromClientX = (clientX: number): number => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    const px = clientX - rect.left - PAD_LEFT;
    const ply = Math.round((px / plotW) * totalPlies);
    return Math.max(0, Math.min(evalHistory.length - 1, ply));
  };

  const handleClick = (e: MouseEvent<SVGSVGElement>) => {
    onSelectPly(plyFromClientX(e.clientX));
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      onSelectPly(Math.min(evalHistory.length - 1, currentPly + 1));
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      onSelectPly(Math.max(0, currentPly - 1));
    } else if (e.key === "Home") {
      e.preventDefault();
      onSelectPly(0);
    } else if (e.key === "End") {
      e.preventDefault();
      onSelectPly(evalHistory.length - 1);
    }
  };

  // Full-move tick labels along x axis
  const ticks: { x: number; label: string }[] = [];
  const stepFullMoves = totalPlies > 160 ? 30 : totalPlies > 80 ? 20 : totalPlies > 30 ? 10 : 5;
  for (let fm = 1; fm <= Math.ceil(totalPlies / 2); fm += stepFullMoves) {
    const ply = fm * 2 - 1;
    if (ply <= totalPlies) ticks.push({ x: xOf(ply), label: String(fm) });
  }

  const currentItem = currentPly > 0 ? analysis[currentPly - 1] : null;
  const currentEval = evalHistory[currentPly] ?? 0;
  const currentMate = getMate ? getMate(currentPly) : null;

  const hoverItem = hoverPly !== null && hoverPly > 0 ? analysis[hoverPly - 1] : null;
  const hoverEval = hoverPly !== null ? evalHistory[hoverPly] ?? 0 : 0;

  return (
    <div className="rounded-panel border border-line bg-panel px-3 pt-2.5 pb-2">
      <div className="flex items-center justify-between gap-2 mb-1 flex-wrap">
        <div className="text-xs font-semibold uppercase tracking-wider text-muted">Evaluation graph</div>
        <div className="flex items-center gap-3 text-xs text-muted font-mono tabular">
          <span className="flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-full bg-[#e7c541]" />Inacc</span>
          <span className="flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-full bg-[#e69138]" />Mistake</span>
          <span className="flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-full bg-[#e05d5d]" />Blunder</span>
        </div>
      </div>

      <div
        ref={containerRef}
        className="relative w-full select-none focus-visible:outline-2 focus-visible:outline-brand rounded"
        tabIndex={0}
        role="slider"
        aria-label="Evaluation graph. Use arrow keys to step moves, Home and End to jump."
        aria-valuemin={0}
        aria-valuemax={Math.max(0, evalHistory.length - 1)}
        aria-valuenow={currentPly}
        onKeyDown={handleKeyDown}
      >
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="block cursor-crosshair"
          onClick={handleClick}
          onMouseMove={(e) => setHoverPly(plyFromClientX(e.clientX))}
          onMouseLeave={() => setHoverPly(null)}
        >
          <defs>
            <linearGradient id="evalAreaFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#eeeed2" stopOpacity="0.26" />
              <stop offset="50%" stopColor="#eeeed2" stopOpacity="0.05" />
              <stop offset="100%" stopColor="#eeeed2" stopOpacity="0.16" />
            </linearGradient>
          </defs>

          {/* Grid lines */}
          {[10, 5, 0, -5, -10].map((v) => (
            <g key={v}>
              <line
                x1={PAD_LEFT}
                x2={width - PAD_RIGHT}
                y1={yOf(v)}
                y2={yOf(v)}
                stroke={v === 0 ? "#6b6760" : "#35332f"}
                strokeWidth={v === 0 ? 1.2 : 1}
              />
              <text
                x={PAD_LEFT - 6}
                y={yOf(v) + 3.5}
                textAnchor="end"
                fontSize={9.5}
                fill="#9b958c"
                fontFamily="IBM Plex Mono, monospace"
              >
                {v > 0 ? `+${v}` : v}
              </text>
            </g>
          ))}

          <path d={areaPath} fill="url(#evalAreaFill)" />
          <path d={linePath} fill="none" stroke="#f0ebe6" strokeWidth={1.8} strokeLinejoin="round" />

          {ticks.map((t) => (
            <text
              key={t.label}
              x={t.x}
              y={height - 5}
              textAnchor="middle"
              fontSize={9.5}
              fill="#9b958c"
              fontFamily="IBM Plex Mono, monospace"
            >
              {t.label}
            </text>
          ))}

          {/* Classification markers (clickable individually) */}
          {analysis.map((m) => {
            if (m.classification !== "Blunder" && m.classification !== "Mistake" && m.classification !== "Inaccuracy") {
              return null;
            }
            const cx = xOf(m.ply);
            const cy = yOf(m.evaluation);
            const dotColor = CLASSIFICATION_STYLES[m.classification].dot;
            return (
              <circle
                key={m.ply}
                cx={cx}
                cy={cy}
                r={m.classification === "Blunder" ? 4 : 3.2}
                fill={dotColor}
                stroke="#262421"
                strokeWidth={1.2}
                style={{ cursor: "pointer" }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectPly(m.ply);
                }}
              >
                <title>{`${m.moveNumber}${m.player === "white" ? "." : "..."} ${m.san} — ${m.classification} (${m.centipawnLoss} cp)`}</title>
              </circle>
            );
          })}

          {hoverPly !== null && (
            <line
              x1={xOf(hoverPly)}
              x2={xOf(hoverPly)}
              y1={PAD_TOP}
              y2={height - PAD_BOTTOM}
              stroke="#81b64c"
              strokeOpacity={0.45}
              strokeDasharray="3 3"
            />
          )}

          <line
            x1={xOf(currentPly)}
            x2={xOf(currentPly)}
            y1={PAD_TOP - 2}
            y2={height - PAD_BOTTOM}
            stroke="#81b64c"
            strokeWidth={1.8}
          />
          <circle cx={xOf(currentPly)} cy={yOf(currentEval)} r={4.5} fill="#81b64c" stroke="#1c1b19" strokeWidth={1.5} />
        </svg>

        {hoverPly !== null && (
          <div
            className="pointer-events-none absolute -top-1 z-20 rounded border border-line bg-[#1c1b19] px-2.5 py-1.5 text-xs font-mono shadow-lg whitespace-nowrap"
            style={{
              left: Math.max(70, Math.min(width - 90, xOf(hoverPly))),
              transform: "translate(-50%, -100%)",
            }}
          >
            <div className="text-ink font-semibold">
              {hoverPly === 0
                ? "Start position"
                : `${hoverItem ? `${hoverItem.moveNumber}${hoverItem.player === "white" ? "." : "..."} ${hoverItem.san}` : `Ply ${hoverPly}`}`}
            </div>
            <div className="text-muted">
              Eval {formatEval(hoverEval, getMate ? getMate(hoverPly) : null)}
              {hoverItem ? ` · ${hoverItem.classification}` : ""}
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between text-xs font-mono text-muted pt-0.5 border-t border-lineSoft tabular">
        <span>
          {currentPly === 0 || !currentItem
            ? "Start position"
            : `Ply ${currentPly} · ${currentItem.moveNumber}${currentItem.player === "white" ? "." : "..."} ${currentItem.san}`}
        </span>
        <span className={currentEval >= 0 ? "text-ink" : "text-dim"}>
          Eval {formatEval(currentEval, currentMate)}
        </span>
      </div>
    </div>
  );
}
