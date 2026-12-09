import { MainDatabaseService } from "../../database/MainDatabaseService";
import { StatisticsService, TagGroupService, findScope, scopeDeckIds } from "@decks/core";
import { DEFAULT_SETTINGS } from "../../settings";
import { setupTestDatabase, teardownTestDatabase, DatabaseTestUtils } from "./database-test-utils";

describe("statistics scope tree", () => {
  let db: MainDatabaseService;
  let stats: StatisticsService;

  beforeEach(async () => {
    db = await setupTestDatabase();
    stats = new StatisticsService(db, DEFAULT_SETTINGS);
    const decks: [string, string, string, string[]][] = [
      ["alphabet", "Inbox/Alphabet.md", "#decks/math", []],
      ["calculus", "Inbox/Calculus.md", "#decks/math/calculus", ["#math/analysis"]],
      ["verbs", "Flashcards/German/Verbs.md", "#decks/german", ["#languages"]],
      ["guitar", "Guitar.md", "#decks", ["#music"]],
    ];
    for (const [id, filepath, tag, fileTags] of decks) {
      await db.createDeck(DatabaseTestUtils.createTestDeck({ id, name: id, filepath, tag }));
      if (fileTags.length > 0) await db.setDeckFileTags(id, fileTags);
    }
    for (const [deckId, count] of [["alphabet", 2], ["calculus", 3], ["verbs", 1]] as const) {
      for (let i = 0; i < count; i++) {
        await db.createFlashcard(DatabaseTestUtils.createTestFlashcard(deckId, { front: `${deckId} ${i}`, back: "b" }));
      }
    }
  });

  afterEach(async () => {
    await teardownTestDatabase();
  });

  it("covers a tag's sub-tags and counts its cards", async () => {
    const tree = await stats.getScopeTree();
    expect(scopeDeckIds(tree, "tag:#decks/math").sort()).toEqual(["alphabet", "calculus"]);
    expect(findScope(tree, "tag:#decks/math")?.cards).toBe(5);
    expect(scopeDeckIds(tree, "folder:Flashcards")).toEqual(["verbs"]);
    expect(tree.cards).toBe(6);
  });

  it("gives every tag the same decks as the Decks panel's tag groups", async () => {
    const tree = await stats.getScopeTree();
    const profile = (await db.getProfileById("profile_default"))!;
    const withProfiles = (await db.getAllDecks()).map((deck) => ({ ...deck, profile }));
    const groups = await new TagGroupService(db).aggregateByTag(withProfiles);
    expect(groups.length).toBeGreaterThan(5);
    for (const group of groups) {
      expect([group.tag, scopeDeckIds(tree, `tag:${group.tag}`).sort()]).toEqual([group.tag, [...group.deckIds].sort()]);
    }
  });
});
