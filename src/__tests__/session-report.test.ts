import type { Flashcard } from "../database/types";
import { SessionLog, buildSessionReport } from "../components/review/session-report";

function makeCard(id: string, state: Flashcard["state"] = "review"): Flashcard {
  return {
    id,
    deckId: "deck_1",
    front: `Front ${id}`,
    back: "Back",
    type: "header-paragraph",
    sourceFile: "deck.md",
    contentHash: "h",
    breadcrumb: "",
    notes: "",
    tags: [],
    clozeText: null,
    clozeOrder: null,
    sourceNodeId: null,
    state,
    dueDate: "2026-01-01T00:00:00.000Z",
    interval: 1440,
    repetitions: 1,
    difficulty: 5,
    stability: 3,
    lapses: 0,
    lastReviewed: null,
    created: "2025-01-01T00:00:00.000Z",
    modified: "2025-01-01T00:00:00.000Z",
  };
}

describe("session report", () => {
  it("counts cards, answers, ratings and accuracy", () => {
    const a = makeCard("a", "new");
    const b = makeCard("b");
    const c = makeCard("c");
    const log = new SessionLog();
    log.record([a], "again");
    log.record([b], "good");
    log.record([c], "easy");
    log.record([a], "good");

    const report = buildSessionReport(log.answers(), "complete", 120_000);
    expect(report.cards).toBe(3);
    expect(report.answers).toBe(4);
    expect(report.ratings).toEqual({ again: 1, hard: 0, good: 2, easy: 1 });
    expect(report.accuracy).toBe(75);
    expect(report.newCards).toBe(1);
    expect(report.reviewCards).toBe(2);
    expect(report.elapsedMs).toBe(120_000);
  });

  // A card goes back to review once rated, so only its first rating says it was new.
  it("judges new against the card's state at its first rating", () => {
    const a = makeCard("a", "new");
    const log = new SessionLog();
    log.record([a], "again");
    log.record([{ ...a, state: "review" }], "good");
    const report = buildSessionReport(log.answers(), "complete", 0);
    expect(report.newCards).toBe(1);
    expect(report.reviewCards).toBe(0);
  });

  it("lists missed cards by how often they went to Again", () => {
    const a = makeCard("a");
    const b = makeCard("b");
    const c = makeCard("c");
    const log = new SessionLog();
    log.record([a], "again");
    log.record([b], "again");
    log.record([b], "again");
    log.record([c], "good");
    log.record([a], "good");

    const report = buildSessionReport(log.answers(), "cram", 0);
    expect(report.missed.map((m) => [m.card.id, m.again])).toEqual([
      ["b", 2],
      ["a", 1],
    ]);
    expect(report.againAnswers).toBe(3);
  });

  it("undo removes the whole last rated group", () => {
    const log = new SessionLog();
    log.record([makeCard("a")], "good");
    log.record([makeCard("b"), makeCard("c")], "again");
    log.undo();
    expect(log.size).toBe(1);
    expect(log.answers().map((a) => a.card.id)).toEqual(["a"]);
    expect(log.cards().map((c) => c.id)).toEqual(["a"]);
  });

  it("reports no accuracy for an empty log", () => {
    const report = buildSessionReport([], "time-up", 0);
    expect(report.answers).toBe(0);
    expect(report.accuracy).toBe(0);
    expect(report.missed).toEqual([]);
  });
});
