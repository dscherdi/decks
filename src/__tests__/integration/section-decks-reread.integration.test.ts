jest.unmock("sql.js");

import { TFile, type MetadataCache, type Vault } from "obsidian";
import { MainDatabaseService } from "../../database/MainDatabaseService";
import { DatabaseTestUtils } from "./database-test-utils";
import { createTestDatabase, cleanupTestDatabase } from "../test-db-utils";
import { DeckManager } from "../../services/DeckManager";
import { DEFAULT_SETTINGS, type DecksSettings } from "../../settings";

describe("the one-time re-read of notes whose deck tag sits on a heading", () => {
  let db: MainDatabaseService;
  const notes: Record<string, string> = {
    "Tagged.md": "## Before\nb\n# Part #decks\n## In\ni\n# After\n## Out\no\n",
    "Plain.md": "---\ntags: [decks]\n---\n## A\na\n## B\nb\n",
    "Empty.md": "## Lonely\nl\n# Part #decks\n",
  };

  beforeEach(async () => {
    db = await createTestDatabase();
  });
  afterEach(async () => {
    await cleanupTestDatabase(db);
  });

  function manager(): DeckManager {
    const files = Object.keys(notes).map((path) => new TFile(path));
    const vault = {
      getAbstractFileByPath: (p: string) => files.find((f) => f.path === p) ?? null,
      read: async (f: TFile) => notes[f.path],
      cachedRead: async (f: TFile) => notes[f.path],
    } as unknown as Vault;
    const metadataCache = { getFileCache: () => null } as unknown as MetadataCache;
    const settings: DecksSettings = structuredClone(DEFAULT_SETTINGS);
    return new DeckManager(vault, metadataCache, db, { settings, configDir: ".obsidian" });
  }

  it("re-reads only decks with a deck heading, counts what each lost, and keeps cards an empty scope would drop", async () => {
    const profile = await db.getDefaultProfile();
    for (const path of Object.keys(notes)) {
      const deck = DatabaseTestUtils.createTestDeck({ filepath: path, name: path.replace(".md", ""), profileId: profile.id });
      await db.createDeck(deck);
      // As an older version left them: the whole note parsed.
      await db.syncFlashcardsForDeck({
        deckId: deck.id,
        deckName: deck.name,
        deckFilepath: path,
        deckConfig: profile,
        fileContent: notes[path],
        clozeEnabled: true,
      });
    }

    const reread = await manager().rereadSectionDecks();

    expect(reread.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: "Empty", lost: 0 },
      { name: "Tagged", lost: 2 },
    ]);
    const decks = await db.getAllDecks();
    const count = async (name: string) => (await db.getFlashcardsByDeck(decks.find((d) => d.name === name)!.id)).length;
    expect(await count("Tagged")).toBe(1);
    expect(await count("Plain")).toBe(2);
    expect(await count("Empty")).toBe(1);
  });
});
