import {
  MATURITY_LEVEL_DAYS,
  limitDeckStatRows,
  newCardLimit,
  planNewCards,
  studyDayStart,
  toLocalDateString,
  type FilterRule,
  type ForecastData,
  type MaturityLevel,
  type NewCardPlan,
  type StatisticsService,
} from "@decks/core";
import type { IDatabaseService } from "../../database/DatabaseFactory";
import type { DecksSettings } from "../../settings";
import { rangeOf, spanOf, type DaySpan, type Timeframe } from "./period";

type Result<K extends keyof StatisticsService> = StatisticsService[K] extends (...args: never[]) => Promise<infer R>
  ? R
  : never;

export type ScreenResult = Result<"getStatisticsScreen">;
export type RatingsByDate = ScreenResult["byRating"];
export type DeckOption = Result<"getAvailableDecksAndTags">["decks"][number];

/** Today's offer: due and new cards within each deck's daily limits, under the global cap. */
export interface TodayLoad {
  due: number;
  fresh: number;
}

/** One load's query results for the chosen scope and period. */
export interface StatisticsRead {
  now: Date;
  span: DaySpan;
  decks: DeckOption[];
  tags: string[];
  deckIds: string[];
  screen: ScreenResult;
  knowledge: Result<"getKnowledgeOverTime">;
  summary: Result<"getPeriodSummary">;
  trouble: Result<"getTroubleCards">;
  due: Result<"getDueForecast">;
  levels: Record<MaturityLevel, number>;
  today: TodayLoad;
  fresh: number[];
  /** The local year of the scope's first review, or null without one. */
  firstYear: number | null;
  /** The first day `screen.activity` counts. */
  countsFrom: string;
}

const DAY_MS = 86_400_000;
const ACTIVITY_WINDOW_DAYS = 365;
/** Today and 90 days on, the longest forecast window. */
export const AHEAD_DAYS = 91;
export const TROUBLE_SHOWN = 3;

type LoadDatabase = Pick<
  IDatabaseService,
  | "getAllDecksWithProfiles"
  | "getDeckCardStatsBatch"
  | "getDailyReviewCountsBatch"
  | "countCardsStudiedTodayAllDecks"
  | "querySql"
>;

/** The panels' query results, read one after another; `stale` stops the read once a newer load has started. */
export async function readStatistics(
  stats: StatisticsService,
  db: LoadDatabase,
  settings: DecksSettings,
  scope: string,
  timeframe: Timeframe,
  picked: DaySpan | null,
  stale: () => boolean
): Promise<StatisticsRead | null> {
  const now = new Date();
  const available = await stats.getAvailableDecksAndTags();
  const deckIds = stats.getDeckIdsFromFilter(scope, available.decks);
  // All time reaches back to the first review, which the knowledge walk finds first.
  const named = timeframe === "all" ? null : rangeOf(spanOf(timeframe, now, picked, null), now);
  const knowledge = await stats.getKnowledgeOverTime(deckIds, named ?? { start: null, end: now }, now);
  if (stale()) return null;
  const first = timeframe === "all" && knowledge.length > 0 ? new Date(knowledge[0].at) : null;
  const span = spanOf(timeframe, now, picked, first);
  const range = named ?? rangeOf(span, now);
  const reach = Math.max(1, Math.ceil((now.getTime() - range.start.getTime()) / DAY_MS) + 1);
  const activityDays = Math.max(ACTIVITY_WINDOW_DAYS, reach);
  const countsFrom = toLocalDateString(new Date(now.getTime() - (activityDays - 1) * DAY_MS));
  const screen = await stats.getStatisticsScreen(deckIds, range, reach, activityDays, now);
  if (stale()) return null;
  const summary = await stats.getPeriodSummary(
    deckIds,
    { start: timeframe === "all" ? null : range.start, end: range.end },
    now
  );
  const levels = await levelsNow(stats, deckIds, now);
  if (stale()) return null;
  const trouble = await stats.getTroubleCards(deckIds, settings.review.leechThreshold, TROUBLE_SHOWN);
  const due = await stats.getDueForecast(deckIds, AHEAD_DAYS, now);
  const pace = await stats.getNewCardPace(deckIds, 30, now);
  if (stale()) return null;
  const today = await todayLoad(db, settings, deckIds);
  const fresh = await newCardsAhead(db, settings, pace, AHEAD_DAYS, deckIds);
  const firstYear = await firstReviewYear(db, deckIds);
  return {
    now,
    span,
    decks: available.decks,
    tags: available.tags,
    deckIds,
    screen,
    knowledge,
    summary,
    trouble,
    due,
    levels,
    today,
    fresh,
    firstYear,
    countsFrom,
  };
}

