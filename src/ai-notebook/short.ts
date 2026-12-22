import { I18n, pagesCovered, sourceTitle, type AiNotebookAmount, type AiNotebookSource } from "@decks/core";
import type { NotebookController } from "./notebook.svelte";

/** A run the balance does not cover, for the sheet that says so. */
export interface ShortRun {
  need: number;
  title: string;
  sub?: string;
  icon?: string;
  /** Pages the balance still covers, and the PDF to choose them in. */
  pages?: number;
  source?: AiNotebookSource;
}

/** The run as the sheet shows it when flashcards from these sources need more than there is; else null. */
export function flashcardsShort(
  nb: NotebookController,
  sources: readonly AiNotebookSource[],
  amount: AiNotebookAmount = "standard"
): ShortRun | null {
  const need = nb.flashcardCredits(sources, amount);
  const reading = nb.readingFor(sources);
  const estimates = nb.credits?.estimates;
  if (need === null || !reading || !estimates || !nb.credits?.short(need)) return null;
  const t = I18n.t.modals.aiGenerator.notebook;
  const amounts: Record<AiNotebookAmount, string> = { fewer: t.fewer, standard: t.standard, more: t.more };
  const one = sources.length === 1 ? sources[0] : null;
  const pages = reading.pages > 0 ? I18n.format(t.wholePdf, { count: reading.pages }) : null;
  return {
    need,
    title: t.flashcardsTitle,
    sub: [
      amounts[amount],
      one ? sourceTitle(one) : I18n.format(t.sourceCount, { count: sources.length }),
      pages,
    ]
      .filter(Boolean)
      .join(" · "),
    pages: pagesCovered(estimates, reading, amount, nb.credits.balance),
    source: sources.find((s) => s.kind === "pdf"),
  };
}
