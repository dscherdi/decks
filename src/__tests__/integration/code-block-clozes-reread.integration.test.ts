jest.unmock("sql.js");

import { TFile, type MetadataCache, type Vault } from "obsidian";
import { encodeAnchorValue, generateClozeFlashcardId, generateFlashcardId } from "@decks/core";
import { MainDatabaseService } from "../../database/MainDatabaseService";
import { DatabaseTestUtils } from "./database-test-utils";
import { createTestDatabase, cleanupTestDatabase } from "../test-db-utils";
import { DeckManager } from "../../services/DeckManager";
import { DEFAULT_SETTINGS } from "../../settings";

const CODE = "```python\nif a == b and b == c:\n    pass\n```";
const NOTES: Record<string, string> = {
  "Code.md": `## Only code\n\n${CODE}\n\n## Code and a cloze\n\n${CODE}\n\nIt is ==true==.\n`,
  "Prose.md": "## Capital\n\nIt is ==Paris==, as `==this==` says.\n",
};

describe("the one-time re-read of notes with highlights in code blocks", () => {
  let db: MainDatabaseService;

  beforeEach(async () => {
    db = await createTestDatabase();
  });
  afterEach(async () => {
    await cleanupTestDatabase(db);
  });

  function manager(): DeckManager {
    const files = Object.keys(NOTES).map((path) => new TFile(path));
    const vault = {
      getAbstractFileByPath: (p: string) => files.find((f) => f.path === p) ?? null,
      read: async (f: TFile) => NOTES[f.path],
      cachedRead: async (f: TFile) => NOTES[f.path],
    } as unknown as Vault;
    const metadataCache = { getFileCache: () => null } as unknown as MetadataCache;
    return new DeckManager(vault, metadataCache, db, { settings: structuredClone(DEFAULT_SETTINGS), configDir: ".obsidian" });
  }

  it("corrects the cards of an unchanged note and reads no other note", async () => {
    const profile = await db.getDefaultProfile();
    const deckIds = new Map<string, string>();
    for (const path of Object.keys(NOTES)) {
      const deck = DatabaseTestUtils.createTestDeck({ filepath: path, name: path.replace(".md", ""), profileId: profile.id });
      await db.createDeck(deck);
      deckIds.set(path, deck.id);
      await db.syncFlashcardsForDeck({
        deckId: deck.id,
        deckName: deck.name,
        deckFilepath: path,
        deckConfig: profile,
        fileContent: NOTES[path],
        clozeEnabled: true,
      });
    }
    // As an older version left them: the highlight in each code block was a deletion.
    const real = generateClozeFlashcardId("Code and a cloze", "true", 1);
    await db.executeSql("UPDATE flashcards SET cloze_order = 1, state = 'review', stability = 42, last_reviewed = ? WHERE id = ?", [
      "2026-12-10T00:00:00.000Z",
      real,
    ]);
    const mistaken = generateClozeFlashcardId("Only code", " b and b ", 0);
    await db.executeSql(
      `UPDATE flashcards SET id = ?, type = 'cloze', cloze_text = ' b and b ', cloze_order = 0, anchor = ?,
         state = 'review', stability = 17, last_reviewed = ? WHERE front = ?`,
      [mistaken, `c:${encodeAnchorValue("p", [mistaken])}#0`, "2026-12-11T00:00:00.000Z", "Only code"]
    );

    expect(await manager().rereadCodeBlockClozes()).toBe(1);

    const cards = await db.getFlashcardsByDeck(deckIds.get("Code.md")!);
    expect(cards.find((card) => card.front === "Only code")).toMatchObject({
      id: generateFlashcardId("Only code"),
      type: "header-paragraph",
      back: CODE,
      stability: 17,
      lastReviewed: "2026-12-11T00:00:00.000Z",
    });
    expect(cards.find((card) => card.front === "Code and a cloze")).toMatchObject({ id: real, clozeOrder: 0, stability: 42 });
    expect(cards).toHaveLength(2);
  });
});