/** The local year of the first review of a card in the given decks, or null without one; one index probe a card. */
export async function firstReviewYear(db: Pick<IDatabaseService, "querySql">, deckIds: readonly string[]): Promise<number | null> {
  if (deckIds.length === 0) return null;
  const [row] = await db.querySql<{ at: string | null }>(
    `SELECT MIN(first) AS at FROM (
      SELECT (SELECT r.reviewed_at FROM review_logs r WHERE r.flashcard_id = f.id ORDER BY r.reviewed_at LIMIT 1) AS first
      FROM flashcards f WHERE f.deck_id IN (${deckIds.map(() => "?").join(", ")})
    )`,
    [...deckIds],
    { asObject: true }
  );
  return row?.at ? new Date(row.at).getFullYear() : null;
}

/** Cards at each level now: the reviewed ones from the knowledge walk's present, plus the new ones. */
async function levelsNow(stats: StatisticsService, deckIds: string[], now: Date): Promise<Record<MaturityLevel, number>> {
  const [point] = await stats.getKnowledgeOverTime(deckIds, { start: now, end: now }, now);
  const { new: fresh } = await stats.getCardCountsByMaturity(deckIds);
  return {
    new: fresh,
    learning: point?.levels.learning ?? 0,
    young: point?.levels.young ?? 0,
    mature: point?.levels.mature ?? 0,
    strong: point?.levels.strong ?? 0,
    mastered: point?.levels.mastered ?? 0,
  };
}

async function globalCapRemaining(db: LoadDatabase, settings: DecksSettings): Promise<number> {
  const review = settings.review;
  if (!review.hasGlobalReviewCap || !(review.globalReviewCapAmount > 0)) return Infinity;
  const done = await db.countCardsStudiedTodayAllDecks(review.nextDayStartsAt);
  return Math.max(0, review.globalReviewCapAmount - done);
}

/** What the deck list offers today in the given decks. */
export async function todayLoad(db: LoadDatabase, settings: DecksSettings, deckIds: readonly string[]): Promise<TodayLoad> {
  const [profiled, raw, studied, remaining] = await Promise.all([
    db.getAllDecksWithProfiles(),
    db.getDeckCardStatsBatch(),
    db.getDailyReviewCountsBatch(settings.review.nextDayStartsAt),
    globalCapRemaining(db, settings),
  ]);
  const wanted = new Set(deckIds);
  let due = 0;
  let fresh = 0;
  for (const row of limitDeckStatRows(raw, profiled, studied)) {
    if (!wanted.has(row.deckId)) continue;
    due += row.dueCount;
    fresh += row.newCount;
  }
  const cappedDue = Math.min(due, remaining);
  return { due: cappedDue, fresh: Math.min(fresh, Math.max(0, remaining - cappedDue)) };
}

