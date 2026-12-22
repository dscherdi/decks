import type { DeckLevels, TreeNode } from "@decks/core";
// Simplified Svelte component types that work with TypeScript
import type { Deck, DeckGroup, DeckOrGroup, DeckStats } from "../database/types";
import type { IDatabaseService } from "../database/DatabaseFactory";
import type { DeckSynchronizer } from "../services/DeckSynchronizer";
import type { DeckListSortColumn, DeckListSortMode, DeckListView } from "../settings";
import type { App } from "obsidian";

// Base Svelte component interface (Svelte 4 style)
export interface SvelteComponentInstance {
  $set(props: Record<string, string | number | boolean | null>): void;
  $on(
    event: string,
    callback: (event: CustomEvent<string | number | boolean | object>) => void
  ): () => void;
  $destroy(): void;
}

// Svelte 5 mount() returns a Record with exported functions as properties
// Properties are accessed directly, no $destroy needed (automatic cleanup)
export type Svelte5MountedComponent = Record<string, unknown>;

// Event detail types
export interface ExportEventDetail {
  noteType: string;
  tags: string[];
  ankiDeckName: string;
  separator: string;
}

export interface CompleteEventDetail {
  reason: string;
  reviewed: number;
}

// Svelte 5 compatible types
export type AnkiExportComponent = Svelte5MountedComponent & {
  exportData?(): void;
};

export type ProfilesManagerComponent = Svelte5MountedComponent & {
  loadProfiles?(): Promise<void>;
};

export type SrMigrationComponent = Svelte5MountedComponent;

// DeckListPanel component - supports both Svelte 4 and Svelte 5 APIs
export type DeckListPanelComponent = (
  | SvelteComponentInstance
  | Svelte5MountedComponent
) & {
  updateAll?(
    updatedDecks?: Deck[],
    deckStats?: Map<string, DeckStats>,
    singleDeckId?: string,
    singleDeckStats?: DeckStats
  ): Promise<void>;
  // Patch a single custom deck's stats. Required because custom decks reference
  // cards in file decks — file-deck stat queries (countTotalCards etc.) always
  // return zero for a custom deck id and would otherwise shadow the real
  // counts.
  updateCustomDeckStatsById?(deckId: string, newStats: DeckStats): void;
  // Dashboard header controls: the filter text, the list menu and its refresh button.
  setFilterText?(text: string): void;
  setListView?(view: DeckListView): void;
  collapseAll?(): void;
  refreshList?(): Promise<void>;
  sortBy?(column: DeckListSortColumn): Promise<void>;
  // Per-deck levels for the rows' mastery rings, loaded once for every deck.
  setDeckLevels?(levels: ReadonlyMap<string, DeckLevels>): void;
  // Push fresh pinned ids in after a settings save / cross-device reload
  // so the panel resorts without remounting.
  updatePinnedIds?(ids: string[]): void;
  // Push a new sort mode in after a settings save / cross-device reload.
  updateSortMode?(mode: DeckListSortMode): void;
  // Push the deck-list view (tree/flat) in after a settings change / reload.
  updateDeckListView?(view: DeckListView): void;
  // Push fresh collapsed branch-node ids in after a settings save /
  // cross-device reload so the tree's expand/collapse state stays in sync.
  updateCollapsedIds?(ids: string[]): void;
  // Push a new min-card-count threshold in after settings change.
  updateMinDeckCardCount?(value: number): void;
  // Dashboard: whether a click selects a row, and which row is selected.
  setSelection?(selectable: boolean, id: string | null): void;
  studyEverything?(name: string): void;
  studyNode?(node: TreeNode): void;
  browseNode?(node: TreeNode): void;
  cramNode?(node: TreeNode): void;
  selectionOf?(scope: { kind: string; id: string }): DeckOrGroup | null;
  selectionOfNode?(node: TreeNode): DeckOrGroup | null;
  everythingSelection?(name: string): DeckOrGroup | null;
  groupOfGoal?(scope: string): DeckGroup | null;
  setLateCounts?(late: ReadonlyMap<string, number>): void;
  nodeIdOf?(scope: { kind: string; id: string }): string | null;
};

// Constructor interface for DeckListPanel
export interface DeckListPanelConstructor {
  new (options: {
    target: Element;
    props?: {
      deckSynchronizer: DeckSynchronizer;
      db: IDatabaseService;
      app: App;
      onDeckClick: (deck: Deck) => void;
      onRefresh: () => Promise<void>;
      openStatisticsModal: (scope?: string) => void;
    };
  }): DeckListPanelComponent;
}

export interface FlashcardReviewComponent extends SvelteComponentInstance {
  completeReview(): void;
}
