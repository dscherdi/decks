import { TFile, type App } from "obsidian";
import {
  countInlineCards,
  inlineDelimiterChange,
  isDirectoryDeckPath,
  parseOptionsFor,
  type DeckProfile,
  type DeckWithProfile,
  type InlineDelimiters,
} from "@decks/core";
import { canvasSpatialCards, parsingSettings } from "../utils/parsing-settings";

export interface DeckInlineCount {
  deckId: string;
  name: string;
  sections: number;
  cards: number;
  headingCards: number;
}

export interface DeckDelimiterChange {
  deckId: string;
  name: string;
  stop: number;
  start: number;
}

type ParsingFields = Pick<DeckProfile, "headerLevel" | "extraHeaderLevels" | "clozeEnabled" | "examEnabled">;

async function noteOf(app: App, deck: DeckWithProfile): Promise<{ content: string; canvas: boolean } | null> {
  if (isDirectoryDeckPath(deck.filepath)) return null;
  const file = app.vault.getAbstractFileByPath(deck.filepath);
  if (!(file instanceof TFile)) return null;
  return { content: await app.vault.cachedRead(file), canvas: file.extension === "canvas" };
}

/** What turning inline cards on would do to each deck on a profile, read from the notes. */
export async function inlineTurnOnCounts(
  app: App,
  decks: readonly DeckWithProfile[],
  profile: ParsingFields,
): Promise<DeckInlineCount[]> {
  const out: DeckInlineCount[] = [];
  const options = parseOptionsFor({ ...profile, inlineCardsEnabled: true }, parsingSettings());
  for (const deck of decks) {
    const note = await noteOf(app, deck);
    if (!note) continue;
    const count = countInlineCards(note.content, options, note.canvas, canvasSpatialCards());
    if (count.sections === 0) continue;
    out.push({ deckId: deck.id, name: deck.name, sections: count.sections, cards: count.cards, headingCards: count.headingCards });
  }
  return out;
}

/** What a delimiter change does to every deck whose profile reads inline cards. */
export async function delimiterChangeCounts(
  app: App,
  decks: readonly DeckWithProfile[],
  before: InlineDelimiters,
  after: InlineDelimiters,
): Promise<DeckDelimiterChange[]> {
  const out: DeckDelimiterChange[] = [];
  for (const deck of decks) {
    if (!deck.profile.inlineCardsEnabled) continue;
    const note = await noteOf(app, deck);
    if (!note) continue;
    const base = parseOptionsFor(deck.profile, parsingSettings());
    const change = inlineDelimiterChange(
      note.content,
      { ...base, inline: before },
      { ...base, inline: after },
      note.canvas,
      canvasSpatialCards(),
    );
    if (change.stop > 0 || change.start > 0) out.push({ deckId: deck.id, name: deck.name, ...change });
  }
  return out;
}
