import type { MainDatabaseService } from "../../database/MainDatabaseService";
import { DatabaseTestUtils, setupTestDatabase, teardownTestDatabase } from "./database-test-utils";

// A deck's cards studied today: read from today's reviews, not by probing each card's history.
describe("Counting a deck's cards studied today", () => {
  let db: MainDatabaseService;

  beforeEach(async () => {
    db = await setupTestDatabase();
    await db.createDeck(DatabaseTestUtils.createTestDeck({ id: "today_deck", filepath: "today.md" }));
    for (let i = 0; i < 4; i++) {
      await db.createFlashcard(DatabaseTestUtils.createTestFlashcard("today_deck", { id: `today_card_${i}` }));
    }
    // Local noon, so the reviews a few minutes back are always today's.
    const noon = new Date();
    noon.setHours(12, 0, 0, 0);
    jest.useFakeTimers({
      now: noon,
      doNotFake: ["nextTick", "setImmediate", "clearImmediate", "setTimeout", "clearTimeout",
        "setInterval", "clearInterval", "queueMicrotask", "hrtime", "performance"],
    });
    const now = noon.getTime();
    for (let i = 0; i < 6; i++) {
      await db.insertReviewLog(
        DatabaseTestUtils.createTestReviewLog(`today_card_${i % 4}`, {
          id: `today_log_${i}`,
          reviewedAt: new Date(now - i * 60_000).toISOString(),
          oldState: i % 2 === 0 ? "new" : "review",
        })
      );
    }
    // Yesterday's and another deck's reviews are not today's for this deck.
    await db.insertReviewLog(
      DatabaseTestUtils.createTestReviewLog("today_card_0", { id: "old_log", reviewedAt: new Date(now - 3 * 86_400_000).toISOString() })
    );
    await db.insertReviewLog(DatabaseTestUtils.createTestReviewLog("elsewhere", { id: "other_log", reviewedAt: new Date(now).toISOString() }));
  });

  afterEach(async () => {
    jest.useRealTimers();
    await teardownTestDatabase();
  });

  it("counts distinct cards by kind, from today's range of the review log", async () => {
    const read = jest.spyOn(db, "querySql");
    expect(await db.countNewCardsToday("today_deck", 0)).toBe(2);
    expect(await db.countReviewCardsToday("today_deck", 0)).toBe(2);
    const counts = read.mock.calls.filter(([sql]) => /COUNT\(DISTINCT r\.flashcard_id\)/.test(String(sql)));
    read.mockRestore();
    expect(counts).toHaveLength(2);
    for (const [sql, params] of counts) {
      const plan = (await db.querySql<{ detail: string }>(`EXPLAIN QUERY PLAN ${String(sql)}`, params ?? [], { asObject: true }))
        .map((row) => row.detail)
        .join(" | ");
      expect(plan).toMatch(/SEARCH r USING INDEX idx_review_logs_reviewed_at/);
      expect(plan).not.toMatch(/idx_review_logs_join|idx_review_logs_flashcard_id/);
    }
  });
});