/** New cards planned on each of `days` study days from today: a deck's recent pace, never above its daily limit. */
export async function newCardsAhead(
  db: LoadDatabase,
  settings: DecksSettings,
  pace: ReadonlyMap<string, number>,
  days: number,
  deckIds: readonly string[]
): Promise<number[]> {
  const [profiled, raw, studied] = await Promise.all([
    db.getAllDecksWithProfiles(),
    db.getDeckCardStatsBatch(),
    db.getDailyReviewCountsBatch(settings.review.nextDayStartsAt),
  ]);
  const offered = new Map(limitDeckStatRows(raw, profiled, studied).map((row) => [row.deckId, row.newCount]));
  const profiles = new Map(profiled.map((deck) => [deck.id, deck.profile]));
  const studiedToday = new Map(studied.map((row) => [row.deckId, row.newCount]));
  const wanted = new Set(deckIds);
  const out = new Array<number>(Math.max(0, days)).fill(0);
  const plans: NewCardPlan[] = [];
  for (const row of raw) {
    const profile = profiles.get(row.deckId);
    if (!wanted.has(row.deckId) || !profile) continue;
    // The recent pace, never above the limit; a limited deck's offer already has today's learning taken off.
    const perDay = Math.min(pace.get(row.deckId) ?? 0, newCardLimit(profile));
    const available = Number.isFinite(newCardLimit(profile)) ? (offered.get(row.deckId) ?? 0) : row.newCount;
    const today = Math.min(available, Math.max(0, Math.round(perDay) - (studiedToday.get(row.deckId) ?? 0)));
    if (out.length > 0) out[0] += today;
    plans.push({ remaining: row.newCount - today, profile, pace: perDay });
  }
  planNewCards(plans, out.length - 1).forEach((count, day) => (out[day + 1] += count));
  return out;
}

/** Each of `days` study days from today, keyed as the forecast keys them. */
export function studyDayKeys(days: number, now: Date, nextDayStartsAt: number): string[] {
  const start = studyDayStart(now, nextDayStartsAt);
  return Array.from({ length: days }, (_, offset) =>
    toLocalDateString(new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset, 12))
  );
}

/** Cards coming due on each of `days` study days from today. */
export function forecastByDay(forecast: readonly ForecastData[], days: number, now: Date, nextDayStartsAt: number): number[] {
  const byDate = new Map(forecast.map((entry) => [entry.date, entry.dueCount]));
  return studyDayKeys(days, now, nextDayStartsAt).map((key) => byDate.get(key) ?? 0);
}

/** Filter rules for one level's cards, by state and stability as maturityLevelOf reads them. */
export function levelRules(level: MaturityLevel): FilterRule[] {
  if (level === "new") return [{ field: "state", operator: "is_new", value: "" }];
  const d = MATURITY_LEVEL_DAYS;
  const bands: Record<Exclude<MaturityLevel, "new">, [number | null, number | null]> = {
    learning: [null, d.young],
    young: [d.young, d.mature],
    mature: [d.mature, d.strong],
    strong: [d.strong, d.mastered],
    mastered: [d.mastered, null],
  };
  const [low, high] = bands[level];
  const rules: FilterRule[] = [{ field: "state", operator: "equals", value: "review" }];
  // The filter compares strictly; a stability exactly on a bound is all but unheard of.
  if (low !== null) rules.push({ field: "stability", operator: "greater_than", value: String(low) });
  if (high !== null) rules.push({ field: "stability", operator: "less_than", value: String(high) });
  return rules;
}

/** Unsuspended leeches, as the trouble list counts them. */
export const LEECH_RULES: FilterRule[] = [
  { field: "isLeech", operator: "equals", value: "true" },
  { field: "isSuspended", operator: "equals", value: "false" },
];

/** The rule that keeps the card browser to the statistics' scope; none for all decks. */
export function scopeRules(scope: string): FilterRule[] {
  if (scope.startsWith("deck:")) return [{ field: "deckId", operator: "equals", value: scope.slice("deck:".length) }];
  if (scope.startsWith("tag:")) return [{ field: "deckTag", operator: "equals", value: scope.slice("tag:".length) }];
  return [];
}
