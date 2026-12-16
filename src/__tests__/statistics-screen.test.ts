import { evaluateFilter, maturityLevelOf, MATURITY_LEVELS } from "@decks/core";
import type { Flashcard } from "../database/types";
import { addDays, daysIn, daysOf, groupingOf, quickSpan, rangeOf, spanOf, streaksOf } from "../components/statistics/period";
import { forecastByDay, LEECH_RULES, levelRules, scopeRules, studyDayKeys } from "../components/statistics/load";

// Saturday 5 December 2026, mid-afternoon.
const NOW = new Date(2026, 11, 5, 15, 30);

function makeCard(overrides: Partial<Flashcard> = {}): Flashcard {
  return {
    id: "card_1",
    deckId: "deck_1",
    front: "Front",
    back: "Back",
    type: "header-paragraph",
    sourceFile: "note.md",
    contentHash: "h",
    breadcrumb: "",
    notes: "",
    tags: [],
    clozeText: null,
    clozeOrder: null,
    sourceNodeId: null,
    state: "review",
    dueDate: "2026-12-01T00:00:00.000Z",
    interval: 1440,
    repetitions: 3,
    difficulty: 5,
    stability: 10,
    lapses: 0,
    lastReviewed: "2026-11-25T00:00:00.000Z",
    created: "2026-01-01T00:00:00.000Z",
    modified: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("statistics periods", () => {
  it("ends a named window today and counts today among its days", () => {
    expect(spanOf("week", NOW, null, null)).toEqual({ from: "2026-11-29", to: "2026-12-05" });
    expect(daysIn(spanOf("3months", NOW, null, null))).toBe(90);
    expect(daysIn(spanOf("12months", NOW, null, null))).toBe(365);
  });

  it("starts all time on the first review, or today without one", () => {
    expect(spanOf("all", NOW, null, new Date(2025, 2, 9, 8))).toEqual({ from: "2025-03-09", to: "2026-12-05" });
    expect(spanOf("all", NOW, null, null)).toEqual({ from: "2026-12-05", to: "2026-12-05" });
  });

  it("runs a past span to its last midnight and a current one to now", () => {
    const past = rangeOf({ from: "2026-11-01", to: "2026-11-30" }, NOW);
    expect(past.start).toEqual(new Date(2026, 10, 1));
    expect(past.end).toEqual(new Date(2026, 11, 1));
    expect(rangeOf({ from: "2026-12-01", to: "2026-12-05" }, NOW).end).toEqual(NOW);
  });

  it("picks weeks from Monday and whole months and years", () => {
    expect(quickSpan("thisWeek", NOW)).toEqual({ from: "2026-11-30", to: "2026-12-05" });
    expect(quickSpan("lastWeek", NOW)).toEqual({ from: "2026-11-23", to: "2026-11-29" });
    expect(quickSpan("lastMonth", new Date(2026, 0, 10))).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(quickSpan("lastYear", NOW)).toEqual({ from: "2025-01-01", to: "2025-12-31" });
  });

  it("steps over the clock change and groups by day, week, then month", () => {
    expect(addDays("2026-03-28", 1)).toBe("2026-03-29");
    expect(daysOf({ from: "2026-03-27", to: "2026-03-31" })).toHaveLength(5);
    expect(groupingOf(31)).toBe("day");
    expect(groupingOf(90)).toBe("week");
    expect(groupingOf(365)).toBe("month");
  });

  it("keeps a streak alive while today is unstudied", () => {
    const counts = new Map([
      ["2026-11-20", 4],
      ["2026-11-21", 2],
      ["2026-11-22", 1],
      ["2026-12-03", 5],
      ["2026-12-04", 3],
    ]);
    expect(streaksOf(counts, NOW)).toEqual({ current: 2, longest: 3 });
    expect(streaksOf(new Map([["2026-12-02", 1]]), NOW)).toEqual({ current: 0, longest: 1 });
    // Before the day-start hour the study day is still the day before, so yesterday's run continues.
    const early = new Date(2026, 11, 6, 2);
    expect(streaksOf(new Map([["2026-12-04", 1], ["2026-12-05", 1]]), early, 4)).toEqual({ current: 2, longest: 2 });
    expect(streaksOf(new Map([["2026-12-03", 1], ["2026-12-04", 1]]), early, 4)).toEqual({ current: 2, longest: 2 });
    expect(streaksOf(new Map([["2026-12-03", 1], ["2026-12-04", 1]]), early, 0)).toEqual({ current: 0, longest: 2 });
  });
});

describe("statistics forecast days", () => {
  it("keys study days from the rollover hour", () => {
    expect(studyDayKeys(3, NOW, 4)).toEqual(["2026-12-05", "2026-12-06", "2026-12-07"]);
    expect(studyDayKeys(1, new Date(2026, 11, 5, 2), 4)).toEqual(["2026-12-04"]);
  });

  it("places due counts on their days and fills the rest with zero", () => {
    const forecast = [
      { date: "2026-12-05", dueCount: 7, count: 7 },
      { date: "2026-12-07", dueCount: 3, count: 3 },
    ];
    expect(forecastByDay(forecast, 4, NOW, 4)).toEqual([7, 0, 3, 0]);
  });
});

describe("statistics card filters", () => {
  it("match the cards each level counts", () => {
    const cards = [0.4, 3, 30, 120, 500].map((stability, i) => makeCard({ id: `c${i}`, stability }));
    cards.push(makeCard({ id: "n", state: "new", stability: 0 }));
    for (const level of MATURITY_LEVELS) {
      const matched = cards.filter((card) =>
        evaluateFilter(card, { version: 1, logic: "AND", rules: levelRules(level) }, { deckTagMap: new Map() })
      );
      expect(matched.map((card) => card.id)).toEqual(
        cards.filter((card) => maturityLevelOf(card) === level).map((card) => card.id)
      );
    }
  });

  it("finds unsuspended leeches in the chosen scope", () => {
    const ctx = { deckTagMap: new Map([["deck_1", ["#bio"]], ["deck_2", ["#chem"]]]), thresholds: { leechThreshold: 8, denseCardCharThreshold: 500 } };
    const cards = [
      makeCard({ id: "leech", lapses: 9 }),
      makeCard({ id: "suspended", lapses: 9, suspendedAt: "2026-12-01T00:00:00.000Z" }),
      makeCard({ id: "fine", lapses: 2 }),
      makeCard({ id: "other", deckId: "deck_2", lapses: 9 }),
    ];
    const rules = [...scopeRules("tag:#bio", ["deck_1"]), ...LEECH_RULES];
    const matched = cards.filter((card) => evaluateFilter(card, { version: 1, logic: "AND", rules }, ctx));
    expect(matched.map((card) => card.id)).toEqual(["leech"]);
    expect(scopeRules("deck:deck_2", ["deck_2"])).toEqual([{ field: "deckId", operator: "equals", value: "deck_2" }]);
    expect(scopeRules("folder:Bio", ["deck_1", "deck_2"])).toEqual([{ field: "deckId", operator: "in", value: "deck_1,deck_2" }]);
    expect(scopeRules("all", ["deck_1", "deck_2"])).toEqual([]);
  });
});
