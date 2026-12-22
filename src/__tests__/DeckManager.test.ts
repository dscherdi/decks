import { DeckIdCollisionError, generateDeckId, generateFlashcardId } from "@decks/core";
import { DeckManager } from "../services/DeckManager";
import type { IDatabaseService } from "../database/DatabaseFactory";
import { TFile, type MetadataCache, type Vault } from "obsidian";

describe("DeckManager", () => {
  describe("syncDecks deck id collisions", () => {
    it("skips a note whose deck id another note holds, keeps scanning, and says so once", async () => {
      const files = ["Deutsch/Küste.md", "Deutsch/Paste.md", "Deutsch/Hund.md"].map((p) => new TFile(p));
      const vault = {
        getMarkdownFiles: () => files,
        getFiles: () => [] as TFile[],
        getAbstractFileByPath: (p: string) => files.find((f) => f.path === p) ?? null,
        adapter: { exists: async () => true },
      } as unknown as Vault;
      const metadataCache = {
        getFileCache: () => ({ tags: [{ tag: "#decks" }] }),
      } as unknown as MetadataCache;
      const held = { id: generateDeckId("Deutsch/Küste.md"), name: "Küste", filepath: "Deutsch/Küste.md", tag: "#decks" };
      const createDeck = jest.fn(async (deck: { id: string; filepath: string }) => {
        if (deck.id === held.id) throw new DeckIdCollisionError(deck.filepath, held.filepath);
        return deck.id;
      });
      const db = {
        getAllDecks: jest.fn(async () => [held]),
        getAllDeckSyncMeta: jest.fn(async () => [{ id: held.id, filepath: held.filepath, lastSyncedMtime: 0 }]),
        getDeckByFilepath: jest.fn(async () => null),
        getProfileIdForTags: jest.fn(async () => null),
        createDeck,
        updateDeck: jest.fn(async () => {}),
        setDeckFileTags: jest.fn(async () => {}),
        deleteDeckByFilepath: jest.fn(async () => {}),
      } as unknown as IDatabaseService;
      const debug = jest.spyOn(console, "debug").mockImplementation(() => {});

      const mgr = new DeckManager(vault, metadataCache, db);
      await mgr.syncDecks();
      await mgr.syncDecks();

      const created = createDeck.mock.calls.map(([deck]) => deck.filepath);
      expect(created).toEqual(["Deutsch/Paste.md", "Deutsch/Hund.md", "Deutsch/Paste.md", "Deutsch/Hund.md"]);
      const notices = debug.mock.calls.filter(([label, message]) => label === "Notice:" && String(message).includes("Deutsch/Paste.md"));
      expect(notices).toHaveLength(1);
      debug.mockRestore();
    });
  });

  describe("syncDecks orphan cleanup", () => {
    it("only deletes a deck whose file is gone from BOTH the registry and disk", async () => {
      // a.md/b.md are in the registry; cold.md is on disk but missing from the
      // (cold) registry — a burst-import/iCloud race. gone.md is truly deleted.
      // A registry miss alone must NOT cascade-delete a live deck's cards.
      const inRegistry = new Map<string, TFile>([
        ["a.md", new TFile("a.md")],
        ["b.md", new TFile("b.md")],
      ]);
      const onDisk = new Set(["a.md", "b.md", "cold.md"]);
      const vault = {
        getMarkdownFiles: () => [...inRegistry.values()],
        getFiles: () => [] as TFile[],
        getAbstractFileByPath: (p: string) => inRegistry.get(p) ?? null,
        adapter: { exists: async (p: string) => onDisk.has(p) },
      } as unknown as Vault;
      const metadataCache = {
        getFileCache: () => null, // cold cache
      } as unknown as MetadataCache;

      const deleteDeckByFilepath = jest.fn(async () => {});
      const decks = [
        { id: "d_a", name: "A", filepath: "a.md" },
        { id: "d_b", name: "B", filepath: "b.md" },
        { id: "d_cold", name: "Cold", filepath: "cold.md" }, // registry-cold, on disk
        { id: "d_gone", name: "Gone", filepath: "gone.md" }, // gone from both
      ];
      const db = {
        getAllDecks: jest.fn(async () => decks),
        getAllDeckSyncMeta: jest.fn(async () => decks.map(({ id, filepath }) => ({ id, filepath, lastSyncedMtime: 0 }))),
        deleteDeckByFilepath,
      } as unknown as IDatabaseService;

      const mgr = new DeckManager(vault, metadataCache, db);
      await mgr.syncDecks();

      expect(deleteDeckByFilepath).toHaveBeenCalledTimes(1);
      expect(deleteDeckByFilepath).toHaveBeenCalledWith("gone.md");
      expect(deleteDeckByFilepath).not.toHaveBeenCalledWith("cold.md");
      expect(deleteDeckByFilepath).not.toHaveBeenCalledWith("a.md");
    });
  });

  describe("directory decks", () => {
    it("never treats a directory deck as an orphan, in either cleanup path", async () => {
      const vault = {
        getMarkdownFiles: () => [] as TFile[],
        getFiles: () => [] as TFile[],
        getAbstractFileByPath: () => null,
        adapter: { exists: async () => false },
      } as unknown as Vault;
      const metadataCache = { getFileCache: () => null } as unknown as MetadataCache;
      const deleteDeckByFilepath = jest.fn(async () => {});
      const db = {
        getAllDecks: jest.fn(async () => [
          { id: "deck_dir_x", name: "Capitals", filepath: "decks-directory:capitals" },
          { id: "d_gone", name: "Gone", filepath: "gone.md" },
        ]),
        getAllDeckSyncMeta: jest.fn(async () => [
          { id: "deck_dir_x", filepath: "decks-directory:capitals", lastSyncedMtime: 0 },
          { id: "d_gone", filepath: "gone.md", lastSyncedMtime: 0 },
        ]),
        deleteDeckByFilepath,
      } as unknown as IDatabaseService;

      const mgr = new DeckManager(vault, metadataCache, db);
      await mgr.syncDecks();
      await mgr.cleanupOrphanedDecks();

      expect(deleteDeckByFilepath).not.toHaveBeenCalledWith("decks-directory:capitals");
      expect(deleteDeckByFilepath).toHaveBeenCalledWith("gone.md");
      expect((await mgr.getStaleDeckIds()).has("deck_dir_x")).toBe(false);
    });
  });

  describe("mtime gate: self-heal + skip-stamp", () => {
    function makeMgr(opts: {
      lastSyncedMtime: number;
      fileMtime: number;
      cardCount: number;
      skippedEmptyParse?: boolean;
      positionsPending?: boolean;
    }) {
      const file = new TFile("d.md");
      file.stat = { mtime: opts.fileMtime, ctime: opts.fileMtime, size: 10 };
      const vault = {
        getAbstractFileByPath: () => file,
        read: async () => "## Q\n\nA\n",
      } as unknown as Vault;
      const metadataCache = { getFileCache: () => null } as unknown as MetadataCache;
      const setDeckLastSyncedMtime = jest.fn(async () => {});
      const dbSync = jest.fn(async () => ({
        success: true,
        parsedCount: opts.skippedEmptyParse ? 0 : 1,
        operationsCount: 0,
        duplicatesSkipped: 0,
        skippedEmptyParse: opts.skippedEmptyParse ?? false,
      }));
      const db = {
        getDeckWithProfile: async () => ({
          id: "d",
          name: "D",
          filepath: "d.md",
          profile: { clozeEnabled: false, headerLevel: 2 },
        }),
        getDeckLastSyncedMtime: async () => opts.lastSyncedMtime,
        countTotalCards: async () => opts.cardCount,
        querySql: async () => (opts.positionsPending ? [["d", "d.md"]] : []),
        setDeckFileTags: jest.fn(async () => {}),
        syncFlashcardsForDeck: dbSync,
        setDeckLastSyncedMtime,
      } as unknown as IDatabaseService;
      const mgr = new DeckManager(vault, metadataCache, db);
      return { mgr, dbSync, setDeckLastSyncedMtime };
    }

    it("skips re-parse when the gate hits and the deck still has cards", async () => {
      const { mgr, dbSync } = makeMgr({ lastSyncedMtime: 100, fileMtime: 50, cardCount: 5 });
      await mgr.syncFlashcardsForDeck("d");
      expect(dbSync).not.toHaveBeenCalled();
    });

    it("re-parses an unchanged note studied in note order while its cards have no place", async () => {
      const { mgr, dbSync } = makeMgr({ lastSyncedMtime: 100, fileMtime: 50, cardCount: 5, positionsPending: true });
      await mgr.syncFlashcardsForDeck("d");
      expect(dbSync).toHaveBeenCalledTimes(1);
    });

    it("self-heals (re-parses) when the gate hits but the deck has 0 cards", async () => {
      const { mgr, dbSync } = makeMgr({ lastSyncedMtime: 100, fileMtime: 50, cardCount: 0 });
      await mgr.syncFlashcardsForDeck("d");
      expect(dbSync).toHaveBeenCalled();
    });

    it("does not stamp mtime when the sync aborted on an empty parse", async () => {
      const { mgr, setDeckLastSyncedMtime } = makeMgr({
        lastSyncedMtime: 0,
        fileMtime: 50,
        cardCount: 0,
        skippedEmptyParse: true,
      });
      await mgr.syncFlashcardsForDeck("d");
      expect(setDeckLastSyncedMtime).not.toHaveBeenCalled();
    });

    it("re-parses an unchanged note when forced, and reports its rows as current", async () => {
      const { mgr, dbSync } = makeMgr({ lastSyncedMtime: 100, fileMtime: 50, cardCount: 5 });
      expect(await mgr.syncFlashcardsForDeck("d", undefined, { force: true })).toBe(true);
      expect(dbSync).toHaveBeenCalledTimes(1);
    });

    it("reports a note skipped as unchanged as current", async () => {
      const { mgr } = makeMgr({ lastSyncedMtime: 100, fileMtime: 50, cardCount: 5 });
      expect(await mgr.syncFlashcardsForDeck("d")).toBe(true);
    });

    it("reports a refused empty parse as not current", async () => {
      const { mgr } = makeMgr({ lastSyncedMtime: 0, fileMtime: 50, cardCount: 3, skippedEmptyParse: true });
      expect(await mgr.syncFlashcardsForDeck("d", undefined, { force: true })).toBe(false);
    });

    it("reports a deck whose note is missing as not current", async () => {
      const vault = { getAbstractFileByPath: () => null } as unknown as Vault;
      const db = {
        getDeckWithProfile: async () => ({ id: "d", name: "D", filepath: "d.md", profile: {} }),
      } as unknown as IDatabaseService;
      const mgr = new DeckManager(vault, { getFileCache: () => null } as unknown as MetadataCache, db);
      expect(await mgr.syncFlashcardsForDeck("d", undefined, { force: true })).toBe(false);
    });
  });

  describe("getStaleDeckIds", () => {
    function makeManager(
      meta: { id: string; filepath: string; lastSyncedMtime: number }[],
      fileMtimes: Record<string, number | undefined>,
      positionsPending: [string, string][] = []
    ): DeckManager {
      const db = {
        getAllDeckSyncMeta: jest.fn(async () => meta),
        querySql: jest.fn(async () => positionsPending),
      } as unknown as IDatabaseService;
      const vault = {
        getAbstractFileByPath: (path: string) => {
          const mtime = fileMtimes[path];
          if (mtime === undefined) return null;
          const f = new TFile(path);
          f.stat = { mtime, ctime: mtime, size: 0 };
          return f;
        },
      } as unknown as Vault;
      const metadataCache = {} as unknown as MetadataCache;
      return new DeckManager(vault, metadataCache, db);
    }

    it("returns decks whose file mtime exceeds last_synced_mtime", async () => {
      const mgr = makeManager(
        [
          { id: "fresh", filepath: "fresh.md", lastSyncedMtime: 1000 },
          { id: "changed", filepath: "changed.md", lastSyncedMtime: 1000 },
        ],
        { "fresh.md": 1000, "changed.md": 2000 }
      );
      const stale = await mgr.getStaleDeckIds();
      expect(stale.has("changed")).toBe(true);
      expect(stale.has("fresh")).toBe(false);
    });

    it("treats never-synced (mtime 0) decks as stale", async () => {
      const mgr = makeManager(
        [{ id: "new", filepath: "new.md", lastSyncedMtime: 0 }],
        { "new.md": 1234 }
      );
      const stale = await mgr.getStaleDeckIds();
      expect(stale.has("new")).toBe(true);
    });

    it("adds note decks studied in note order whose cards have no place, but no directory deck", async () => {
      const mgr = makeManager(
        [
          { id: "placed", filepath: "placed.md", lastSyncedMtime: 1000 },
          { id: "unplaced", filepath: "unplaced.md", lastSyncedMtime: 1000 },
        ],
        { "placed.md": 1000, "unplaced.md": 1000 },
        [
          ["unplaced", "unplaced.md"],
          ["deck_dir_x", "decks-directory:capitals"],
        ]
      );
      const stale = await mgr.getStaleDeckIds();
      expect([...stale]).toEqual(["unplaced"]);
    });

    it("treats decks with a missing file as stale (so a re-scan reconciles)", async () => {
      const mgr = makeManager(
        [{ id: "gone", filepath: "gone.md", lastSyncedMtime: 1000 }],
        {}
      );
      const stale = await mgr.getStaleDeckIds();
      expect(stale.has("gone")).toBe(true);
    });
  });

  describe("getDeckStats", () => {
    it("counts mature cards via countMatureCards, not by fetching all cards", async () => {
      const db = {
        countTotalCards: jest.fn(async () => 100),
        countNewCards: jest.fn(async () => 5),
        countDueCards: jest.fn(async () => 9),
        countMatureCards: jest.fn(async () => 42),
        getFlashcardsByDeck: jest.fn(async () => []),
        getDeckWithProfile: jest.fn(async () => null),
        getDailyReviewCounts: jest.fn(async () => ({ newCount: 0, reviewCount: 0 })),
      } as unknown as IDatabaseService;
      const mgr = new DeckManager(
        {} as unknown as Vault,
        {} as unknown as MetadataCache,
        db
      );

      const stats = await mgr.getDeckStats("deck_1", false);

      expect(stats.matureCount).toBe(42);
      expect(stats.totalCount).toBe(100);
      expect(db.countMatureCards).toHaveBeenCalledWith("deck_1");
      // The expensive all-cards fetch must NOT be used for stats.
      expect(db.getFlashcardsByDeck).not.toHaveBeenCalled();
    });

    it("clamps new + due counts by the remaining global daily cap", async () => {
      const db = {
        countTotalCards: jest.fn(async () => 100),
        countNewCards: jest.fn(async () => 5),
        countDueCards: jest.fn(async () => 9),
        countMatureCards: jest.fn(async () => 0),
        getFlashcardsByDeck: jest.fn(async () => []),
        getDeckWithProfile: jest.fn(async () => null),
        getDailyReviewCounts: jest.fn(async () => ({ newCount: 0, reviewCount: 0 })),
      } as unknown as IDatabaseService;
      const mgr = new DeckManager(
        {} as unknown as Vault,
        {} as unknown as MetadataCache,
        db
      );

      // No cap → raw counts (9 due, 5 new).
      const uncapped = await mgr.getDeckStats("d", true, Infinity);
      expect(uncapped.dueCount).toBe(9);
      expect(uncapped.newCount).toBe(5);

      // Budget 2: reviews take it first (2 due), new gets the leftover (0).
      const two = await mgr.getDeckStats("d", true, 2);
      expect(two.dueCount).toBe(2);
      expect(two.newCount).toBe(0);

      // Budget 12: all 9 due + 3 new (leftover 3).
      const twelve = await mgr.getDeckStats("d", true, 12);
      expect(twelve.dueCount).toBe(9);
      expect(twelve.newCount).toBe(3);

      // Cap exhausted → nothing shown.
      const zero = await mgr.getDeckStats("d", true, 0);
      expect(zero.dueCount).toBe(0);
      expect(zero.newCount).toBe(0);
    });
  });

  describe("flashcard ID generation", () => {
    it("should generate consistent IDs for the same content", () => {
      const id1 = generateFlashcardId("What is 2+2?");
      const id2 = generateFlashcardId("What is 2+2?");

      expect(id1).toBe(id2);
      expect(id1).toMatch(/^card_[a-z0-9]+$/);
    });

    it("should generate different IDs for different content", () => {
      const id1 = generateFlashcardId("Question 1");
      const id2 = generateFlashcardId("Question 2");

      expect(id1).not.toBe(id2);
    });

    it("should generate the same ID for the same content regardless of deck", () => {
      // IDs are deck-independent: a card keeps its identity (and review history)
      // when it moves between decks or its deck file is renamed.
      const question = "What is 2+2?";
      expect(generateFlashcardId(question)).toBe(generateFlashcardId(question));
    });
  });
});
