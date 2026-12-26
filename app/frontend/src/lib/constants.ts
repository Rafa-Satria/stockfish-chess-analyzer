import type { Classification } from "@/types/analysis";

export interface ClassificationStyle {
  label: string;
  shortLabel: string;
  bg: string;
  text: string;
  border: string;
  arrow: string;
  dot: string;
}

export const CLASSIFICATION_STYLES: Record<Classification, ClassificationStyle> = {
  Best: {
    label: "Best",
    shortLabel: "Best",
    bg: "#353b28",
    text: "#9bd66b",
    border: "#4b5936",
    arrow: "#22c55e",
    dot: "#81b64c",
  },
  Excellent: {
    label: "Excellent",
    shortLabel: "Excellent",
    bg: "#303b32",
    text: "#7fd1a8",
    border: "#3f5a4c",
    arrow: "#2fb37d",
    dot: "#64b38b",
  },
  Good: {
    label: "Good",
    shortLabel: "Good",
    bg: "#3a3d32",
    text: "#b5d1a0",
    border: "#525747",
    arrow: "#84a86c",
    dot: "#9fb88a",
  },
  Inaccuracy: {
    label: "Inaccuracy",
    shortLabel: "Inacc.",
    bg: "#453e26",
    text: "#f0cf58",
    border: "#6b5e34",
    arrow: "#eab308",
    dot: "#e7c541",
  },
  Mistake: {
    label: "Mistake",
    shortLabel: "Mistake",
    bg: "#453525",
    text: "#f2a455",
    border: "#6b5232",
    arrow: "#f97316",
    dot: "#e69138",
  },
  Blunder: {
    label: "Blunder",
    shortLabel: "Blunder",
    bg: "#3b2927",
    text: "#f27d7d",
    border: "#6b3b38",
    arrow: "#ef4444",
    dot: "#e05d5d",
  },
};

export const ALL_CLASSIFICATIONS: Classification[] = [
  "Best",
  "Excellent",
  "Good",
  "Inaccuracy",
  "Mistake",
  "Blunder",
];

export const CLASSIFICATION_THRESHOLDS_TEXT: { cls: Classification; range: string }[] = [
  { cls: "Best", range: "0–10 cp" },
  { cls: "Excellent", range: "11–25 cp" },
  { cls: "Good", range: "26–50 cp" },
  { cls: "Inaccuracy", range: "51–100 cp" },
  { cls: "Mistake", range: "101–300 cp" },
  { cls: "Blunder", range: ">300 cp" },
];

export const BOARD_THEMES = {
  green: { label: "Green", light: "#eeeed2", dark: "#769656" },
  brown: { label: "Brown", light: "#f0d9b5", dark: "#b58863" },
  slate: { label: "Slate", light: "#dee3e6", dark: "#8ca2ad" },
} as const;

export type BoardThemeKey = keyof typeof BOARD_THEMES;

export const SAMPLE_PGN = `[Event "Paris Opera"]
[Site "Paris FRA"]
[Date "1858.11.02"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]
[WhiteElo "?"]
[BlackElo "?"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;
