import type { RatingLabel } from "@decks/core";
import type { Flashcard } from "../../database/types";

/** One card's rating within a review or cram session. */
export interface SessionAnswer {
  card: Flashcard;
  rating: RatingLabel;
  wasNew: boolean;
}

export type SessionReportKind = "time-up" | "complete" | "cram";

export interface MissedCard {
  card: Flashcard;
  again: number;
}

export interface SessionReport {
  kind: SessionReportKind;
  cards: number;
  answers: number;
  newCards: number;
  reviewCards: number;
  ratings: Record<RatingLabel, number>;
  againAnswers: number;
  /** Share of answers that were not Again, 0–100. */
  accuracy: number;
  elapsedMs: number;
  /** Cards rated Again at least once, most Agains first. */
  missed: MissedCard[];
}

/** Ratings are recorded per rated group, so undo removes exactly what it restored. */
export class SessionLog {
  private groups: SessionAnswer[][] = [];

  record(cards: readonly Flashcard[], rating: RatingLabel): void {
    this.groups.push(cards.map((card) => ({ card, rating, wasNew: card.state === "new" })));
  }

  undo(): void {
    this.groups.pop();
  }

  clear(): void {
    this.groups = [];
  }

  get size(): number {
    return this.groups.length;
  }

  answers(): SessionAnswer[] {
    return this.groups.flat();
  }

  /** Distinct cards in the order they were first rated. */
  cards(): Flashcard[] {
    const seen = new Map<string, Flashcard>();
    for (const answer of this.answers()) {
      if (!seen.has(answer.card.id)) seen.set(answer.card.id, answer.card);
    }
    return [...seen.values()];
  }
}

export function buildSessionReport(
  answers: readonly SessionAnswer[],
  kind: SessionReportKind,
  elapsedMs: number,
): SessionReport {
  const ratings: Record<RatingLabel, number> = { again: 0, hard: 0, good: 0, easy: 0 };
  const firstWasNew = new Map<string, boolean>();
  const missed = new Map<string, MissedCard>();

  for (const answer of answers) {
    ratings[answer.rating]++;
    if (!firstWasNew.has(answer.card.id)) firstWasNew.set(answer.card.id, answer.wasNew);
    if (answer.rating === "again") {
      const entry = missed.get(answer.card.id);
      if (entry) entry.again++;
      else missed.set(answer.card.id, { card: answer.card, again: 1 });
    }
  }

  const newCards = [...firstWasNew.values()].filter(Boolean).length;
  const total = answers.length;
  return {
    kind,
    cards: firstWasNew.size,
    answers: total,
    newCards,
    reviewCards: firstWasNew.size - newCards,
    ratings,
    againAnswers: ratings.again,
    accuracy: total > 0 ? Math.round(((total - ratings.again) / total) * 100) : 0,
    elapsedMs: Math.max(0, elapsedMs),
    // A stable sort keeps first-missed order among equal counts.
    missed: [...missed.values()].sort((a, b) => b.again - a.again),
  };
}
