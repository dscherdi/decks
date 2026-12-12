import {
  ALL_SCOPE,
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
  type ScopeNode,
  type StatisticsSelection,
  type StatisticsService,
  isCustomSelection,
  scopeDeckIds,
  scopeSelection,
} from "@decks/core";
import type { IDatabaseService } from "../../database/DatabaseFactory";
import type { DecksSettings } from "../../settings";
import { rangeOf, spanOf, type DaySpan, type Timeframe } from "./period";

type Result<K extends keyof StatisticsService> = StatisticsService[K] extends (...args: never[]) => Promise<infer R>
  ? R
  : never;

export type ScreenResult = Result<"getStatisticsScreen">;
export type RatingsByDate = ScreenResult["byRating"];

/** Today's offer: due and new cards within each deck's daily limits, under the global cap. */
export interface TodayLoad {
  due: number;
  fresh: number;
}

/** One load's query results for the chosen scope and period. */
export interface StatisticsRead {
  now: Date;
  span: DaySpan;
  /** What the picker browses; the scope's decks are read from it. */
  tree: ScopeNode;
  /** The scope's decks; none for a custom deck. */
  deckIds: string[];
  /** What the statistics read: the decks, or a custom deck's cards. */
  selection: StatisticsSelection;
  screen: ScreenResult;
  knowledge: Result<"getKnowledgeOverTime">;
  summary: Result<"getPeriodSummary">;
  prediction: Result<"getPredictionCheck">;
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
  const tree = await stats.getScopeTree();
  const deckIds = scopeDeckIds(tree, scope);
  const selection = scopeSelection(tree, scope);
  // All time reaches back to the first review, which the knowledge walk finds first.
  const named = timeframe === "all" ? null : rangeOf(spanOf(timeframe, now, picked, null), now);
  const knowledge = await stats.getKnowledgeOverTime(selection, named ?? { start: null, end: now }, now);
  if (stale()) return null;
  const first = timeframe === "all" && knowledge.length > 0 ? new Date(knowledge[0].at) : null;
  const span = spanOf(timeframe, now, picked, first);
  const range = named ?? rangeOf(span, now);
  const reach = Math.max(1, Math.ceil((now.getTime() - range.start.getTime()) / DAY_MS) + 1);
  const activityDays = Math.max(ACTIVITY_WINDOW_DAYS, reach);
  const countsFrom = toLocalDateString(new Date(now.getTime() - (activityDays - 1) * DAY_MS));
  const screen = await stats.getStatisticsScreen(selection, range, reach, activityDays, now);
  if (stale()) return null;
  const period = { start: timeframe === "all" ? null : range.start, end: range.end };
  const summary = await stats.getPeriodSummary(selection, period, now);
  const prediction = await stats.getPredictionCheck(selection, period);
  const levels = await stats.getLevelsNow(selection, now);
  if (stale()) return null;
  const trouble = await stats.getTroubleCards(selection, settings.review.leechThreshold, TROUBLE_SHOWN);
  const due = await stats.getDueForecast(selection, AHEAD_DAYS, now);
  const pace = await stats.getNewCardPace(selection, 30, now);
  if (stale()) return null;
  // A custom deck has no daily limits: today is what it holds open, and no new cards are planned ahead.
  const custom = isCustomSelection(selection);
  const today = custom ? await openToday(stats, db, settings, selection, now) : await todayLoad(db, settings, deckIds);
  const fresh = custom ? new Array<number>(AHEAD_DAYS).fill(0) : await newCardsAhead(db, settings, pace, AHEAD_DAYS, deckIds);
  const firstYear = await stats.getFirstReviewYear(selection);
  return {
    now,
    span,
    tree,
    deckIds,
    selection,
    screen,
    knowledge,
    summary,
    prediction,
    trouble,
    due,
    levels,
    today,
    fresh,
    firstYear,
    countsFrom,
  };
}

async function globalCapRemaining(db: LoadDatabase, settings: DecksSettings): Promise<number> {
  const review = settings.review;
  if (!review.hasGlobalReviewCap || !(review.globalReviewCapAmount > 0)) return Infinity;
  const done = await db.countCardsStudiedTodayAllDecks(review.nextDayStartsAt);
  return Math.max(0, review.globalReviewCapAmount - done);
}

/** What a custom deck holds open now, under the global review cap. */
async function openToday(
  stats: StatisticsService,
  db: LoadDatabase,
  settings: DecksSettings,
  selection: StatisticsSelection,
  now: Date
): Promise<TodayLoad> {
  const [open, remaining] = await Promise.all([stats.getOpenCards(selection, now), globalCapRemaining(db, settings)]);
  const due = Math.min(open.due, remaining);
  return { due, fresh: Math.min(open.fresh, Math.max(0, remaining - due)) };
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

/** Whether a selection reads any cards: some decks, or a custom deck. */
export function hasDecks(selection: StatisticsSelection): boolean {
  return isCustomSelection(selection) || selection.length > 0;
}

/** The rule that keeps the card browser to the statistics' decks; none for all decks or a custom deck. */
export function scopeRules(scope: string, deckIds: readonly string[]): FilterRule[] {
  if (scope === ALL_SCOPE) return [];
  if (deckIds.length === 1) return [{ field: "deckId", operator: "equals", value: deckIds[0] }];
  return [{ field: "deckId", operator: "in", value: deckIds.join(",") }];
}
