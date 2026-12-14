import { Notice } from "obsidian";
import { I18n } from "@decks/core";
import type { AnkiExportConfig, Deck, Flashcard } from "../../database/types";
import type { IDatabaseService } from "../../database/DatabaseFactory";

/** Writes a deck's cards, or a group's when `deckIds` is given, as an Anki text file; true once saved. */
export async function exportDeckToAnki(
  db: IDatabaseService,
  deck: Deck,
  deckIds: string[] | undefined,
  config: AnkiExportConfig
): Promise<boolean> {
  try {
    const flashcards: Flashcard[] = [];
    for (const deckId of deckIds && deckIds.length > 0 ? deckIds : [deck.id]) {
      flashcards.push(...(await db.getFlashcardsByDeck(deckId)));
    }
    if (flashcards.length === 0) {
      new Notice(I18n.t.notices.noFlashcardsToExport);
      return false;
    }
    downloadAnkiFile(ankiText(flashcards, config), config.ankiDeckName);
    const exportType = deckIds && deckIds.length > 0 ? I18n.t.notices.ankiExportTypeTagGroup : I18n.t.notices.ankiExportTypeDeck;
    new Notice(I18n.format(I18n.t.notices.ankiExportSuccess, { count: flashcards.length, type: exportType }));
    return true;
  } catch (error) {
    console.error("Error exporting to Anki:", error);
    new Notice(I18n.t.notices.ankiExportFailed);
    return false;
  }
}

function ankiText(
  flashcards: Flashcard[],
  config: AnkiExportConfig
): string {
  // Create Anki-compatible format with configurable separators
  const hasNotes = flashcards.some(
    (card) => card.notes && card.notes.trim() !== ""
  );
  const headers = hasNotes
    ? ["Front", "Back", "Notes"]
    : ["Front", "Back"];
  const rows = [headers.join(config.separator)];

  flashcards.forEach((card) => {
    const front = sanitizeForAnki(card.front, config.separator);
    const back = sanitizeForAnki(card.back, config.separator);
    const fields = [front, back];
    if (hasNotes) {
      fields.push(sanitizeForAnki(card.notes || "", config.separator));
    }
    rows.push(fields.join(config.separator));
  });

  return rows.join("\n");
}

function sanitizeForAnki(text: string, separator: string): string {
  // Remove markdown formatting and escape special characters
  let sanitized = text
    .replace(/\*\*(.*?)\*\*/g, "<b>$1</b>") // Bold
    .replace(/\*(.*?)\*/g, "<i>$1</i>") // Italic
    .replace(/`(.*?)`/g, "<code>$1</code>") // Code
    .replace(/\n/g, "<br>") // Replace newlines with HTML breaks
    .trim();

  // Escape the field separator
  if (separator === "\t") {
    sanitized = sanitized.replace(/\t/g, " "); // Replace tabs with spaces
  } else {
    sanitized = sanitized.replace(
      new RegExp(`\\${separator}`, "g"),
      `\\${separator}`
    );
  }

  return sanitized;
}

function downloadAnkiFile(data: string, deckName: string) {
  const fileName = `${deckName.replace(/[^a-zA-Z0-9-_]/g, "_")}_export.txt`;

  // Create blob and download
  const blob = new Blob([data], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);

  const link = activeDocument.createElement("a");
  link.href = url;
  link.download = fileName;
  activeDocument.body.appendChild(link);
  link.click();
  activeDocument.body.removeChild(link);

  URL.revokeObjectURL(url);
}
