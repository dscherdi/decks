/** What a new notebook opens with, from wherever it was started. */
export interface NotebookSeed {
  /** The home's tiles: open the matching picker or form. */
  from?: "note" | "pdf" | "photos" | "topic";
  /** A note to add as a source. */
  note?: string;
  /** A vault PDF to add as a source. */
  pdfPath?: string;
  /** A deck, folder, tag or custom deck to ask about, by its scope. */
  deck?: string;
  /** Exam misses: the pages missed, and the concepts on them when the ledger knows them. */
  pages?: number[];
  terms?: string[];
  /** What to start once the source is in. */
  do?: "cards" | "gaps" | "misses" | "passage";
  /** A selection to make cards from, with `do: "passage"`. */
  passage?: string;
  /** Open this set in Studio. */
  focusSet?: string;
}
