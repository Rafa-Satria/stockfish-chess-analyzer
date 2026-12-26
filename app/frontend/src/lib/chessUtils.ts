import { Chess } from "chess.js";

export function formatEval(
  pawns: number,
  mate: number | null | undefined,
  opts?: { plusSign?: boolean }
): string {
  const plus = opts?.plusSign !== false;
  if (mate !== null && mate !== undefined) {
    if (mate === 0) return "Mate";
    return mate > 0 ? `+M${mate}` : `-M${Math.abs(mate)}`;
  }
  const clean = Object.is(pawns, -0) ? 0 : pawns;
  if (Math.abs(clean) < 0.005) return "0.00";
  const sign = clean > 0 && plus ? "+" : "";
  return `${sign}${clean.toFixed(2)}`;
}

export function validatePgnClient(pgn: string): string | null {
  if (!pgn.trim()) return "Paste a PGN or switch to the Chess.com URL tab.";
  const chess = new Chess();
  try {
    chess.loadPgn(pgn);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid PGN syntax.";
    return `Invalid PGN: ${msg.slice(0, 180)}`;
  }
  if (chess.history().length === 0) {
    return "PGN contains no moves to analyze.";
  }
  const variantMatch = pgn.match(/\[Variant\s+"([^"]+)"\]/i);
  if (variantMatch && !/^standard$/i.test(variantMatch[1].trim())) {
    return `Only standard chess games are supported (found variant "${variantMatch[1]}").`;
  }
  return null;
}

export function validateUrlClient(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return "Enter a Chess.com game URL or switch to Paste PGN.";
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(withScheme);
    const host = u.hostname.toLowerCase();
    if (!(host === "chess.com" || host.endsWith(".chess.com"))) {
      return "Please provide a valid Chess.com game URL";
    }
    if (!/\/(?:analysis\/)?games?(?:\/(?:live|daily|view))?\/\d+/.test(u.pathname)) {
      return "Please provide a valid Chess.com game URL (e.g. https://www.chess.com/game/live/123456789)";
    }
  } catch {
    return "Please provide a valid Chess.com game URL";
  }
  return null;
}

const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

export function getMaterialBalance(fen: string): number {
  try {
    const board = new Chess(fen).board();
    let balance = 0;
    for (const row of board) {
      for (const sq of row) {
        if (!sq) continue;
        const val = PIECE_VALUES[sq.type] ?? 0;
        balance += sq.color === "w" ? val : -val;
      }
    }
    return balance;
  } catch {
    return 0;
  }
}

/** Apply `count` SAN moves from `baseFen` to preview an engine line on the board. */
export function applySanMoves(baseFen: string, moves: string[], count: number): string | null {
  try {
    const chess = new Chess(baseFen);
    const limit = Math.max(0, Math.min(count, moves.length));
    for (let i = 0; i < limit; i++) {
      chess.move(moves[i]);
    }
    return chess.fen();
  } catch {
    return null;
  }
}

export function findInitialPly(
  analysis: { ply: number; classification: string }[]
): number {
  if (!analysis.length) return 0;
  for (const target of ["Blunder", "Mistake", "Inaccuracy"]) {
    const found = analysis.find((m) => m.classification === target);
    if (found) return found.ply;
  }
  return Math.min(1, analysis.length);
}
