// Round-trip integration test for the SyncLog rate op.
//
// Simulates two devices sharing a vault: device A rates a card, the op
// lands in its log file, and device B's applyPending() picks it up and
// applies the same FSRS state to its local DB. Verifies the core
// promise of Day 5 — small log files carry per-card state changes between
// devices without going through the slow binary-DB merge path.

import { MainDatabaseService } from "../../database/MainDatabaseService";
import { DatabaseTestUtils, InMemoryAdapter } from "./database-test-utils";
import { setupRealSqlJs } from "./setup-real-sql";
import { SyncLog } from "../../services/SyncLog";
import {
  DeviceLocalState,
  type LocalStorageLike,
} from "../../services/DeviceLocalState";
import { Logger } from "../../utils/logging";
import { DEFAULT_PROFILE_ID } from "../../database/types";
import type { Flashcard } from "../../database/types";

class InMemoryStorage implements LocalStorageLike {
  private store = new Map<string, string>();
  getItem(key: string): string | null {
    return this.store.has(key) ? (this.store.get(key) ?? null) : null;
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
}

interface Device {
  db: MainDatabaseService;
  log: SyncLog;
  state: DeviceLocalState;
}

function makeLogger(adapter: InMemoryAdapter): Logger {
  // Logger constructor signature is verbose; minimal stub is fine here.
  return new Logger(
    { debug: { enableLogging: false, performanceLogs: false } } as never,
    adapter,
    ".obsidian",
    "decks"
  );
}

async function createDevice(
  adapter: InMemoryAdapter,
  dbPath: string,
  storage: InMemoryStorage
): Promise<Device> {
  const logger = makeLogger(adapter);
  const db = new MainDatabaseService(dbPath, adapter, logger.debug.bind(logger));
  await db.initialize();
  const state = new DeviceLocalState(storage);
  const log = new SyncLog(adapter, state, logger, db);
  // Match the production wiring (main.ts does this after both services
  // are constructed). Without it, CRUD methods on the DB silently skip
  // their `emitSyncOp` calls and the round-trip tests don't actually
  // exercise the auto-emission path.
  db.setSyncLog(log);
  return { db, log, state };
}

async function seedSharedCard(devices: Device[]): Promise<string> {
  const cardId = "card_shared_q";
  const deckId = "deck_shared";
  const now = "2026-05-10T00:00:00Z";

  for (const dev of devices) {
    await dev.db.createDeck({
      id: deckId,
      name: "Shared",
      filepath: "/shared.md",
      tag: "#flashcards",
      lastReviewed: null,
      profileId: DEFAULT_PROFILE_ID,
    });
    await dev.db.createFlashcard({
      id: cardId,
      deckId,
      front: "Q",
      back: "A",
      type: "header-paragraph",
      sourceFile: "/shared.md",
      contentHash: "h",
      breadcrumb: "",
      notes: "",
      tags: [],
      clozeText: null,
      clozeOrder: null,
      state: "new",
      dueDate: now,
      interval: 0,
      repetitions: 0,
      difficulty: 5,
      stability: 0,
      lapses: 0,
      lastReviewed: null,
    } as Omit<Flashcard, "created" | "modified">);
  }
  return cardId;
}

describe("SyncLog round-trip", () => {
  beforeAll(async () => {
    await setupRealSqlJs();
  });

  // Each test constructs its own InMemoryAdapter + DBs, so nothing global
  // needs tearing down between tests.

  it(
    "rate op on device A is applied to device B's DB via sync log",
    async () => {
      // Both devices share the same adapter (their vault); they each
      // have their own DB file and their own deviceId state.
      const sharedAdapter = new InMemoryAdapter();
      const deviceA = await createDevice(
        sharedAdapter,
        "/dba.db",
        new InMemoryStorage()
      );
      const deviceB = await createDevice(
        sharedAdapter,
        "/dbb.db",
        new InMemoryStorage()
      );
      expect(deviceA.state.getDeviceId()).not.toBe(deviceB.state.getDeviceId());

      const cardId = await seedSharedCard([deviceA, deviceB]);

      // Device A simulates a `rate` op (Scheduler-style): updates the local
      // card, inserts the review log row, then emits a sync-log op.
      const reviewedAt = "2030-05-11T12:00:00Z";
      const logId = "log_test_1";
      await deviceA.db.updateFlashcard(cardId, {
        state: "review",
        stability: 4.2,
        difficulty: 5.1,
        dueDate: "2026-05-20T00:00:00Z",
        repetitions: 1,
        lapses: 0,
        lastReviewed: reviewedAt,
        interval: 1440,
      });
      await deviceA.db.insertReviewLog({
        id: logId,
        flashcardId: cardId,
        sessionId: undefined,
        lastReviewedAt: "2026-05-10T00:00:00Z",
        shownAt: undefined,
        reviewedAt,
        rating: 3,
        ratingLabel: "good",
        timeElapsedMs: 1500,
        oldState: "new",
        oldRepetitions: 0,
        oldLapses: 0,
        oldStability: 0,
        oldDifficulty: 5,
        newState: "review",
        newRepetitions: 1,
        newLapses: 0,
        newStability: 4.2,
        newDifficulty: 5.1,
        oldIntervalMinutes: 0,
        newIntervalMinutes: 1440,
        oldDueAt: "2026-05-10T00:00:00Z",
        newDueAt: "2026-05-20T00:00:00Z",
        elapsedDays: 1,
        retrievability: 0.9,
        requestRetention: 0.9,
        profile: "STANDARD",
        maximumIntervalDays: 36500,
        minMinutes: 1,
        fsrsWeightsVersion: "1.0",
        schedulerVersion: "1.0",
      });
      deviceA.log.append({
        o: "rate",
        p: {
          c: cardId,
          st: 4.2,
          d: 5.1,
          due: "2026-05-20T00:00:00Z",
          rep: 1,
          lap: 0,
          state: "review",
          lastReviewed: reviewedAt,
          interval: 1440,
          log: {
            id: logId,
            flashcardId: cardId,
            sessionId: null,
            lastReviewedAt: "2026-05-10T00:00:00Z",
            shownAt: null,
            reviewedAt,
            rating: 3,
            ratingLabel: "good",
            timeElapsedMs: 1500,
            oldState: "new",
            oldRepetitions: 0,
            oldLapses: 0,
            oldStability: 0,
            oldDifficulty: 5,
            newState: "review",
            newRepetitions: 1,
            newLapses: 0,
            newStability: 4.2,
            newDifficulty: 5.1,
            oldIntervalMinutes: 0,
            newIntervalMinutes: 1440,
            oldDueAt: "2026-05-10T00:00:00Z",
            newDueAt: "2026-05-20T00:00:00Z",
            elapsedDays: 1,
            retrievability: 0.9,
            requestRetention: 0.9,
            profile: "STANDARD",
            maximumIntervalDays: 36500,
            minMinutes: 1,
            fsrsWeightsVersion: "1.0",
            schedulerVersion: "1.0",
            noteModelId: null,
            cardTemplateId: null,
            contentHash: null,
            client: null,
          },
        },
      });
      // Force the buffered op to the shared "vault" so device B can see it.
      await deviceA.log.flushNow();

      // Sanity check: the log file exists on the shared adapter and contains
      // one JSONL line.
      const logPath = deviceA.log.ownLogPath;
      const logContent = await sharedAdapter.read(logPath);
      expect(logContent.split("\n").filter(Boolean)).toHaveLength(1);

      // Device B's local card is still in the pre-review state.
      const beforeB = await deviceB.db.getFlashcardById(cardId);
      expect(beforeB?.state).toBe("new");
      expect(beforeB?.stability).toBe(0);

      // Device B applies pending ops from device A's log.
      await deviceB.log.applyPending();

      // Device B's card now reflects device A's review.
      const afterB = await deviceB.db.getFlashcardById(cardId);
      expect(afterB?.state).toBe("review");
      expect(afterB?.stability).toBeCloseTo(4.2);
      expect(afterB?.difficulty).toBeCloseTo(5.1);
      expect(afterB?.dueDate).toBe("2026-05-20T00:00:00Z");

      // Device B's review_logs table has the row from device A.
      const logRow = await deviceB.db.getLatestReviewLogForFlashcard(cardId);
      expect(logRow?.id).toBe(logId);
      expect(logRow?.ratingLabel).toBe("good");

      // Device B's journal_state advanced past seq 100 (device A's first
      // op got the post-skip-ahead seq).
      const state = await deviceB.db.getJournalState();
      expect(state).toHaveLength(1);
      expect(state[0].sourceDeviceId).toBe(deviceA.state.getDeviceId());
      expect(state[0].lastAppliedSeq).toBeGreaterThanOrEqual(100);

      // Replaying applyPending is a no-op (idempotency).
      const insertCountBefore = (await deviceB.db.querySql<{ c: number }>(
        "SELECT COUNT(*) as c FROM review_logs WHERE id = ?",
        [logId],
        { asObject: true }
      ))[0].c;
      await deviceB.log.applyPending();
      const insertCountAfter = (await deviceB.db.querySql<{ c: number }>(
        "SELECT COUNT(*) as c FROM review_logs WHERE id = ?",
        [logId],
        { asObject: true }
      ))[0].c;
      expect(insertCountAfter).toBe(insertCountBefore);
    },
    20000
  );

  it(
    "skips malformed lines in the middle of a log without losing surrounding ops",
    async () => {
      const sharedAdapter = new InMemoryAdapter();
      const deviceB = await createDevice(
        sharedAdapter,
        "/dbb.db",
        new InMemoryStorage()
      );
      const fakeDeviceId = "mac-edge1abc2def3";

      const op1 = {
        hlc: [Date.parse("2030-01-01T00:00:00Z"), 0, fakeDeviceId],
        s: 1,
        v: 1,
        o: "custom_deck_upsert",
        p: {
          id: "cd_first",
          name: "First",
          deckType: "manual",
          filterDefinition: null,
          lastReviewed: null,
          created: "2030-01-01T00:00:00Z",
          modified: "2030-01-01T00:00:00Z",
        },
      };
      const op2 = {
        hlc: [Date.parse("2030-01-02T00:00:00Z"), 0, fakeDeviceId],
        s: 2,
        v: 1,
        o: "custom_deck_upsert",
        p: {
          id: "cd_third",
          name: "Third",
          deckType: "manual",
          filterDefinition: null,
          lastReviewed: null,
          created: "2030-01-02T00:00:00Z",
          modified: "2030-01-02T00:00:00Z",
        },
      };
      // Mix a torn / corrupt line between two valid ones — simulates either
      // an iCloud byte-stream race or a manual edit that scrambled the file.
      const malformed = "{ THIS IS NOT JSON  ";
      await sharedAdapter.write(
        `${fakeDeviceId}.deckssynclog`,
        [JSON.stringify(op1), malformed, JSON.stringify(op2)].join("\n") + "\n"
      );

      await deviceB.log.applyPending();

      // Both well-formed ops landed; the malformed line was skipped.
      expect((await deviceB.db.getCustomDeckById("cd_first"))!.name).toBe("First");
      expect((await deviceB.db.getCustomDeckById("cd_third"))!.name).toBe("Third");

      const state = await deviceB.db.getJournalState();
      const ours = state.find((r) => r.sourceDeviceId === fakeDeviceId);
      expect(ours?.lastAppliedSeq).toBe(2);
    },
    20000
  );

  it(
    "tolerates stale journal_state pointing at a deviceId whose log file has been deleted",
    async () => {
      const sharedAdapter = new InMemoryAdapter();
      const deviceB = await createDevice(
        sharedAdapter,
        "/dbb.db",
        new InMemoryStorage()
      );

      // Plant a journal_state row for a device whose log file doesn't exist
      // (user wiped the vault file, or the device hasn't synced yet). This
      // is the state a long-offline-device scenario leaves us in.
      await deviceB.db.upsertJournalState({
        sourceDeviceId: "mac-ghost9999aaaa",
        lastAppliedSeq: 42,
        lastAppliedHlc: "[1000,0,\"mac-ghost9999aaaa\"]",
        lastAppliedAt: "2030-01-01T00:00:00Z",
      });

      // applyPending must not throw — no log file means nothing to do for
      // that source. The journal_state row stays put (we don't garbage-
      // collect ghost devices in Day 8; that's a future enhancement).
      await expect(deviceB.log.applyPending()).resolves.toBeUndefined();

      const state = await deviceB.db.getJournalState();
      const ghost = state.find((r) => r.sourceDeviceId === "mac-ghost9999aaaa");
      expect(ghost?.lastAppliedSeq).toBe(42);
    },
    20000
  );

  it(
    "rate then rate_undo on device A reverts device B's card and removes the log row",
    async () => {
      const sharedAdapter = new InMemoryAdapter();
      const deviceA = await createDevice(
        sharedAdapter,
        "/dba.db",
        new InMemoryStorage()
      );
      const deviceB = await createDevice(
        sharedAdapter,
        "/dbb.db",
        new InMemoryStorage()
      );

      const cardId = await seedSharedCard([deviceA, deviceB]);

      // Device A: rate the card, then flush so the rate definitely leaves
      // the device (so the undo will take the rate_undo path rather than
      // the buffer-cancel path).
      const reviewedAt = "2030-05-11T12:00:00Z";
      const logId = "log_round_trip_1";
      await deviceA.db.updateFlashcard(cardId, {
        state: "review",
        stability: 4.2,
        difficulty: 5.1,
        dueDate: "2030-05-20T00:00:00Z",
        repetitions: 1,
        lapses: 0,
        lastReviewed: reviewedAt,
        interval: 1440,
      });
      await deviceA.db.insertReviewLog({
        id: logId,
        flashcardId: cardId,
        sessionId: undefined,
        lastReviewedAt: "2030-05-10T00:00:00Z",
        shownAt: undefined,
        reviewedAt,
        rating: 3,
        ratingLabel: "good",
        timeElapsedMs: 1500,
        oldState: "new",
        oldRepetitions: 0,
        oldLapses: 0,
        oldStability: 0,
        oldDifficulty: 5,
        newState: "review",
        newRepetitions: 1,
        newLapses: 0,
        newStability: 4.2,
        newDifficulty: 5.1,
        oldIntervalMinutes: 0,
        newIntervalMinutes: 1440,
        oldDueAt: "2030-05-10T00:00:00Z",
        newDueAt: "2030-05-20T00:00:00Z",
        elapsedDays: 1,
        retrievability: 0.9,
        requestRetention: 0.9,
        profile: "STANDARD",
        maximumIntervalDays: 36500,
        minMinutes: 1,
        fsrsWeightsVersion: "1.0",
        schedulerVersion: "1.0",
      });
      deviceA.log.append({
        o: "rate",
        p: {
          c: cardId,
          st: 4.2,
          d: 5.1,
          due: "2030-05-20T00:00:00Z",
          rep: 1,
          lap: 0,
          state: "review",
          lastReviewed: reviewedAt,
          interval: 1440,
          log: {
            id: logId,
            flashcardId: cardId,
            sessionId: null,
            lastReviewedAt: "2030-05-10T00:00:00Z",
            shownAt: null,
            reviewedAt,
            rating: 3,
            ratingLabel: "good",
            timeElapsedMs: 1500,
            oldState: "new",
            oldRepetitions: 0,
            oldLapses: 0,
            oldStability: 0,
            oldDifficulty: 5,
            newState: "review",
            newRepetitions: 1,
            newLapses: 0,
            newStability: 4.2,
            newDifficulty: 5.1,
            oldIntervalMinutes: 0,
            newIntervalMinutes: 1440,
            oldDueAt: "2030-05-10T00:00:00Z",
            newDueAt: "2030-05-20T00:00:00Z",
            elapsedDays: 0,
            retrievability: 0.9,
            requestRetention: 0.9,
            profile: "STANDARD",
            maximumIntervalDays: 36500,
            minMinutes: 1,
            fsrsWeightsVersion: "1.0",
            schedulerVersion: "1.0",
            noteModelId: null,
            cardTemplateId: null,
            contentHash: null,
            client: null,
          },
        },
      });
      await deviceA.log.flushNow();

      // Device B applies the rate, then sees its card in the post-review state.
      await deviceB.log.applyPending();
      expect((await deviceB.db.getFlashcardById(cardId))!.state).toBe("review");
      expect((await deviceB.db.getFlashcardById(cardId))!.stability).toBeCloseTo(4.2);

      // Device A undoes: the rate is already flushed, so cancelBufferedRate
      // returns false and the Scheduler emits rate_undo.
      expect(deviceA.log.cancelBufferedRate(logId)).toBe(false);
      deviceA.log.append({ o: "rate_undo", p: { logId } });
      await deviceA.db.deleteReviewLogById(logId);
      await deviceA.log.flushNow();

      // Device B applies the undo.
      await deviceB.log.applyPending();
      const cardAfterUndo = await deviceB.db.getFlashcardById(cardId);
      expect(cardAfterUndo!.state).toBe("new");
      expect(cardAfterUndo!.stability).toBe(0);
      expect(cardAfterUndo!.difficulty).toBe(5);
      // The log row is gone on both devices.
      const logRowB = (await deviceB.db.querySql<{ c: number }>(
        "SELECT COUNT(*) as c FROM review_logs WHERE id = ?",
        [logId],
        { asObject: true }
      ))[0].c;
      expect(logRowB).toBe(0);
    },
    20000
  );

  it(
    "rate-then-undo within the buffer window emits nothing (best-case outcome)",
    async () => {
      const sharedAdapter = new InMemoryAdapter();
      const deviceA = await createDevice(
        sharedAdapter,
        "/dba.db",
        new InMemoryStorage()
      );

      // Append rate but DON'T flush — simulates an undo fired within the
      // 2s debounce window.
      const logId = "log_buffered_rate";
      deviceA.log.append({
        o: "rate",
        p: {
          c: "card_x",
          st: 1,
          d: 5,
          due: "2030-01-02T00:00:00Z",
          rep: 1,
          lap: 0,
          state: "review",
          lastReviewed: "2030-01-01T00:00:00Z",
          interval: 1440,
          log: {
            id: logId,
            flashcardId: "card_x",
            sessionId: null,
            lastReviewedAt: "2030-01-01T00:00:00Z",
            shownAt: null,
            reviewedAt: "2030-01-01T00:00:00Z",
            rating: 3,
            ratingLabel: "good",
            timeElapsedMs: 1000,
            oldState: "new",
            oldRepetitions: 0,
            oldLapses: 0,
            oldStability: 0,
            oldDifficulty: 5,
            newState: "review",
            newRepetitions: 1,
            newLapses: 0,
            newStability: 1,
            newDifficulty: 5,
            oldIntervalMinutes: 0,
            newIntervalMinutes: 1440,
            oldDueAt: "2030-01-01T00:00:00Z",
            newDueAt: "2030-01-02T00:00:00Z",
            elapsedDays: 0,
            retrievability: 0.9,
            requestRetention: 0.9,
            profile: "STANDARD",
            maximumIntervalDays: 36500,
            minMinutes: 1,
            fsrsWeightsVersion: "1.0",
            schedulerVersion: "1.0",
            noteModelId: null,
            cardTemplateId: null,
            contentHash: null,
            client: null,
          },
        },
      });
      expect(deviceA.log.bufferLengthForTests()).toBe(1);

      // Undo within the window: cancel succeeds, no rate_undo emitted.
      expect(deviceA.log.cancelBufferedRate(logId)).toBe(true);
      expect(deviceA.log.bufferLengthForTests()).toBe(0);

      // Flush would be a no-op now.
      await deviceA.log.flushNow();
      const logPath = deviceA.log.ownLogPath;
      // The log file is never created (or is empty) since nothing was flushed.
      const exists = await sharedAdapter.exists(logPath);
      if (exists) {
        const content = await sharedAdapter.read(logPath);
        expect(content.trim()).toBe("");
      }
    },
    20000
  );

  it(
    "deck_reset on device A wipes device B's review history for that deck",
    async () => {
      const sharedAdapter = new InMemoryAdapter();
      const deviceA = await createDevice(
        sharedAdapter,
        "/dba.db",
        new InMemoryStorage()
      );
      const deviceB = await createDevice(
        sharedAdapter,
        "/dbb.db",
        new InMemoryStorage()
      );

      // Both devices share the same deck and card.
      const cardId = await seedSharedCard([deviceA, deviceB]);

      // Both devices have the card in some "reviewed" state by hand
      // (we want a clean cross-device starting point, not running the rate
      // path). Stamp modified in the past so the reset cutoff catches it.
      // Past timestamp so resetAt = `now` (real wall-clock) is later than
      // the cards' modified — required for the reset's cutoff guard to pass.
      const baselineModified = "2020-01-01T00:00:00Z";
      for (const dev of [deviceA, deviceB]) {
        await dev.db.updateFlashcard(cardId, {
          state: "review",
          stability: 4.2,
          difficulty: 6,
          dueDate: "2020-01-10T00:00:00Z",
          interval: 1440,
          repetitions: 3,
          lapses: 0,
          lastReviewed: baselineModified,
          modified: baselineModified,
        });
        await dev.db.insertReviewLog({
          id: `log_${dev.state.getDeviceId()}`,
          flashcardId: cardId,
          sessionId: undefined,
          lastReviewedAt: "2019-12-31T00:00:00Z",
          shownAt: undefined,
          reviewedAt: baselineModified,
          rating: 3,
          ratingLabel: "good",
          timeElapsedMs: 1000,
          oldState: "new",
          oldRepetitions: 0,
          oldLapses: 0,
          oldStability: 0,
          oldDifficulty: 5,
          newState: "review",
          newRepetitions: 3,
          newLapses: 0,
          newStability: 4.2,
          newDifficulty: 6,
          oldIntervalMinutes: 0,
          newIntervalMinutes: 1440,
          oldDueAt: baselineModified,
          newDueAt: "2020-01-10T00:00:00Z",
          elapsedDays: 1,
          retrievability: 0.9,
          requestRetention: 0.9,
          profile: "STANDARD",
          maximumIntervalDays: 36500,
          minMinutes: 1,
          fsrsWeightsVersion: "1.0",
          schedulerVersion: "1.0",
        });
      }

      // Device A calls resetDeckProgress — this is the production CRUD
      // path that emits `deck_reset` automatically.
      await deviceA.db.resetDeckProgress("deck_shared");
      await deviceA.log.flushNow();

      // Sanity: device A locally has the card in "new" state.
      expect((await deviceA.db.getFlashcardById(cardId))!.state).toBe("new");

      // Device B is still in the pre-reset state.
      expect((await deviceB.db.getFlashcardById(cardId))!.state).toBe("review");

      // Apply pending: deck_reset op flows over, resets B's card too.
      await deviceB.log.applyPending();
      const cardB = await deviceB.db.getFlashcardById(cardId);
      expect(cardB!.state).toBe("new");
      expect(cardB!.stability).toBe(0);
      expect(cardB!.repetitions).toBe(0);

      // B's own review_log row is gone too (deleted because reviewed_at
      // is at the cutoff timestamp, <= resetAt).
      const remaining = (await deviceB.db.querySql<{ c: number }>(
        "SELECT COUNT(*) as c FROM review_logs WHERE flashcard_id = ?",
        [cardId],
        { asObject: true }
      ))[0].c;
      expect(remaining).toBe(0);
    },
    20000
  );

  it(
    "consumes a conflict-copy file (iCloud-style) and deletes it once its ops are saved",
    async () => {
      const sharedAdapter = new InMemoryAdapter();
      const deviceB = await createDevice(
        sharedAdapter,
        "/dbb.db",
        new InMemoryStorage()
      );
      // Need a custom deck on device B for the upsert op to target.
      // Build the conflict-copy filename by hand using a synthetic deviceId
      // that doesn't exist as a normal log — this mirrors iCloud's pattern
      // of creating a "(...)" conflict copy alongside the canonical file.
      const conflictPath =
        "mac-conflict999abc (Mac's conflicted copy 2026-05-13).deckssynclog";
      const op = {
        hlc: [Date.parse("2030-01-01T00:00:00Z"), 0, "mac-conflict999abc"],
        s: 1,
        v: 1,
        o: "custom_deck_upsert",
        p: {
          id: "cd_from_conflict",
          name: "Imported from conflict copy",
          deckType: "manual",
          filterDefinition: null,
          lastReviewed: null,
          created: "2030-01-01T00:00:00Z",
          modified: "2030-01-01T00:00:00Z",
        },
      };
      await sharedAdapter.write(conflictPath, JSON.stringify(op) + "\n");

      // Before applyPending: the custom deck does not exist on device B.
      expect(await deviceB.db.getCustomDeckById("cd_from_conflict")).toBeNull();

      await deviceB.log.applyPending();

      // The op was consumed and applied.
      const got = await deviceB.db.getCustomDeckById("cd_from_conflict");
      expect(got).not.toBeNull();
      expect(got!.name).toBe("Imported from conflict copy");

      // The database was saved before the copy went, and nothing was set aside.
      expect(deviceB.db.isDirty()).toBe(false);
      expect(await sharedAdapter.exists("/dbb.db")).toBe(true);
      expect(await sharedAdapter.exists(conflictPath)).toBe(false);
      const listed = await sharedAdapter.list("");
      expect(listed.files.filter((f) => f.includes(".consumed-"))).toEqual([]);
    },
    20000
  );

  it(
    "keeps a consumed conflict copy while the save fails, and deletes it after the next save",
    async () => {
      const sharedAdapter = new InMemoryAdapter();
      const deviceB = await createDevice(sharedAdapter, "/dbb.db", new InMemoryStorage());
      const conflictPath = "mac-conflict999abc (Mac's conflicted copy 2026-05-13).deckssynclog";
      const op = {
        hlc: [Date.parse("2030-01-01T00:00:00Z"), 0, "mac-conflict999abc"],
        s: 1,
        v: 1,
        o: "custom_deck_upsert",
        p: {
          id: "cd_from_conflict",
          name: "Imported from conflict copy",
          deckType: "manual",
          filterDefinition: null,
          lastReviewed: null,
          created: "2030-01-01T00:00:00Z",
          modified: "2030-01-01T00:00:00Z",
        },
      };
      await sharedAdapter.write(conflictPath, JSON.stringify(op) + "\n");
      const save = jest.spyOn(deviceB.db, "save").mockRejectedValueOnce(new Error("disk full"));

      await deviceB.log.applyPending();
      expect(await deviceB.db.getCustomDeckById("cd_from_conflict")).not.toBeNull();
      expect(await sharedAdapter.exists(conflictPath)).toBe(true);

      await deviceB.log.applyPending();
      expect(save).toHaveBeenCalledTimes(2);
      expect(await sharedAdapter.exists(conflictPath)).toBe(false);
    },
    20000
  );

  it(
    "deletes the .consumed- copies earlier versions kept, and nothing else",
    async () => {
      const sharedAdapter = new InMemoryAdapter();
      const deviceB = await createDevice(sharedAdapter, "/dbb.db", new InMemoryStorage());
      const leftover = "mac-x (Mac's conflicted copy).deckssynclog.consumed-2026-05-13T00-00-00-000Z";
      await sharedAdapter.write(leftover, "old\n");
      await sharedAdapter.write("notes.md", "keep\n");

      await deviceB.log.applyPending();

      expect(await sharedAdapter.exists(leftover)).toBe(false);
      expect(await sharedAdapter.exists("notes.md")).toBe(true);
    },
    20000
  );
});
