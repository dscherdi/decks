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
import { DEFAULT_PROFILE_ID } from "../../database/types";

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

describe("Rating buttons a day or more out", () => {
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

  it("keeps Hard, Good and Easy on different days, and rating keeps the previewed day", async () => {
    for (const [i, stability] of [0.4, 1.2, 4].entries()) {
      const last = new Date(Date.now() - stability * DAY).toISOString();
      const card = DatabaseTestUtils.createTestFlashcard(deck.id, {
        id: `young-${i}`,
        state: "review",
        stability,
        difficulty: 5,
        repetitions: 2,
        lastReviewed: last,
        dueDate: last,
      });
      await db.createFlashcard(card);
      const preview = (await scheduler.preview(card.id))!;
      const days = (["hard", "good", "easy"] as const)
        .filter((r) => preview[r].interval >= 1440)
        .map((r) => preview[r].dueInDays!);
      for (let k = 1; k < days.length; k++) expect(days[k]).toBeGreaterThan(days[k - 1]);
      const rated = await scheduler.rate(card.id, "good");
      expect(rated.dueDate).toBe(preview.good.dueDate);
    }
  });

  it("spaces them a day apart where the model would put them on the same day", async () => {
    // No Hard penalty or Easy bonus and the smallest difficulty step: the three intervals nearly match.
    const even = [...FSRS7_DEFAULT_WEIGHTS];
    even[6] = 0.1;
    even[13] = 1;
    even[14] = 1;
    even[21] = 1;
    even[22] = 1;
    await db.saveTrainedWeightSet({
      weights: even,
      trainedAt: new Date().toISOString(),
      reviewsTrained: 500,
      cardsTrained: 50,
      beforeLogLoss: null,
      afterLogLoss: null,
      steps: 0,
      durationMs: 0,
      weightsVersion: FSRS7_SET_VERSION,
    });
    const profile = await db.getProfileById(DEFAULT_PROFILE_ID);
    await db.updateProfile(DEFAULT_PROFILE_ID, { fsrs: { ...profile!.fsrs, profile: "TRAINED" } });
    const last = new Date(Date.now() - 3 * DAY).toISOString();
    const card = DatabaseTestUtils.createTestFlashcard(deck.id, {
      id: "even-1",
      state: "review",
      stability: 3,
      difficulty: 5,
      repetitions: 2,
      lastReviewed: last,
      dueDate: last,
    });
    await db.createFlashcard(card);

    const preview = (await scheduler.preview(card.id))!;
    expect(preview.hard.interval).toBeGreaterThanOrEqual(1440);
    expect(preview.good.dueInDays).toBe(preview.hard.dueInDays! + 1);
    expect(preview.easy.dueInDays).toBe(preview.hard.dueInDays! + 2);
    expect(preview.easy.interval).toBeGreaterThan(preview.good.interval);
  });
});

