import { Notice } from "obsidian";
import { I18n } from "@decks/core";
import type { DeckOrGroup, Flashcard } from "@/database/types";
import type { DecksSettings } from "@/settings";

export interface CramLaunchContext {
  settings: DecksSettings;
}

/** Gathers a selection's cards for a cram drill and hands them to `open`, or says why there are none. */
export async function launchCramForSelection(
  ctx: CramLaunchContext,
  selection: DeckOrGroup,
  gatherCards: (selection: DeckOrGroup) => Promise<Flashcard[]>,
  open: (selection: DeckOrGroup, cards: Flashcard[]) => void,
): Promise<void> {
  const notify = (message: string) => {
    if (ctx.settings?.ui?.enableNotices !== false) new Notice(message);
  };
  try {
    const cards = await gatherCards(selection);
    if (cards.length === 0) {
      notify(
        selection.type === "file"
          ? I18n.format(I18n.t.notices.noCardsFoundInDeck, {
              deckName: selection.name,
            })
          : I18n.format(I18n.t.notices.noCardsFoundInGroup, {
              name: selection.name,
            }),
      );
      return;
    }
    open(selection, cards);
  } catch (error) {
    console.error("Error starting cram:", error);
    notify(I18n.t.notices.errorStartingCram);
  }
}
