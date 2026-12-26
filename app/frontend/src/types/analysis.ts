export type Classification =
  | "Best"
  | "Excellent"
  | "Good"
  | "Inaccuracy"
  | "Mistake"
  | "Blunder";

export type PlayerColor = "white" | "black";

export interface MoveAnalysis {
  ply: number;
  moveNumber: number;
  player: PlayerColor;
  san: string;
  uci: string;
  fen: string;
  fenBefore: string;
  evaluation: number;
  evaluationBefore: number;
  mate: number | null;
  mateBefore: number | null;
  bestMove: string | null;
  bestMoveUci: string | null;
  classification: Classification;
  centipawnLoss: number;
  pv: string[];
  pvUci: string[];
  pvAfter: string[];
  pvAfterUci: string[];
  depth: number;
}

export interface GameMeta {
  white: string;
  black: string;
  result: string;
  date: string;
  whiteRating: number | null;
  blackRating: number | null;
  event: string;
  site: string | null;
  timeControl: string | null;
  eco: string | null;
  ecoUrl: string | null;
  initialFen: string;
  sourceUrl: string | null;
  totalPlies: number;
}

export type ClassificationCounts = Record<Classification, number>;

export interface AnalysisResult {
  success: boolean;
  engine: {
    name: string;
    depth: number;
    pvLength: number;
    mateScoreCp: number;
    analysisMode: string;
  };
  game: GameMeta;
  initialEvaluation: number;
  initialMate: number | null;
  initialBestMove: string | null;
  initialBestMoveUci: string | null;
  initialPv: string[];
  initialPvUci: string[];
  analysis: MoveAnalysis[];
  /** Length = analysis.length + 1; index 0 is initial position, index N is after ply N. */
  evalHistory: number[];
  accuracy: { white: number; black: number };
  counts: { white: ClassificationCounts; black: ClassificationCounts };
}

export interface StockfishHealth {
  available: boolean;
  path: string | null;
  name: string | null;
  threads: number;
  hashMb: number;
  poolSize: number;
  defaultDepth: number;
  message: string | null;
}

export interface HealthResponse {
  status: string;
  stockfish: StockfishHealth;
}

export interface JobStatus {
  jobId: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  stage: "queued" | "fetching" | "analyzing" | "done";
  progress: {
    current: number;
    total: number;
    percent: number;
    label: string;
  };
  result: AnalysisResult | null;
  error: string | null;
  errorCode: string | null;
  hint: string | null;
}

export interface JobRequest {
  url?: string;
  pgn?: string;
  username?: string;
  year?: number;
  month?: number;
  depth?: number;
}
