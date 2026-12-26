import { useMemo } from "react";
import type { CSSProperties } from "react";
import { Chessboard, defaultArrowOptions } from "react-chessboard";
import type { Arrow } from "react-chessboard";
import type { Classification } from "@/types/analysis";
import { BOARD_THEMES, CLASSIFICATION_STYLES } from "@/lib/constants";
import type { BoardThemeKey } from "@/lib/constants";

export interface ChessBoardProps {
  fen: string;
  orientation: "white" | "black";
  playedMoveUci: string | null;
  bestMoveUci: string | null;
  classification: Classification | null;
  showBestArrow: boolean;
  showPlayedArrow: boolean;
  boardTheme: BoardThemeKey;
  previewMode?: boolean;
}

export function ChessBoard({
  fen,
  orientation,
  playedMoveUci,
  bestMoveUci,
  classification,
  showBestArrow,
  showPlayedArrow,
  boardTheme,
  previewMode = false,
}: ChessBoardProps) {
  const theme = BOARD_THEMES[boardTheme];

  const arrows = useMemo<Arrow[]>(() => {
    const result: Arrow[] = [];
    const hasPlayed = Boolean(playedMoveUci && playedMoveUci.length >= 4);
    const hasBest = Boolean(bestMoveUci && bestMoveUci.length >= 4);

    // Green = engine best move; colored arrow = what was actually played.
    if (showBestArrow && hasBest && bestMoveUci) {
      result.push({
        startSquare: bestMoveUci.slice(0, 2),
        endSquare: bestMoveUci.slice(2, 4),
        color: "#15803d",
      });
    }
    if (showPlayedArrow && hasPlayed && playedMoveUci) {
      const sameAsBest = bestMoveUci === playedMoveUci;
      if (!sameAsBest || !showBestArrow) {
        const color =
          classification && classification !== "Best" && classification !== "Excellent"
            ? CLASSIFICATION_STYLES[classification].arrow
            : "#15803d";
        result.push({
          startSquare: playedMoveUci.slice(0, 2),
          endSquare: playedMoveUci.slice(2, 4),
          color,
        });
      }
    }
    return result;
  }, [bestMoveUci, playedMoveUci, classification, showBestArrow, showPlayedArrow]);

  const squareStyles = useMemo<Record<string, CSSProperties>>(() => {
    const styles: Record<string, CSSProperties> = {};
    if (!previewMode && playedMoveUci && playedMoveUci.length >= 4) {
      styles[playedMoveUci.slice(0, 2)] = { backgroundColor: "rgba(255, 214, 64, 0.42)" };
      styles[playedMoveUci.slice(2, 4)] = { backgroundColor: "rgba(255, 214, 64, 0.42)" };
    }
    return styles;
  }, [playedMoveUci, previewMode]);

  return (
    <div className="w-full aspect-square select-none overflow-hidden rounded-[4px] border border-black/30 shadow-none">
      <Chessboard
        options={{
          id: "main-board",
          position: fen,
          boardOrientation: orientation,
          allowDragging: false,
          allowDrawingArrows: false,
          showNotation: true,
          animationDurationInMs: 150,
          arrows,
          arrowOptions: {
            ...defaultArrowOptions,
            opacity: 0.9,
            arrowLengthReducerDenominator: 9,
          },
          lightSquareStyle: { backgroundColor: theme.light },
          darkSquareStyle: { backgroundColor: theme.dark },
          boardStyle: {
            width: "100%",
            aspectRatio: "1 / 1",
            borderRadius: "0px",
          },
          squareStyles,
        }}
      />
    </div>
  );
}
