import type { DeckLevels, ExamNumbers, GoalEntry, TreeNode } from "@decks/core";
import type { AnkiImportController } from "../services/AnkiImportController";
import type { LibraryCopyService } from "../services/LibraryCopyService";
import type { AiWorkbenchOptions } from "../components/ai-workbench-types";
import type { DirectoryScreenOptions } from "./tool-screens";
import type { OwnKeyProvider } from "../utils/ai-model-options";
import type { NotebookScreenOptions } from "../ai-notebook/mount";

/** The screens the header's tabs open. */
export type DashboardTab = "decks" | "statistics" | "cards" | "ai" | "directory";

/** Where a notebook sends the tab it is drawn in. */
export interface NotebookNav {
  back: () => void;
  stored: (id: string) => void;
  /** Opens the card browser on one card of its deck. */
  showCard: (card: { id: string; deckId: string }) => void;
}

/** What the plugin supplies for screens built from its own services. */
export interface HostScreens {
  ankiImport: () => AnkiImportController;
  directory: () => DirectoryScreenOptions;
  /** Copies an own library package to notes; absent where the library is unavailable. */
  libraryCopy?: () => LibraryCopyService;
  aiHub: () => AiWorkbenchOptions;
  aiSetup: () => AiSetupOptions;
  /** A notebook by id, or "new" for one the plugin is about to seed. */
  aiNotebook: (key: string, nav: NotebookNav) => NotebookScreenOptions;
  /** A note deck's AI actions, which open the note's notebook; absent while AI is off. */
  noteAi?: () => ((path: string, action: "cards" | "gaps" | "ask") => void) | null;
  /** Asks about the cards of a scope, in the notebook made over it; absent while AI is off. */
  deckAi?: () => ((scope: string) => void) | null;
}

/** What the AI tab's setup screen asks of the plugin while AI is off or missing its key. */
export interface AiSetupOptions {
  isReady: () => Promise<boolean>;
  startProSignIn: () => void;
  pricingUrl: () => string;
  /** Saves the key (or the local server URL), selects the provider and turns AI on. */
  turnOn: (provider: OwnKeyProvider, value: string) => Promise<void>;
}

/** Today's work across every deck, for the What's next card. */
export interface NextNumbers {
  /** Today's own due cards; the late ones are counted apart. */
  due: number;
  /** Cards on offer that fell due before today's study day began. */
  late: number;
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
  late: number;
  fresh: number;
  minutes: number;
  mastery: { levels: DeckLevels; percent: number; mature: number; strong: number; mastered: number } | null;
  forecast: number[] | null;
  exam: ExamNumbers | null;
  goal: GoalEntry | null;
  canGoal: boolean;
  /** The study day shown, as `YYYY-MM-DD`. */
  today: string;
  canCram: boolean;
  canOpenNote: boolean;
}

/** Seconds a card takes before there is history to measure it. */
export const ASSUMED_PACE_SECONDS = 6;

export function minutesFor(cards: number, paceSeconds: number): number {
  return cards === 0 ? 0 : Math.max(1, Math.round((cards * (paceSeconds || ASSUMED_PACE_SECONDS)) / 60));
}

export interface DashboardHeaderExports {
  clearCardSearch: () => void;
  setTab(tab: DashboardTab | null): void;
  setPlacement(sidebar: boolean): void;
  setSyncing(busy: boolean): void;
}

export interface WhatsNextExports {
  setNumbers(next: NextNumbers | null): void;
  /** The goals as they stand on a study day, given as `YYYY-MM-DD`; `canSet` when a deck can have one. */
  setGoals(entries: readonly GoalEntry[], today: string, canSet: boolean): void;
}

/** What the goals inside What's next can do. */
export interface GoalActions {
  /** How this device left the goals: folded away or open. */
  folded: () => boolean;
  onFold: (folded: boolean) => void;
  /** Sets a goal for something still to be picked. */
  onSet: () => void;
  onStudy: (entry: GoalEntry) => void;
  onEdit: (entry: GoalEntry) => void;
  onRemove: (entry: GoalEntry) => void;
  /** The learner has seen how the plan changed. */
  onAccept: (entry: GoalEntry) => void;
  /** Gives the late cards their whole time again. */
  onLonger: (entry: GoalEntry) => void;
  /** Names the goals that show what they would keep. */
  onWant: (scopes: readonly string[]) => void;
}

export interface DeckDetailExports {
  show(next: DeckDetail | null): void;
}
