jest.unmock("sql.js");

import { TFile, type App } from "obsidian";
import { MainDatabaseService } from "../../database/MainDatabaseService";
import { DatabaseTestUtils } from "./database-test-utils";
import { createTestDatabase, cleanupTestDatabase } from "../test-db-utils";
import { AnchorStamper } from "../../services/AnchorStamper";
import { ObsidianNoteAccess } from "../../services/ObsidianNoteAccess";
import { FlashcardWriter } from "../../services/FlashcardWriter";
import {
  cardIdForKey,
  generateDeckId,
  generateFlashcardId,
  generateReverseFlashcardId,
  parseOptionsFor,
  type DeckProfile,
  type ParseOptions,
} from "@decks/core";

const PATH = "/test/inline.md";
const parsing = { deckTag: "#decks", inlineDelimiter: "::", inlineReverseDelimiter: ":::" };

class TFileLike {
  public stat = { mtime: 100 };
  public extension = "md";
  constructor(public path: string) {}
}

function mockVault(content: string): { app: App; current: () => string } {
  let stored = content;
  const file = new TFileLike(PATH);
  Object.setPrototypeOf(file, TFile.prototype);
  const app = {
    vault: {
      getAbstractFileByPath: (p: string) => (p === PATH ? file : null),
      cachedRead: async () => stored,
      read: async () => stored,
      process: async (_f: TFile, fn: (c: string) => string) => {
        stored = fn(stored);
        file.stat.mtime += 1;
        return stored;
      },
    },
  } as unknown as App;
  return { app, current: () => stored };
}

describe("inline cards through the plugin's real pipeline", () => {
  let db: MainDatabaseService;
  let profile: DeckProfile;
  let deckId: string;

  beforeEach(async () => {
    db = await createTestDatabase();
    const id = await db.createProfile({ ...(await db.getDefaultProfile()), id: "profile_inline_test", name: "Inline", isDefault: false, inlineCardsEnabled: true });
    profile = (await db.getProfileById(id))!;
    const deck = DatabaseTestUtils.createTestDeck({ filepath: PATH, profileId: id });
    await db.createDeck(deck);
    deckId = deck.id;
  });

  afterEach(async () => {
    await cleanupTestDatabase(db);
  });

  const options = (): ParseOptions => parseOptionsFor(profile, parsing, { fileTitle: "inline" });

  async function sync(fileContent: string): Promise<void> {
    await db.syncFlashcardsForDeck({
      deckId,
      deckName: "Inline",
      deckFilepath: PATH,
      deckConfig: profile,
      fileContent,
      parseOptions: options(),
    });
  }

  it("keeps the profile's switch through its row", async () => {
    expect(profile.inlineCardsEnabled).toBe(true);
    await db.setDeckLastSyncedMtime(deckId, 123);
    await db.updateProfile(profile.id, { inlineCardsEnabled: false });
    expect((await db.getProfileById(profile.id))?.inlineCardsEnabled).toBe(false);
    // A parsing field changed, so the deck re-parses at its next sync.
    expect(await db.getDeckLastSyncedMtime(deckId)).toBe(0);
  });

  it("syncs, stamps, edits and re-syncs an inline card", async () => {
    const note = "## Photosynthesis\nProse.\n- Where?:::Chloroplasts\n";
    await sync(note);
    const ids = (await db.getFlashcardsByDeck(deckId)).map((c) => c.id).sort();
    expect(ids).toEqual([generateFlashcardId("Where?"), generateReverseFlashcardId("Where?")].sort());

    const env = mockVault(note);
    const stamper = new AnchorStamper(new ObsidianNoteAccess(env.app), db, undefined, () => parsing);
    const card = (await db.getFlashcardById(generateFlashcardId("Where?")))!;
    const outcome = await stamper.ensureAnchored(card);
    expect(outcome.ok).toBe(true);
    const value = /%%dk:t:([0-9a-z]+)%%/.exec(env.current())![1];
    expect(cardIdForKey(`t:${value}`)).toBe(card.id);
    expect(cardIdForKey(`t:${value}:rev`)).toBe(generateReverseFlashcardId("Where?"));

    await sync(env.current());
    const writer = new FlashcardWriter(env.app, async () => options());
    const stamped = (await db.getFlashcardById(card.id))!;
    const result = await writer.editFlashcard(stamped, { type: "table", front: "Where exactly?", back: "Chloroplasts", notes: "", bidirectional: true });
    expect(result).toEqual({ ok: true });
    expect(env.current()).toContain(`- Where exactly?:::Chloroplasts %%dk:t:${value}%%`);

    await sync(env.current());
    const after = await db.getFlashcardsByDeck(deckId);
    expect(after.map((c) => c.id).sort()).toEqual(ids);
    expect(after.find((c) => c.id === card.id)?.front).toBe("Where exactly?");
  });

  it("keeps the first of two lines with the same question and reports the second", async () => {
    const result = await db.syncFlashcardsForDeck({
      deckId,
      deckName: "Inline",
      deckFilepath: PATH,
      deckConfig: profile,
      fileContent: "## S\nSame?::first\n## T\nSame?::second\n",
      parseOptions: options(),
    });
    expect(result.duplicatesSkipped).toBe(1);
    expect((await db.getFlashcardsByDeck(deckId)).map((c) => [c.front, c.back])).toEqual([["Same?", "first"]]);
  });

  describe("canvas decks", () => {
    function canvas(nodes: Array<{ id: string; text: string }>, edges: Array<[string, string]> = []): string {
      return JSON.stringify({
        nodes: nodes.map((n) => ({ id: n.id, type: "text", text: n.text, x: 0, y: 0, width: 1, height: 1 })),
        edges: edges.map(([from, to], i) => ({ id: `e${i}`, fromNode: from, toNode: to })),
      });
    }

    async function syncCanvas(content: string) {
      const filepath = "/boards/b.canvas";
      const deck = DatabaseTestUtils.createTestDeck({ id: generateDeckId(filepath), filepath, profileId: profile.id });
      await db.createDeck(deck);
      await db.syncFlashcardsForDeck({
        deckId: deck.id,
        deckName: "b",
        deckFilepath: filepath,
        deckConfig: profile,
        fileContent: content,
        parseOptions: options(),
      });
      return await db.getFlashcardsByDeck(deck.id);
    }

    it("reads a standalone node's inline lines without a heading, with node-scoped ids", async () => {
      const cards = await syncCanvas(
        canvas([
          { id: "n1", text: "Capital?::Paris\nprose" },
          { id: "n2", text: "Capital?::Rome" },
          { id: "n3", text: "## Heading\nbody" },
        ])
      );
      const inline = cards.filter((c) => c.front === "Capital?");
      expect(inline.map((c) => c.id).sort()).toEqual(
        [generateFlashcardId("Capital?", "n1"), generateFlashcardId("Capital?", "n2")].sort()
      );
      expect(cards.find((c) => c.sourceNodeId === "n3")?.type).toBe("header-paragraph");
    });

    it("gives a node mixing a heading and inline lines only its inline cards", async () => {
      const cards = await syncCanvas(canvas([{ id: "n1", text: "## Heading\nQ::A" }]));
      expect(cards.map((c) => [c.front, c.breadcrumb])).toEqual([["Q", "Heading"]]);
    });

    it("leaves connected nodes as spatial endpoints", async () => {
      const cards = await syncCanvas(canvas([{ id: "a", text: "Q::A" }, { id: "b", text: "Other" }], [["a", "b"]]));
      expect(cards.map((c) => c.type)).toEqual(["spatial"]);
    });
  });
});
