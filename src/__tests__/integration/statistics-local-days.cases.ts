import { REVIEW_QUARTER_HOURS_TRIGGERS, StatisticsService } from "@decks/core";
import type { MainDatabaseService } from "../../database/MainDatabaseService";
import { DEFAULT_SETTINGS } from "../../settings";
import { DatabaseTestUtils, setupTestDatabase, teardownTestDatabase } from "./database-test-utils";

const NOW = new Date("2026-11-27T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const COLUMNS =
  "id, flashcard_id, last_reviewed_at, reviewed_at, rating, rating_label, time_elapsed_ms, old_state, old_repetitions, old_stability, new_state, new_stability, old_interval_minutes, new_interval_minutes, old_due_at, new_due_at, elapsed_days, retrievability, request_retention, maximum_interval_days, min_minutes, fsrs_weights_version, scheduler_version";

type Row = (string | number | null)[];

/** The day queries as they read before local-day keys: SQLite's 'localtime' on every review; counts by study day. */
const REFERENCE = {
  counts: (decks: string) =>
    `SELECT DATE(rl.reviewed_at, '-${DEFAULT_SETTINGS.review.nextDayStartsAt} hours', 'localtime') AS d, COUNT(*) FROM review_logs rl ${decks} rl.reviewed_at >= ? GROUP BY d ORDER BY d`,
  ratings: (decks: string) =>
    `SELECT DATE(rl.reviewed_at, 'localtime') AS d, rl.rating, COUNT(*) FROM review_logs rl ${decks} rl.reviewed_at >= ? GROUP BY d, rl.rating ORDER BY d`,
  daily: (decks: string) => `SELECT DATE(rl.reviewed_at, 'localtime') AS d, COUNT(*), SUM(rl.time_elapsed_ms / 1000.0),
      SUM(CASE WHEN rl.old_repetitions = 0 THEN 1 ELSE 0 END), SUM(CASE WHEN rl.old_repetitions > 0 AND rl.old_repetitions < 3 THEN 1 ELSE 0 END),
      SUM(CASE WHEN rl.old_repetitions >= 3 THEN 1 ELSE 0 END), AVG(CASE WHEN rl.rating >= 3 THEN 1.0 ELSE 0.0 END)
    FROM review_logs rl ${decks} rl.reviewed_at >= ? GROUP BY d ORDER BY d`,
};

/** Statistics by local day agree with 'localtime' in `zone`, across the year to NOW and its offset changes. */
export function describeLocalDays(zone: string, offsetChanges: string[]): void {
  describe(`Statistics by local day in ${zone}`, () => {
    let db: MainDatabaseService;
    let stats: StatisticsService;
    // Jest sets the zone in the environment; runners that share process.env take it here.
    const saved = process.env.TZ;

    beforeAll(() => {
      process.env.TZ = zone;
    });

    afterAll(() => {
      if (saved === undefined) delete process.env.TZ;
      else process.env.TZ = saved;
    });

    beforeEach(async () => {
      db = await setupTestDatabase();
      stats = new StatisticsService(db, DEFAULT_SETTINGS);
      for (const id of ["days_a", "days_b", "days_c"]) {
        await db.createDeck(DatabaseTestUtils.createTestDeck({ id, filepath: `${id}.md` }));
      }
      // days_c holds one card of seven, few enough that its reviews are read card by card.
      for (let card = 0; card < 7; card++) {
        const deck = card < 3 ? "days_a" : card < 6 ? "days_b" : "days_c";
        await db.createFlashcard(DatabaseTestUtils.createTestFlashcard(deck, { id: `days_card_${card}` }));
      }
      // About every 97 minutes for 13 months, then each offset change and each local midnight around it, to the millisecond.
      await db.executeSql(`
        WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 5900)
        INSERT INTO review_logs (${COLUMNS})
        SELECT 'days_' || i, 'days_card_' || (i % 8), at, at, 1 + i % 4,
          CASE i % 4 WHEN 0 THEN 'again' WHEN 1 THEN 'hard' WHEN 2 THEN 'good' ELSE 'easy' END, (i % 9) * 1000, 'review', i % 5, 5, 'review', 5, 100, 100, at, at, 1, 0.9, 0.9, 36500, 1, 'v', 'v'
        FROM (SELECT i, strftime('%Y-%m-%dT%H:%M:%fZ', julianday('2025-10-27T00:00:00Z') + i * 97.0 / 1440) AS at FROM n)`);
      const edges: string[] = [];
      for (const change of offsetChanges) {
        const at = Date.parse(change);
        for (const delta of [-HOUR, -1000, -1, 0, 1, 1000, HOUR]) edges.push(new Date(at + delta).toISOString());
        const midnight = new Date(at);
        midnight.setHours(24, 0, 0, 0);
        for (const delta of [-1, 0, 1]) edges.push(new Date(midnight.getTime() + delta).toISOString());
      }
      // Each window's first and last instant, and a millisecond either side.
      const daysBefore = (days: number) => {
        const start = new Date(NOW);
        start.setDate(start.getDate() - days);
        return start.getTime();
      };
      const cuts = [365, 200, 90, 30].flatMap((days) => [daysBefore(days), NOW.getTime() - days * 24 * HOUR]);
      for (const cut of [...cuts, NOW.getTime()]) {
        for (const delta of [-1, 0, 1]) edges.push(new Date(cut + delta).toISOString());
      }
      // Later than the windows reach, and written other than in UTC.
      edges.push(new Date(NOW.getTime() + 3 * 24 * HOUR).toISOString(), "2026-11-20 10:00:00", "2026-11-21T23:30:00-05:00");
      for (const [i, at] of edges.entries()) {
        await db.executeSql(
          `INSERT INTO review_logs (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, 2000, 'review', 1, 5, 'review', 5, 100, 100, ?, ?, 1, 0.9, 0.9, 36500, 1, 'v', 'v')`,
          [`days_edge_${i}`, `days_card_${i % 7}`, at, at, 1 + (i % 4), ["again", "hard", "good", "easy"][i % 4], at, at]
        );
      }
      jest.useFakeTimers({
        now: NOW,
        doNotFake: ["nextTick", "setImmediate", "clearImmediate", "setTimeout", "clearTimeout",
          "setInterval", "clearInterval", "queueMicrotask", "hrtime", "performance"],
      });
    });

    afterEach(async () => {
      jest.useRealTimers();
      await teardownTestDatabase();
    });

    const yearAgo = () => {
      const start = new Date(NOW);
      start.setDate(start.getDate() - 365);
      return start.toISOString();
    };

    async function reference(sql: (decks: string) => string, deckIds: string[]): Promise<Row[]> {
      const decks = deckIds.length === 0
        ? "WHERE"
        : `JOIN flashcards f ON f.id = rl.flashcard_id WHERE f.deck_id IN (${deckIds.map(() => "?").join(",")}) AND`;
      return (await db.querySql(sql(decks), [...deckIds, yearAgo()])) as Row[];
    }

    it("runs in that zone, with its offset changes in the year", () => {
      for (const change of offsetChanges) {
        const at = Date.parse(change);
        expect(new Date(at).getTimezoneOffset()).not.toBe(new Date(at - 1).getTimezoneOffset());
      }
    });

    it.each([
      ["every deck", [] as string[]],
      ["one deck", ["days_a"]],
      ["both decks", ["days_a", "days_b"]],
    ])("count reviews by the day 'localtime' gives them, for %s", async (_name, deckIds) => {
      const counts = await stats.getReviewCountsByDate(365, deckIds);
      expect([...counts.entries()]).toEqual((await reference(REFERENCE.counts, deckIds)).map(([d, n]) => [d, n]));

      const ratings = await stats.getReviewsByDateAndRating(365, deckIds);
      const expected = new Map<string, { again: number; hard: number; good: number; easy: number }>();
      for (const [d, rating, n] of await reference(REFERENCE.ratings, deckIds)) {
        const day = expected.get(String(d)) ?? { again: 0, hard: 0, good: 0, easy: 0 };
        day[(["again", "hard", "good", "easy"] as const)[Number(rating) - 1]] = Number(n);
        expected.set(String(d), day);
      }
      expect([...ratings.entries()]).toEqual([...expected.entries()]);

      const daily = (await stats.getOverallStatistics(deckIds, "12months", NOW)).dailyStats;
      expect(daily.map((d) => [d.date, d.reviews, d.timeSpent, d.newCards, d.learningCards, d.reviewCards, d.correctRate])).toEqual(
        (await reference(REFERENCE.daily, deckIds)).map(([d, n, time, fresh, learning, review, rate]) => [
          d, n, time ?? 0, fresh, learning, review, Number(rate) * 100,
        ])
      );
      expect(counts.size).toBeGreaterThan(300);
    });

    it.each([
      ["30days", 30, 365, ["days_a"]],
      ["3months", 90, 365, []],
      ["3months", 90, 200, ["days_a", "days_b"]],
      ["12months", 365, 365, ["days_b"]],
      ["12months", 365, 365, ["days_c"]],
      ["all", 30, 365, ["days_a"]],
    ] as [string, number, number, string[]][])("give the screen what the separate calls give, %s with ratings over %i days and activity over %i", async (timeframe, days, activityDays, deckIds) => {
      const read = jest.spyOn(db, "querySql");
      const screen = await stats.getStatisticsScreen(deckIds, timeframe, days, activityDays, NOW);
      const logReads = read.mock.calls.filter(([sql]) => /FROM review_logs/.test(String(sql))).length;
      read.mockRestore();
      const overall = await stats.getOverallStatistics(deckIds, timeframe, NOW);
      const byRating = await stats.getReviewsByDateAndRating(days, deckIds, NOW);
      const retention = await stats.getTrueRetentionStats(deckIds);
      const activity = await stats.getReviewCountsByDate(activityDays, deckIds, NOW);

      const { averagePace, totalReviewTime, ...rest } = screen.overall;
      const { averagePace: pace, totalReviewTime: time, ...expected } = overall;
      expect(rest).toEqual(expected);
      expect(averagePace).toBeCloseTo(pace, 9);
      expect(totalReviewTime).toBeCloseTo(time, 6);
      expect([...screen.byRating.entries()]).toEqual([...byRating.entries()]);
      expect(screen.retention).toEqual(retention);
      expect([...screen.activity.entries()]).toEqual([...activity.entries()]);
      // Per-day sums and the later or non-UTC rest, unless the period reaches back to the first review.
      expect(logReads).toBe(timeframe === "all" ? 5 : deckIds.join() === "days_c" ? 1 : 2);
      expect(Object.values(rest.answerButtons).every((count) => count > 0)).toBe(true);
    });

    it.each([
      ["every review", [] as string[], true],
      ["both decks", ["days_a", "days_b"], true],
      ["one deck", ["days_a"], false],
    ] as [string, string[], boolean][])("give all time and named windows from the kept quarter hours as from the logs, for %s", async (_name, deckIds, kept) => {
      // Only toISOString timestamps, which the quarter hours can place.
      await db.executeSql("DELETE FROM review_logs WHERE substr(reviewed_at, -1) <> 'Z'");
      // Two of the eight cards' histories lie outside both decks: a quarter of the reviews, no more.
      await db.executeSql("DELETE FROM review_logs WHERE flashcard_id = 'days_card_7' AND rowid % 9 = 0");
      const [first] = await db.querySql<{ at: string }>("SELECT MIN(reviewed_at) AS at FROM review_logs", [], { asObject: true });
      const start = new Date(first.at);
      start.setHours(0, 0, 0, 0);
      const reach = Math.ceil((NOW.getTime() - start.getTime()) / (24 * HOUR)) + 1;
      const read = async () => ({
        all: await stats.getStatisticsScreen(deckIds, { start, end: NOW }, reach, reach, NOW),
        quarter: await stats.getStatisticsScreen(deckIds, "3months", 90, 365, NOW),
        knowledge: await stats.getKnowledgeOverTime(deckIds, { start: null, end: NOW }, NOW),
        recent: await stats.getKnowledgeOverTime(deckIds, { start: new Date(NOW.getTime() - 40 * 24 * HOUR), end: NOW }, NOW),
      });
      const spy = jest.spyOn(db, "querySql");
      const fromKept = await read();
      const readKept = spy.mock.calls.some(([sql]) => /FROM review_quarter_hours q/.test(String(sql)));
      spy.mockRestore();
      for (const name of REVIEW_QUARTER_HOURS_TRIGGERS) await db.executeSql(`DROP TRIGGER ${name}`);
      expect(await read()).toEqual(fromKept);
      expect(readKept).toBe(kept);
      expect(fromKept.all.activity.size).toBeGreaterThan(390);
    });
  });
}
