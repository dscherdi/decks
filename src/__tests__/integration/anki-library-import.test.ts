import { unzipSync } from "fflate";
import { MainDatabaseService } from "../../database/MainDatabaseService";
import { setupTestDatabase, teardownTestDatabase } from "./database-test-utils";
import { createRealDatabase } from "./setup-real-sql";
import { buildSampleApkg, SAMPLE } from "./fixtures/anki-sample-apkg";
import {
  AnkiCollectionParser,
  AnkiHistoryImporter,
  deriveDirectoryCardId,
  directoryDeckId,
  directoryPackageLabel,
  directoryPackageSource,
  generateDeckId,
  isOwnDirectoryPackage,
  planAnkiLibraryPackages,
  planLibraryCopy,
  cardContentFromRow,
} from "@decks/core";
import type { AnkiLibraryPackage, DeckProfile, DpkgMediaEntry, RawDatabase, SqlRecord } from "@decks/core";

const PUBLISHER = { id: "u-abcdefghij", name: "" };
let ENTRIES: Record<string, Uint8Array>;

function loadCollection(): RawDatabase {
  const bytes = ENTRIES["collection.anki21"] ?? ENTRIES["collection.anki2"];
  return createRealDatabase(bytes) as unknown as RawDatabase;
}

/** Every media file the sample names, stored under a made-up hash per name. */
function mediaEntries(names: readonly string[]): Map<string, DpkgMediaEntry> {
  return new Map(
    names.map((name, index) => {
      const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
      return [name, { sha256: String(index).padStart(64, "0"), ext, mime: "application/octet-stream", size: 1 }];
    })
  );
}

describe("Anki import into the Decks library (integration)", () => {
  let db: MainDatabaseService;
  let profile: DeckProfile;

  beforeEach(async () => {
    db = await setupTestDatabase();
    profile = await db.getDefaultProfile();
    ENTRIES = unzipSync(buildSampleApkg());
  });

  afterEach(async () => {
    await teardownTestDatabase();
  });

  async function importToLibrary(): Promise<AnkiLibraryPackage> {
    const collection = loadCollection();
    const parsed = AnkiCollectionParser.parse(collection, {});
    const [pkg] = planAnkiLibraryPackages(parsed.cards, parsed.templateFiles, {
      title: "Sample",
      publisher: PUBLISHER,
      collectionKey: String(AnkiCollectionParser.readCollectionCreatedMs(collection)),
      profile,
      media: mediaEntries(parsed.mediaFiles),
      generator: "test",
    });
    await db.storeOwnPackage(pkg.input);
    await AnkiHistoryImporter.importHistory(
      db,
      [
        {
          deckId: directoryDeckId(pkg.ref),
          profileFsrs: { requestRetention: profile.fsrs.requestRetention, profile: profile.fsrs.profile },
          cards: pkg.ankiCards,
          cardIdOf: (id) => deriveDirectoryCardId(pkg.ref, id),
        },
      ],
      {
        collectionCreatedMs: AnkiCollectionParser.readCollectionCreatedMs(collection),
        revlogByCard: AnkiCollectionParser.readRevlog(collection),
      }
    );
    return pkg;
  }

  it("stores every deck as a library package with its history on the library ids", async () => {
    const pkg = await importToLibrary();
    const planned = pkg.input.decks.flatMap((deck) => deck.cards.map((card) => card.id));
    const [record] = await db.listDirectoryDecks();
    expect(isOwnDirectoryPackage(record)).toBe(true);
    expect(directoryPackageLabel(record)).toBe("Sample");
    expect(directoryPackageSource(record)).toBe("imported from Anki");

    const working = await db.querySql<{ id: string }>(
      "SELECT f.id AS id FROM flashcards f JOIN decks d ON d.id = f.deck_id WHERE d.filepath LIKE 'decks-directory:%'",
      [],
      { asObject: true }
    );
    expect(working.map((row) => row.id).sort()).toEqual([...planned].sort());

    const reviewed = pkg.ankiCards.find((card) => card.cardId === SAMPLE.reviewedCardId)!;
    const logs = await db.querySql<{ flashcard_id: string }>("SELECT flashcard_id FROM review_logs", [], { asObject: true });
    expect(logs.length).toBe(SAMPLE.reviewCount + SAMPLE.withHistory);
    expect(new Set(logs.map((log) => log.flashcard_id)).size).toBe(1);
    expect(planned).toContain(logs[0].flashcard_id);
    expect(reviewed).toBeDefined();
    const card = await db.getFlashcardById(logs[0].flashcard_id);
    expect(card?.state).toBe("review");
  });

  it("copies the package to notes and moves its history onto the note cards", async () => {
    const pkg = await importToLibrary();
    const packageId = directoryDeckId(pkg.ref);
    const decks = [];
    for (const deck of pkg.input.decks) {
      const rows = await db.querySql<SqlRecord>(
        "SELECT * FROM directory_cards WHERE directory_deck_id = ? AND deck_key = ? ORDER BY position",
        [packageId, deck.key],
        { asObject: true }
      );
      decks.push({ title: deck.title, cards: rows.map((row, index) => cardContentFromRow(row, index)) });
    }
    const plan = planLibraryCopy(decks, await db.getDirectoryTemplates(packageId), {
      folder: "Sample",
      deckTag: "#decks",
      headerLevel: profile.headerLevel,
    });
    for (const note of plan.notes) {
      const deckId = generateDeckId(note.path);
      await db.createDeck({ id: deckId, name: note.path, filepath: note.path, tag: "#decks", lastReviewed: null, profileId: profile.id });
      await db.syncFlashcardsForDeck({
        deckId,
        deckName: note.path,
        deckFilepath: note.path,
        deckConfig: profile,
        fileContent: note.content,
        clozeEnabled: true,
      });
    }

    const logsBefore = await db.querySql<{ flashcard_id: string }>("SELECT flashcard_id FROM review_logs", [], { asObject: true });
    const reviewedFrom = logsBefore[0].flashcard_id;
    const reviewedTo = plan.links.find((link) => link.from === reviewedFrom)!.to;

    const moved = await db.finishLibraryCopy(packageId, plan.links);
    expect(moved).toBe(logsBefore.length);
    const logsAfter = await db.querySql<{ flashcard_id: string }>("SELECT flashcard_id FROM review_logs", [], { asObject: true });
    expect(logsAfter.every((log) => log.flashcard_id === reviewedTo)).toBe(true);
    expect((await db.getFlashcardById(reviewedTo))?.state).toBe("review");
    expect(await db.listDirectoryDecks()).toEqual([]);
    expect(await db.getFlashcardById(reviewedFrom)).toBeNull();
    const noteCards = await db.querySql<{ n: number }>(
      "SELECT COUNT(*) AS n FROM flashcards f JOIN decks d ON d.id = f.deck_id WHERE d.filepath LIKE 'Sample/%'",
      [],
      { asObject: true }
    );
    expect(noteCards[0].n).toBe(plan.links.length);
  });
});
