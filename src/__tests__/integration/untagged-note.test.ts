jest.unmock("sql.js");

import { TFile, type CachedMetadata, type MetadataCache, type Vault } from "obsidian";
import { MainDatabaseService } from "../../database/MainDatabaseService";
import { cleanupTestDatabase, createTestDatabase } from "../test-db-utils";
import { DeckManager } from "../../services/DeckManager";
import { DEFAULT_SETTINGS } from "../../settings";

const NOTE = "Bio/Cells.md";

describe("a note that loses its deck tag", () => {
  let db: MainDatabaseService;
  let text: string;
  let cache: CachedMetadata | null;
  let present: boolean;
  let manager: DeckManager;

  const tagged = (...tags: string[]): CachedMetadata =>
    ({ tags: tags.map((tag) => ({ tag })), frontmatter: {} }) as unknown as CachedMetadata;
  const listed = async () => (await db.getAllDecks()).map((deck) => deck.tag);

  beforeEach(async () => {
    db = await createTestDatabase();
    text = "## One\n\nFirst.\n\n## Two\n\nSecond.\n";
    cache = tagged("#decks/bio");
    present = true;
    const file = new TFile(NOTE);
    const vault = {
      getMarkdownFiles: () => (present ? [file] : []),
      getFiles: () => (present ? [file] : []),
      getAbstractFileByPath: (path: string) => (present && path === NOTE ? file : null),
      read: async () => text,
      adapter: { exists: async () => present },
    } as unknown as Vault;
    const metadataCache = { getFileCache: () => cache } as unknown as MetadataCache;
    manager = new DeckManager(vault, metadataCache, db, { settings: structuredClone(DEFAULT_SETTINGS), configDir: ".obsidian" });
    await manager.syncDecks();
    const [deck] = await db.getAllDecks();
    await manager.syncFlashcardsForDeck(deck.id, undefined, { force: true });
    await db.executeSql("UPDATE flashcards SET stability = 12", []);
  });
  afterEach(async () => {
    await cleanupTestDatabase(db);
  });

  it("hides the deck, keeps its cards, and gives both back with the tag", async () => {
    const [{ id }] = await db.getAllDecks();
    cache = tagged("#other");
    await manager.syncDecks();
    expect(await listed()).toEqual([]);
    expect(await db.getFlashcardsByDeck(id)).toHaveLength(2);

    cache = tagged("#decks/cells");
    await manager.syncDecks();
    expect(await listed()).toEqual(["#decks/cells"]);
    expect((await db.getAllDecks())[0].id).toBe(id);
    expect((await db.getFlashcardsByDeck(id)).map((card) => card.stability)).toEqual([12, 12]);
  });

  it("leaves the deck alone while the note is not indexed yet, or its text is missing", async () => {
    cache = null;
    await manager.syncDecks();
    expect(await listed()).toEqual(["#decks/bio"]);
    cache = tagged();
    text = "";
    await manager.syncDecks();
    expect(await listed()).toEqual(["#decks/bio"]);
  });

  it("removes a hidden deck when its note is deleted", async () => {
    cache = tagged();
    await manager.syncDecks();
    present = false;
    await manager.syncDecks();
    expect(await db.getAllDeckSyncMeta()).toEqual([]);
  });
});
