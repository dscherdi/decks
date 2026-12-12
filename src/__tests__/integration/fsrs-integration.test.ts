import { MainDatabaseService } from "../../database/MainDatabaseService";
import { FSRS } from "@decks/core";
import { Scheduler } from "@decks/core";
import { BackupService } from "../../services/BackupService";
import {
  DatabaseTestUtils,
  setupTestDatabase,
  teardownTestDatabase,
} from "./database-test-utils";
import { Deck, Flashcard } from "../../database/types";
import { DEFAULT_PROFILE_ID } from "../../database/types";
import { DEFAULT_FSRS_PARAMETERS } from "@decks/core";
import {
  FSRS7_DEFAULT_WEIGHTS,
  FSRS7_SET_VERSION,
  HIDDEN_LIVE_SET,
  fsrs7FromS90,
  fsrs7Init,
  fsrs7IntervalDays,
  fsrs7Recall,
  fsrs7S90,
  fsrs7Step,
} from "@decks/core";

describe("FSRS Algorithm Integration Tests", () => {
  let db: MainDatabaseService;
  let fsrs: FSRS;
  let scheduler: Scheduler;
  let testDeck: Deck;

  beforeEach(async () => {
    db = await setupTestDatabase();
    fsrs = new FSRS(DEFAULT_FSRS_PARAMETERS);

    // Create minimal dependencies for Scheduler
    const mockSettings = {
      review: { nextDayStartsAt: 4, showProgress: true, enableKeyboardShortcuts: true, sessionDuration: 25 },
      backup: { enableAutoBackup: false, maxBackups: 3 },
      debug: { enableLogging: false, performanceLogs: false },
    } as any;
    const mockBackupService = {
      createBackup: jest.fn(),
    } as any;

    scheduler = new Scheduler(db, mockSettings, mockBackupService);

    testDeck = DatabaseTestUtils.createTestDeck({
      config: {
        hasNewCardsLimitEnabled: false,
        newCardsPerDay: 20,
        hasReviewCardsLimitEnabled: false,
        reviewCardsPerDay: 100,
        reviewOrder: "due-date",
        headerLevel: 2,
        fsrs: {
          requestRetention: 0.9,
          profile: "STANDARD",
        },
      },
    });
    await db.createDeck(testDeck);
  });

  afterEach(async () => {
    await teardownTestDatabase();
  });

  describe("New Card Learning Progression", () => {
    let newFlashcard: Flashcard;

    beforeEach(async () => {
      newFlashcard = DatabaseTestUtils.createTestFlashcard(testDeck.id, {
        front: "What is the capital of France?",
        back: "Paris",
        state: "new",
      });
      await db.createFlashcard(newFlashcard);
    });

    it("should handle Again rating on new card", async () => {
      const flashcard = await scheduler.rate(newFlashcard.id, "again");

      // Verify database persistence
      const dbCard = await db.getFlashcardById(newFlashcard.id);
      expect(dbCard!.state).toBe("review");
      expect(dbCard!.repetitions).toBe(1);
      expect(dbCard!.lapses).toBe(1);
      expect(dbCard!.stability).toBeGreaterThan(0);
      expect(dbCard!.difficulty).toBeGreaterThanOrEqual(1);
      expect(dbCard!.difficulty).toBeLessThanOrEqual(10);

      // Verify review log creation
      const reviewLogs = await db.getAllReviewLogs();
      const cardLogs = reviewLogs.filter(
        (log) => log.flashcardId === flashcard.id
      );
      expect(reviewLogs).toHaveLength(1);
      expect(reviewLogs[0].rating).toBe(1);
      expect(reviewLogs[0].oldState).toBe("new");
      expect(reviewLogs[0].newState).toBe("review");
      expect(reviewLogs[0].newLapses).toBe(1);
    });

    it("should handle Hard rating on new card", async () => {
      const now = new Date();
      const flashcard = await scheduler.rate(newFlashcard.id, "hard");

      const dbCard = await db.getFlashcardById(newFlashcard.id);
      expect(dbCard!.state).toBe("review");
      expect(dbCard!.repetitions).toBe(1);
      expect(dbCard!.lapses).toBe(0);
      expect(dbCard!.stability).toBeGreaterThan(0);

      // Hard should give smaller initial stability than Good
      const reviewLog = await db.getLatestReviewLogForFlashcard(
        newFlashcard.id
      );
      expect(reviewLog!.newStability).toBeLessThan(3.0);
    });

    it("should handle Good rating on new card", async () => {
      const now = new Date();
      const flashcard = await scheduler.rate(newFlashcard.id, "good");

      const dbCard = await db.getFlashcardById(newFlashcard.id);
      expect(dbCard!.state).toBe("review");
      expect(dbCard!.repetitions).toBe(1);
      expect(dbCard!.lapses).toBe(0);

      const reviewLog = await db.getLatestReviewLogForFlashcard(
        newFlashcard.id
      );
      expect(reviewLog!.newStability).toBeGreaterThan(1.0);
      expect(reviewLog!.newStability).toBeLessThan(10.0);
    });

    it("should handle Easy rating on new card", async () => {
      const now = new Date();
      const flashcard = await scheduler.rate(newFlashcard.id, "easy");

      const dbCard = await db.getFlashcardById(newFlashcard.id);
      expect(dbCard!.state).toBe("review");
      expect(dbCard!.repetitions).toBe(1);
      expect(dbCard!.lapses).toBe(0);

      // Easy should give highest initial stability
      const reviewLog = await db.getLatestReviewLogForFlashcard(
        newFlashcard.id
      );
      expect(reviewLog!.newStability).toBeGreaterThan(5.0);
    });

    it("should maintain monotonic intervals across ratings", async () => {
      const now = new Date();

      // Test all four ratings on identical cards
      const cards: Flashcard[] = [];
      const ratings: Array<"again" | "hard" | "good" | "easy"> = [
        "again",
        "hard",
        "good",
        "easy",
      ];

      for (let i = 0; i < 4; i++) {
        const card = DatabaseTestUtils.createTestFlashcard(testDeck.id, {
          front: `Test Question ${i}`,
          back: `Test Answer ${i}`,
        });
        await db.createFlashcard(card);
        await scheduler.rate(card.id, ratings[i]);
        const updatedCard = await db.getFlashcardById(card.id);
        if (updatedCard) {
          cards.push(updatedCard);
        }
      }

      // Intervals should be monotonic: Again ≤ Hard ≤ Good ≤ Easy
      if (cards.length >= 4) {
        expect(cards[0].interval).toBeLessThanOrEqual(cards[1].interval);
        expect(cards[1].interval).toBeLessThanOrEqual(cards[2].interval);
        expect(cards[2].interval).toBeLessThanOrEqual(cards[3].interval);
      }
    });
  });

  describe("Review Card Progression", () => {
    let reviewFlashcard: Flashcard;

    beforeEach(async () => {
      // Create a card that's already in review state
      reviewFlashcard = DatabaseTestUtils.createTestFlashcard(testDeck.id, {
        state: "review",
        repetitions: 2,
        stability: 5.0,
        difficulty: 6.0,
        interval: 2880, // 2 days
        lastReviewed: new Date(
          Date.now() - 3 * 24 * 60 * 60 * 1000
        ).toISOString(),
      });
      await db.createFlashcard(reviewFlashcard);
    });

    it("should handle lapse (Again) on review card", async () => {
      const now = new Date();
      const updatedCard = await scheduler.rate(reviewFlashcard.id, "again");

      const dbCard = await db.getFlashcardById(reviewFlashcard.id);
      expect(dbCard!.state).toBe("review");
      expect(dbCard!.repetitions).toBe(3); // Incremented
      expect(dbCard!.lapses).toBe(1); // Incremented from 0
      expect(dbCard!.stability).toBeLessThan(5.0); // Reduced due to lapse
      expect(dbCard!.interval).toBeLessThan(2880); // Shorter interval

      const reviewLog = await db.getLatestReviewLogForFlashcard(
        reviewFlashcard.id
      );
      expect(reviewLog!.rating).toBe(1);
      expect(reviewLog!.oldStability).toBe(5.0);
      expect(reviewLog!.newStability).toBeLessThan(5.0);
    });

    it("should handle successful review progression", async () => {
      const now = new Date();
      const flashcard = await scheduler.rate(reviewFlashcard.id, "good");

      const dbCard = await db.getFlashcardById(reviewFlashcard.id);
      expect(dbCard!.state).toBe("review");
      expect(dbCard!.repetitions).toBe(3);
      expect(dbCard!.lapses).toBe(0); // No lapse
      expect(dbCard!.stability).toBeGreaterThan(5.0); // Increased
      expect(dbCard!.interval).toBeGreaterThan(2880); // Longer interval

      const reviewLog = await db.getLatestReviewLogForFlashcard(
        reviewFlashcard.id
      );
      expect(reviewLog!.newStability).toBeGreaterThan(5.0);
    });

    it("should calculate retrievability correctly", async () => {
      const now = new Date();

      // Test with different elapsed times
      const testCases = [
        {
          elapsedDays: 1,
          expectedRetrievability: { min: 0.7, max: 1.0 },
        },
        {
          elapsedDays: 5,
          expectedRetrievability: { min: 0.3, max: 0.95 },
        },
        {
          elapsedDays: 10,
          expectedRetrievability: { min: 0.1, max: 0.85 },
        },
      ];

      for (const testCase of testCases) {
        const card = DatabaseTestUtils.createTestFlashcard(testDeck.id, {
          state: "review",
          stability: 5.0,
          lastReviewed: new Date(
            now.getTime() - testCase.elapsedDays * 24 * 60 * 60 * 1000
          ).toISOString(),
        });
        await db.createFlashcard(card);
        await scheduler.rate(card.id, "good");

        // No history: FSRS-7's defaults start from the card's stored stability.
        const w = [...FSRS7_DEFAULT_WEIGHTS];
        const seeded = fsrs7FromS90(5.0, card.difficulty, w);
        const reviewLog = await db.getLatestReviewLogForFlashcard(card.id);
        expect(reviewLog!.retrievability).toBeCloseTo(fsrs7Recall(seeded, testCase.elapsedDays, w), 3);
        expect(reviewLog!.retrievability).toBeGreaterThanOrEqual(testCase.expectedRetrievability.min);
      }
    });
  });

  describe("FSRS Parameter Compliance", () => {
    it("should respect request retention in interval calculation", async () => {
      // Create two profiles with different retention targets
      const highRetentionProfileId = await db.createProfile({
        id: "profile_high_retention",
        name: "High Retention Profile",
        hasNewCardsLimitEnabled: false,
        newCardsPerDay: 20,
        hasReviewCardsLimitEnabled: false,
        reviewCardsPerDay: 100,
        reviewOrder: "due-date",
        headerLevel: 2,
        fsrs: {
          requestRetention: 0.95,
          profile: "STANDARD",
        },
        isDefault: false,
      });

      const lowRetentionProfileId = await db.createProfile({
        id: "profile_low_retention",
        name: "Low Retention Profile",
        hasNewCardsLimitEnabled: false,
        newCardsPerDay: 20,
        hasReviewCardsLimitEnabled: false,
        reviewCardsPerDay: 100,
        reviewOrder: "due-date",
        headerLevel: 2,
        fsrs: {
          requestRetention: 0.8,
          profile: "STANDARD",
        },
        isDefault: false,
      });

      // Create two decks using different profiles
      const highRetentionDeck = DatabaseTestUtils.createTestDeck({
        name: "High Retention Deck",
        filepath: "/high-retention.md",
        tag: "high-retention",
        profileId: highRetentionProfileId,
      });

      const lowRetentionDeck = DatabaseTestUtils.createTestDeck({
        name: "Low Retention Deck",
        filepath: "/low-retention.md",
        tag: "low-retention",
        profileId: lowRetentionProfileId,
      });

      await db.createDeck(highRetentionDeck);
      await db.createDeck(lowRetentionDeck);

      // Create identical cards in each deck
      const card1 = DatabaseTestUtils.createTestFlashcard(
        highRetentionDeck.id,
        { state: "review", stability: 5.0, repetitions: 2 }
      );
      const card2 = DatabaseTestUtils.createTestFlashcard(lowRetentionDeck.id, {
        state: "review",
        stability: 5.0,
        repetitions: 2,
      });
      await db.createFlashcard(card1);
      await db.createFlashcard(card2);

      // Rate both cards with "good"
      await scheduler.rate(card1.id, "good");
      await scheduler.rate(card2.id, "good");

      const highCard = await db.getFlashcardById(card1.id);
      const lowCard = await db.getFlashcardById(card2.id);

      // Higher retention target should result in shorter intervals (more frequent reviews)
      expect(highCard!.interval).toBeLessThan(lowCard!.interval);
    });

    it("should enforce maximum interval limits", async () => {
      const limitedFSRS = new FSRS({
        ...DEFAULT_FSRS_PARAMETERS,
      });
      const testScheduler = scheduler;

      // Create card with very high stability that would normally exceed limit
      const card = DatabaseTestUtils.createTestFlashcard(testDeck.id, {
        state: "review",
        stability: 100.0, // Very high stability
        repetitions: 10,
      });
      await db.createFlashcard(card);

      const now = new Date();
      await scheduler.rate(card.id, "easy"); // Easy rating

      const updatedCard = await db.getFlashcardById(card.id);
      // Maximum interval is 36500 days (100 years), so 144000 minutes (100 days) is valid
      expect(updatedCard!.interval).toBeLessThanOrEqual(36500 * 24 * 60); // 36500 days in minutes
    });
  });

  describe("Scheduler Integration", () => {
    it("should provide correct next card for review", async () => {
      // Create cards with different due dates
      const now = new Date();
      const cards: Flashcard[] = [];

      for (let i = 0; i < 3; i++) {
        const card = DatabaseTestUtils.createTestFlashcard(testDeck.id, {
          front: `Test Question ${i}`,
          state: "review",
          dueDate: new Date(
            now.getTime() - (3 - i) * 60 * 60 * 1000
          ).toISOString(), // Different overdue amounts
        });
        await db.createFlashcard(card);
        const createdCard = await db.getFlashcardById(card.id);
        if (createdCard) {
          cards.push(createdCard);
        }
      }

      // Should return the most overdue card first
      const nextCard = await scheduler.getNext(now, testDeck.id);
      expect(nextCard).toBeTruthy();
      expect(nextCard!.id).toBe(cards[0].id); // Most overdue
    });

    it("should generate scheduling previews correctly", async () => {
      const card = DatabaseTestUtils.createTestFlashcard(testDeck.id, {
        state: "review",
        stability: 50.0,
        difficulty: 5.0,
        interval: 43200, // 30 days
      });
      await db.createFlashcard(card);

      // Should not exceed maximum interval
      const now = new Date();
      await scheduler.rate(card.id, "easy");
      const preview = await scheduler.preview(card.id);

      expect(preview?.again).toBeTruthy();
      expect(preview?.hard).toBeTruthy();
      expect(preview?.good).toBeTruthy();
      expect(preview?.easy).toBeTruthy();

      // Intervals should be monotonic
      if (preview) {
        expect(preview.again.interval).toBeLessThanOrEqual(
          preview.hard.interval
        );
        expect(preview.hard.interval).toBeLessThanOrEqual(
          preview.good.interval
        );
        expect(preview.good.interval).toBeLessThanOrEqual(
          preview.easy.interval
        );
      }
    });

    it("should handle review session workflow", async () => {
      // Create multiple cards
      const cards: Flashcard[] = [];
      for (let i = 0; i < 5; i++) {
        const card = DatabaseTestUtils.createTestFlashcard(testDeck.id, {
          front: `Question ${i}`,
          back: `Answer ${i}`,
          state: "review",
          dueDate: new Date().toISOString(), // All due now
        });
        await db.createFlashcard(card);
        const createdCard = await db.getFlashcardById(card.id);
        if (createdCard) {
          cards.push(createdCard);
        }
      }

      const now = new Date();

      // Start review session
      const session = await scheduler.startReviewSession(testDeck.id, now);
      expect(session).toBeDefined();

      // Review cards in sequence
      let reviewedCount = 0;
      while (reviewedCount < 3 && reviewedCount < cards.length) {
        await scheduler.rate(cards[reviewedCount].id, "good");
        reviewedCount++;
      }

      // Check session progress
      expect(session).toBeDefined();
    });
  });

  describe("Data Integrity and Persistence", () => {
    it("should maintain FSRS data consistency across operations", async () => {
      const card = DatabaseTestUtils.createTestFlashcard(testDeck.id);
      await db.createFlashcard(card);

      const now = new Date();

      // Perform multiple reviews
      const ratings: Array<"again" | "hard" | "good" | "easy"> = [
        "good",
        "easy",
        "hard",
        "good",
        "easy",
      ];
      for (let i = 0; i < ratings.length; i++) {
        await scheduler.rate(card.id, ratings[i]);
      }

      // Verify data consistency
      const finalCard = await db.getFlashcardById(card.id);
      const allLogs = await db.getAllReviewLogs();
      const reviewLogs = allLogs.filter((log) => log.flashcardId === card.id);

      expect(reviewLogs).toHaveLength(5);
      expect(finalCard!.repetitions).toBe(5); // After 5 reviews, should have 5 repetitions

      // Verify FSRS parameters are within valid ranges
      DatabaseTestUtils.expectValidFSRSData(finalCard!);

      // Verify review logs capture state transitions
      // Note: repetitions may not always increase (e.g., "hard" or "again" ratings can reset)
      for (let i = 0; i < reviewLogs.length; i++) {
        expect(reviewLogs[i].newRepetitions).toBeGreaterThanOrEqual(0);
        expect(reviewLogs[i].newStability).toBeGreaterThan(0);
        expect(reviewLogs[i].newDifficulty).toBeGreaterThan(0);
      }
    });

    it("should handle progress restoration from review logs", async () => {
      // Create card with review history
      const card = DatabaseTestUtils.createTestFlashcard(testDeck.id);
      await db.createFlashcard(card);

      await scheduler.rate(card.id, "good");
      await scheduler.rate(card.id, "easy");

      // Get the reviewed card state
      const reviewedCard = await db.getFlashcardById(card.id);
      const originalStability = reviewedCard!.stability;
      const originalRepetitions = reviewedCard!.repetitions;

      // Simulate card recreation (e.g., deck sync)
      await db.deleteFlashcard(card.id);

      // Create new card with same ID
      const newCard = DatabaseTestUtils.createTestFlashcard(testDeck.id, {
        id: card.id,
        front: card.front,
        back: card.back,
        state: "new", // Reset state
        stability: 0,
        repetitions: 0,
      });
      await db.createFlashcard(newCard);

      // Restore progress from review logs
      const latestReview = await db.getLatestReviewLogForFlashcard(card.id);
      expect(latestReview).toBeTruthy();

      // Update card with restored data
      const restoredCard: Flashcard = {
        ...newCard,
        state: latestReview!.newState as "new" | "review",
        stability: latestReview!.newStability,
        difficulty: latestReview!.newDifficulty,
        repetitions: latestReview!.newRepetitions,
        lapses: latestReview!.newLapses,
        lastReviewed: latestReview!.reviewedAt,
        interval: latestReview!.newIntervalMinutes,
        dueDate: new Date(
          new Date(latestReview!.reviewedAt).getTime() +
            latestReview!.newIntervalMinutes * 60 * 1000
        ).toISOString(),
      };

      await db.updateFlashcard(restoredCard.id, restoredCard);
      const finalCard = await db.getFlashcardById(card.id);

      // Verify restoration
      expect(finalCard!.stability).toBe(originalStability);
      expect(finalCard!.repetitions).toBe(originalRepetitions);
      expect(finalCard!.state).toBe("review");
    });
  });

  describe("Training data selection", () => {
    function makeLog(
      flashcardId: string,
      profile: "STANDARD" | "TRAINED" | "INTENSIVE",
      reviewedAt: string
    ) {
      return {
        flashcardId,
        lastReviewedAt: reviewedAt,
        reviewedAt,
        rating: 3 as const,
        ratingLabel: "good" as const,
        oldState: "review" as const,
        oldRepetitions: 1,
        oldLapses: 0,
        oldStability: 1,
        oldDifficulty: 5,
        newState: "review" as const,
        newRepetitions: 2,
        newLapses: 0,
        newStability: 2,
        newDifficulty: 5,
        oldIntervalMinutes: 1440,
        newIntervalMinutes: 2880,
        oldDueAt: reviewedAt,
        newDueAt: reviewedAt,
        elapsedDays: 1,
        retrievability: 0.9,
        requestRetention: 0.9,
        profile,
        maximumIntervalDays: 36500,
        minMinutes: 1,
        fsrsWeightsVersion: "test",
        schedulerVersion: "test",
      };
    }

    it("includes every profile's review logs (STANDARD, TRAINED, and legacy INTENSIVE)", async () => {
      await db.createReviewLog(makeLog("card_std", "STANDARD", "2025-01-01T10:00:00.000Z"));
      await db.createReviewLog(makeLog("card_trn", "TRAINED", "2025-01-02T10:00:00.000Z"));
      await db.createReviewLog(makeLog("card_int", "INTENSIVE", "2025-01-03T10:00:00.000Z"));

      const logs = await db.getReviewLogsForTraining();

      const profiles = logs.map((l) => l.profile).sort();
      expect(profiles).toEqual(["INTENSIVE", "STANDARD", "TRAINED"]);
      // Oldest-first ordering for chronological replay.
      expect(logs[0].reviewedAt < logs[logs.length - 1].reviewedAt).toBe(true);
    });
  });

  describe("Trained weight sets", () => {
    const baseSet = {
      weights: Array.from({ length: 21 }, (_, i) => i * 0.01),
      reviewsTrained: 500,
      cardsTrained: 50,
      beforeLogLoss: 0.36,
      afterLogLoss: 0.34,
      steps: 100,
      durationMs: 1234,
      weightsVersion: "fsrs-6",
    };

    it("returns the newest live set as active and supersedes older ones", async () => {
      await db.saveTrainedWeightSet({ ...baseSet, trainedAt: "2025-01-01T00:00:00.000Z" });
      const second = await db.saveTrainedWeightSet({
        ...baseSet,
        weights: baseSet.weights.map((w) => w + 1),
        trainedAt: "2025-02-01T00:00:00.000Z",
      });

      const active = await db.getActiveTrainedWeightSet();
      expect(active?.id).toBe(second);
      expect(active?.weights).toHaveLength(21);
      expect(active?.weights[1]).toBeCloseTo(1.01, 5);
      expect(await db.getAllTrainedWeightSets()).toHaveLength(2);
    });

    it("clearTrainedWeights soft-deletes every set so none is active", async () => {
      await db.saveTrainedWeightSet({ ...baseSet, trainedAt: "2025-01-01T00:00:00.000Z" });
      await db.clearTrainedWeights();

      expect(await db.getActiveTrainedWeightSet()).toBeNull();
      expect(await db.getAllTrainedWeightSets()).toHaveLength(0);
    });

    it("stamps the active weight set id on review logs for a TRAINED deck", async () => {
      // Flip the default profile to TRAINED so the test deck uses trained weights.
      const profile = await db.getProfileById(DEFAULT_PROFILE_ID);
      expect(profile).not.toBeNull();
      await db.updateProfile(DEFAULT_PROFILE_ID, {
        fsrs: { requestRetention: profile!.fsrs.requestRetention, profile: "TRAINED" },
      });

      const setId = await db.saveTrainedWeightSet({
        ...baseSet,
        trainedAt: "2025-03-01T00:00:00.000Z",
      });

      const card = DatabaseTestUtils.createTestFlashcard(testDeck.id, {
        id: "ws-card-1",
        state: "new",
      });
      await db.createFlashcard(card);

      await scheduler.rate(card.id, "good");

      const log = await db.getLatestReviewLogForFlashcard(card.id);
      expect(log?.profile).toBe("TRAINED");
      expect(log?.fsrsWeightSetId).toBe(setId);
    });

    const fsrs7Set = {
      ...baseSet,
      weights: [...FSRS7_DEFAULT_WEIGHTS],
      weightsVersion: FSRS7_SET_VERSION,
      trainedAt: "2025-04-01T00:00:00.000Z",
    };

    async function useTrainedProfile(): Promise<void> {
      const profile = await db.getProfileById(DEFAULT_PROFILE_ID);
      await db.updateProfile(DEFAULT_PROFILE_ID, {
        fsrs: { requestRetention: profile!.fsrs.requestRetention, profile: "TRAINED" },
      });
    }

    it("keeps FSRS-7 sets out of the FSRS-6 query and out of older builds' query", async () => {
      const usable = await db.saveTrainedWeightSet({ ...baseSet, trainedAt: "2025-03-01T00:00:00.000Z" });
      const set7 = await db.saveTrainedWeightSet(fsrs7Set);

      expect((await db.getActiveTrainedWeightSet())?.id).toBe(usable);
      expect((await db.getActiveTrainedWeightSet(FSRS7_SET_VERSION))?.id).toBe(set7);
      const older = await db.querySql<{ id: string }>(
        "SELECT id FROM fsrs_weight_sets WHERE deleted_at IS NULL ORDER BY trained_at DESC LIMIT 1",
        [],
        { asObject: true }
      );
      expect(older[0]?.id).toBe(usable);
    });

    it("schedules a trained deck with the active FSRS-7 set", async () => {
      await useTrainedProfile();
      await db.saveTrainedWeightSet({ ...baseSet, trainedAt: "2025-03-01T00:00:00.000Z" });
      const set7 = await db.saveTrainedWeightSet(fsrs7Set);
      const w = fsrs7Set.weights;
      const retention = (await db.getProfileById(DEFAULT_PROFILE_ID))!.fsrs.requestRetention;

      const card = DatabaseTestUtils.createTestFlashcard(testDeck.id, { id: "f7-card-1", state: "new" });
      await db.createFlashcard(card);
      await scheduler.rate(card.id, "good");

      const first = await db.getLatestReviewLogForFlashcard(card.id);
      const init = fsrs7Init(3, w);
      expect(first?.fsrsWeightSetId).toBe(set7);
      expect(first?.fsrsWeightsVersion).toBe("TRAINED-v7");
      expect(first?.retrievability).toBe(1);
      expect(first?.newStability).toBeCloseTo(fsrs7S90(init, w), 6);
      expect(first?.newIntervalMinutes).toBeCloseTo(fsrs7IntervalDays(init, retention, w) * 1440, 3);

      // Move the first review five days back, then review again.
      const fiveDaysAgo = new Date(Date.now() - 5 * 86400000).toISOString();
      await db.executeSql("UPDATE review_logs SET reviewed_at = ? WHERE id = ?", [fiveDaysAgo, first!.id]);
      await db.updateFlashcard(card.id, { lastReviewed: fiveDaysAgo });
      await scheduler.rate(card.id, "good");

      const second = await db.getLatestReviewLogForFlashcard(card.id);
      expect(second?.retrievability).toBeCloseTo(fsrs7Recall(init, 5, w), 3);
      expect(second?.newStability).toBeCloseTo(fsrs7S90(fsrs7Step(init, 5, 3, w), w), 2);
      expect((await db.getFlashcardById(card.id))?.stability).toBeCloseTo(second!.newStability, 6);
    });

    it("seeds a reviewed card with no history from its stored stability", async () => {
      await useTrainedProfile();
      await db.saveTrainedWeightSet(fsrs7Set);
      const w = fsrs7Set.weights;
      const lastReviewed = new Date(Date.now() - 10 * 86400000).toISOString();
      const card = DatabaseTestUtils.createTestFlashcard(testDeck.id, {
        id: "f7-card-2",
        state: "review",
        stability: 12,
        difficulty: 6,
        repetitions: 4,
        interval: 17280,
        lastReviewed,
        dueDate: lastReviewed,
      });
      await db.createFlashcard(card);
      await scheduler.rate(card.id, "good");

      const log = await db.getLatestReviewLogForFlashcard(card.id);
      const seeded = fsrs7FromS90(12, 6, w);
      expect(fsrs7S90(seeded, w)).toBeCloseTo(12, 3);
      expect(log?.retrievability).toBeCloseTo(fsrs7Recall(seeded, 10, w), 3);
      expect(log?.fsrsWeightsVersion).toBe("TRAINED-v7");
    });

    it("schedules standard decks with FSRS-7's default weights", async () => {
      await db.saveTrainedWeightSet(fsrs7Set);
      const card = DatabaseTestUtils.createTestFlashcard(testDeck.id, { id: "f7-card-3", state: "new" });
      await db.createFlashcard(card);
      await scheduler.rate(card.id, "good");
      const log = await db.getLatestReviewLogForFlashcard(card.id);
      const w = [...FSRS7_DEFAULT_WEIGHTS];
      expect(log?.fsrsWeightsVersion).toBe("STANDARD-v7");
      expect(log?.fsrsWeightSetId ?? null).toBeNull();
      expect(log?.newStability).toBeCloseTo(fsrs7S90(fsrs7Init(3, w), w), 6);
    });

    it("resets each model's sets on its own", async () => {
      const usable = await db.saveTrainedWeightSet({ ...baseSet, trainedAt: "2025-03-01T00:00:00.000Z" });
      await db.saveTrainedWeightSet(fsrs7Set);

      await db.clearTrainedWeights();
      expect(await db.getActiveTrainedWeightSet()).toBeNull();
      expect(await db.getActiveTrainedWeightSet(FSRS7_SET_VERSION)).not.toBeNull();

      await db.clearTrainedWeights(FSRS7_SET_VERSION);
      expect(await db.getActiveTrainedWeightSet(FSRS7_SET_VERSION)).toBeNull();
      const rows = await db.querySql<{ id: string; deleted_at: string | null }>(
        "SELECT id, deleted_at FROM fsrs_weight_sets",
        [],
        { asObject: true }
      );
      expect(rows.find((row) => row.id === usable)?.deleted_at).not.toBeNull();
      expect(rows.every((row) => row.deleted_at !== HIDDEN_LIVE_SET)).toBe(true);
    });

    it("keeps a deck trained before FSRS-7 on its FSRS-6 weights and curve", async () => {
      await useTrainedProfile();
      const setId = await db.saveTrainedWeightSet({ ...baseSet, trainedAt: "2025-03-01T00:00:00.000Z" });
      const lastReviewed = new Date(Date.now() - 30 * 86400000).toISOString();
      const card = DatabaseTestUtils.createTestFlashcard(testDeck.id, {
        id: "r-card-1",
        state: "review",
        stability: 10,
        difficulty: 5,
        repetitions: 3,
        interval: 14400,
        lastReviewed,
        dueDate: lastReviewed,
      });
      await db.createFlashcard(card);
      await scheduler.rate(card.id, "good");

      const log = await db.getLatestReviewLogForFlashcard(card.id);
      const fsrs6 = new FSRS({ profile: "TRAINED", weights: baseSet.weights });
      expect(log?.fsrsWeightsVersion).toBe("TRAINED-v6");
      expect(log?.fsrsWeightSetId).toBe(setId);
      expect(log?.retrievability).toBeCloseTo(fsrs6.forgettingCurve(30, 10), 3);
    });

    it("leaves fsrsWeightSetId null for a STANDARD deck", async () => {
      const card = DatabaseTestUtils.createTestFlashcard(testDeck.id, {
        id: "std-card-1",
        state: "new",
      });
      await db.createFlashcard(card);

      await scheduler.rate(card.id, "good");

      const log = await db.getLatestReviewLogForFlashcard(card.id);
      expect(log?.profile).toBe("STANDARD");
      expect(log?.fsrsWeightSetId ?? null).toBeNull();
    });
  });
});
