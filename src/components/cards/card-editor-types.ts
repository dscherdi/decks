import type { AiProviderId, Flashcard, RefactorFieldSet, RefactorImage, RefactorResult } from "@decks/core";
import type { EditResult, FlashcardEdits } from "../../services/FlashcardWriter";
import type { InlineEditSource } from "../../utils/inline-edit";

/** What the AI composer sends along with a refactor. */
export interface RefactorUiOptions {
  instructions?: string;
  targetKeys?: string[];
  sourceContext?: string;
  images?: RefactorImage[];
  split?: boolean;
  model?: string;
}

/** What the plugin supplies to edit one card in the card browser. */
export interface CardEditorSetup {
  onSave: (edits: FlashcardEdits) => Promise<EditResult>;
  aiEnabled: boolean;
  aiProvider: AiProviderId;
  defaultModel: string;
  /** Persist the model chosen here. */
  onModelChange: (id: string) => void;
  onRefactor: (current: RefactorFieldSet, options: RefactorUiOptions, signal?: AbortSignal) => Promise<RefactorResult>;
  /** Write a split: replace the card with the given new cards. */
  onSplit: (cards: RefactorFieldSet[]) => Promise<EditResult>;
  /** Set only for template-bound table cards: the row's headers and cells. */
  templateColumns: { headers: string[]; cells: string[] } | null;
  /** Set for inline cards: the note line the edit rewrites. */
  inlineSource: InlineEditSource | null;
}

/** Null when the card is edited somewhere else, which has then been opened or named in a notice. */
export type OpenCardEditor = (card: Flashcard) => Promise<CardEditorSetup | null>;
