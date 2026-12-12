import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  applyModelChoice,
  createWasmTrainer,
  currentModel,
  FSRS7_DEFAULT_WEIGHTS,
  FSRS7_SET_VERSION,
  fsrs7FromS90,
  fsrs7Init,
  fsrs7IntervalDays,
  fsrs7Recall,
  fsrs7Step,
  Scheduler,
  trainModels,
  type Fsrs7MemoryState,
  type WeightTrainer,
} from "@decks/core";
import { MainDatabaseService } from "../../database/MainDatabaseService";
import { Deck } from "../../database/types";
import { DatabaseTestUtils, setupTestDatabase, teardownTestDatabase } from "./database-test-utils";

const DAY = 86_400_000;
const w = [...FSRS7_DEFAULT_WEIGHTS];

// Review histories whose outcomes FSRS-7's default weights draw, from a seeded generator.
async function writeHistory(db: MainDatabaseService, cards: number, reviewsEach: number): Promise<void> {
  let seed = 11;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const start = Date.now() - 900 * DAY;
  for (let c = 0; c < cards; c++) {
    let at = start + c * 3_600_000;
    let state: Fsrs7MemoryState = fsrs7Init(3, w);
    for (let r = 0; r < reviewsEach; r++) {
      let rating = 3;
      if (r > 0) {
        const gap = Math.max(1, fsrs7IntervalDays(state, 0.75 + random() * 0.2, w));
        rating = random() < fsrs7Recall(state, gap, w) ? 3 : 1;
        at += gap * DAY;
        state = fsrs7Step(state, gap, rating, w);
      }
      await db.insertReviewLog(
        DatabaseTestUtils.createTestReviewLog(`hist-${c}`, {
          id: `log_t_${c}_${r}`,
          reviewedAt: new Date(at).toISOString(),
          rating: rating as 1 | 3,
          ratingLabel: rating === 1 ? "again" : "good",
          oldState: r === 0 ? "new" : "review",
        })
      );
    }
  }
}

describe("Training FSRS-7 with the compiled trainer", () => {
  let db: MainDatabaseService;
  let trainer: WeightTrainer;

  beforeAll(async () => {
    const bytes = readFileSync(join(__dirname, "../../../../../packages/decks-core/assets/fsrs-trainer.wasm"));
    trainer = await createWasmTrainer(bytes);
  });

  beforeEach(async () => {
    db = await setupTestDatabase();
  });

  afterEach(async () => {
    await teardownTestDatabase();
  });

  it("trains both models and scores them against the weights in use on the same reviews", async () => {
    await writeHistory(db, 60, 8);
    const choice = await trainModels(db, trainer, { nextDayStartsAt: 4 });

    expect(choice.fsrs6.result.ok).toBe(true);
    expect(choice.fsrs7?.result.weights).toHaveLength(34);
    expect(choice.current).toMatchObject({ model: "fsrs-7", trained: false });
    expect(choice.scoredReviews).toBe(60 * 7);
    expect(Number.isFinite(choice.current.logLoss)).toBe(true);
    expect(Number.isFinite(choice.fsrs7!.logLoss)).toBe(true);
    expect(["fsrs-7", null]).toContain(choice.best);
  });

  it("saves both sets on applying, and Trained decks then use the FSRS-7 one", async () => {
    await writeHistory(db, 60, 8);
    const choice = await trainModels(db, trainer, { nextDayStartsAt: 4 });
    await applyModelChoice(db, choice);

    const set7 = await db.getActiveTrainedWeightSet(FSRS7_SET_VERSION);
    expect(set7?.weights).toEqual(choice.fsrs7!.result.weights);
    expect(set7?.afterLogLoss).toBeCloseTo(choice.fsrs7!.logLoss, 10);
    expect(set7?.beforeLogLoss).toBeCloseTo(choice.current.logLoss, 10);
    expect((await db.getActiveTrainedWeightSet())?.weights).toEqual(choice.fsrs6.result.weights);
    expect(await currentModel(db)).toMatchObject({ model: "fsrs-7", trained: true, setId: set7!.id });
  });
});

describe("Cards an import brought in", () => {
  let db: MainDatabaseService;
  let scheduler: Scheduler;
  let deck: Deck;

  beforeEach(async () => {
    db = await setupTestDatabase();
    const settings = {
      review: { nextDayStartsAt: 4, showProgress: true, enableKeyboardShortcuts: true, sessionDuration: 25 },
      backup: { enableAutoBackup: false, maxBackups: 3 },
      debug: { enableLogging: false, performanceLogs: false },
    } as never;
    scheduler = new Scheduler(db, settings, { createBackup: jest.fn() } as never);
    deck = DatabaseTestUtils.createTestDeck();
    await db.createDeck(deck);
  });

  afterEach(async () => {
    await teardownTestDatabase();
  });

  it("start FSRS-7 from the state the import recorded, not from a first review", async () => {
    const importedAt = new Date(Date.now() - 30 * DAY).toISOString();
    const card = DatabaseTestUtils.createTestFlashcard(deck.id, {
      id: "imported-1",
      state: "review",
      stability: 60,
      difficulty: 6,
      repetitions: 5,
      lastReviewed: importedAt,
      dueDate: importedAt,
    });
    await db.createFlashcard(card);
    await db.insertReviewLog(
      DatabaseTestUtils.createTestReviewLog(card.id, {
        id: `log_migrate_${card.id}`,
        reviewedAt: importedAt,
        oldState: "new",
        newStability: 60,
        newDifficulty: 6,
      })
    );
    await scheduler.rate(card.id, "good");

    const log = await db.getLatestReviewLogForFlashcard(card.id);
    expect(log?.retrievability).toBeCloseTo(fsrs7Recall(fsrs7FromS90(60, 6, w), 30, w), 3);
    expect(log?.retrievability).toBeGreaterThan(0.9);
  });
});
