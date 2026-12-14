import type { ExamNumbers, TreeNode } from "@decks/core";

/** The screens the header's tabs open. */
export type DashboardTab = "decks" | "statistics" | "cards";

/** Today's work across every deck, for the What's next card. */
export interface NextNumbers {
  due: number;
  fresh: number;
  decks: number;
  minutes: number;
  /** Cards on each of the next days, today first. */
  week: number[];
}

/** What the detail pane shows for the selected deck list row. */
export interface DeckDetail {
  node: TreeNode;
  crumbs: string[];
  cardCount: number | null;
  profileName: string | null;
  due: number;
  fresh: number;
  minutes: number;
  mastery: { percent: number; mature: number; strong: number; mastered: number } | null;
  forecast: number[] | null;
  exam: ExamNumbers | null;
  canCram: boolean;
  canOpenNote: boolean;
}

/** Seconds a card takes before there is history to measure it. */
export const ASSUMED_PACE_SECONDS = 6;

export function minutesFor(cards: number, paceSeconds: number): number {
  return cards === 0 ? 0 : Math.max(1, Math.round((cards * (paceSeconds || ASSUMED_PACE_SECONDS)) / 60));
}

export interface DashboardHeaderExports {
  setTab(tab: DashboardTab | null): void;
  setPlacement(sidebar: boolean): void;
}

export interface WhatsNextExports {
  setNumbers(next: NextNumbers | null): void;
}

export interface DeckDetailExports {
  show(next: DeckDetail | null): void;
}
