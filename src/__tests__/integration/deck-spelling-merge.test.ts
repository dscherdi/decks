jest.unmock("sql.js");

import { generateDeckId } from "@decks/core";
import { MainDatabaseService } from "../../database/MainDatabaseService";
import { InMemoryAdapter, DatabaseTestUtils } from "./database-test-utils";

class MtimeAdapter extends InMemoryAdapter {
  public mtimeValue = 0;
  async stat(_path: string): Promise<{ type: string; size: number; mtime: number; ctime: number }> {
    return { type: "file", size: 0, mtime: this.mtimeValue, ctime: 0 };
  }
}

const NFC = "00 Inbox/Höhere Ableitungen.md".normalize("NFC");
const NFD = NFC.normalize("NFD");
// The id a decomposed listing gave the note before ids were hashed from NFC.
const NFD_ID = "deck_6t6tzp";

describe("a deck stored under a decomposed path", () => {
  let adapter: MtimeAdapter;
  let db: MainDatabaseService;

  beforeEach(async () => {
    adapter = new MtimeAdapter();
    db = new MainDatabaseService("test.db", adapter, () => {});
    await db.initialize();
  });
  afterEach(async () => {
    await db.close();
  });

  async function addTwin(target: MainDatabaseService): Promise<string[]> {
    await target.executeSql(
      `INSERT INTO decks (id, name, filepath, tag, profile_id, created, modified)
       VALUES (?, ?, ?, '#decks', 'profile_default', '2026-10-06T10:58:14.796Z', '2026-10-06 10:58:14')`,
      [NFD_ID, "Höhere Ableitungen".normalize("NFD"), NFD]
    );
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const card = DatabaseTestUtils.createTestFlashcard(NFD_ID, { id: `card_twin_${i}`, sourceFile: NFD });
      await target.createFlashcard(card);
      ids.push(card.id);
    }
    return ids;
  }

  async function deckRows(): Promise<{ id: string; filepath: string; cards: number }[]> {
    return db.querySql<{ id: string; filepath: string; cards: number }>(
      `SELECT d.id, d.filepath, (SELECT COUNT(*) FROM flashcards f WHERE f.deck_id = d.id) AS cards
       FROM decks d ORDER BY d.id`,
      [],
      { asObject: true }
    );
  }

  it("is folded into the NFC deck when a disk copy brings it back, and stays folded", async () => {
    await addTwin(db);
    await db.save();
    // This device holds only the NFC deck, as one that already folded would.
    await db.executeSql("DELETE FROM flashcards WHERE deck_id = ?", [NFD_ID]);
    await db.executeSql("DELETE FROM decks WHERE id = ?", [NFD_ID]);
    await db.createDeck({ id: generateDeckId(NFC), name: "Höhere Ableitungen", filepath: NFC, tag: "#decks", lastReviewed: null });
    await db.createFlashcard(DatabaseTestUtils.createTestFlashcard(generateDeckId(NFC), { id: "card_live", sourceFile: NFC }));

    adapter.mtimeValue = 1;
    await db.syncWithDisk();
    expect(await deckRows()).toEqual([{ id: generateDeckId(NFC), filepath: NFC, cards: 4 }]);

    adapter.mtimeValue = 2;
    await db.syncWithDisk();
    expect(await deckRows()).toEqual([{ id: generateDeckId(NFC), filepath: NFC, cards: 4 }]);
  });

  it("is folded when the database opens", async () => {
    const twinCards = await addTwin(db);
    await db.save();
    await db.close();

    db = new MainDatabaseService("test.db", adapter, () => {});
    await db.initialize();
    expect(await deckRows()).toEqual([{ id: generateDeckId(NFC), filepath: NFC, cards: 3 }]);
    const moved = await db.getFlashcardsByDeck(generateDeckId(NFC));
    expect(moved.map((card) => card.id).sort()).toEqual(twinCards);
    expect(new Set(moved.map((card) => card.sourceFile))).toEqual(new Set([NFC]));
  });
});
