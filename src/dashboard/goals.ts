import type { App } from "obsidian";
import {
  goalDayPlan,
  goalDeckIds,
  goalPlans,
  loadPlannedGoals,
  refreshGoalPlans,
  studyDayKey,
  type DeckGroup,
  type DeckProfile,
  type DeckWithProfile,
  type GoalEntry,
  type GoalPlans,
  type GoalTerms,
  type PlanStorage,
  type SessionOptions,
  type SolvedGoal,
} from "@decks/core";
import type { IDatabaseService } from "../database/DatabaseFactory";
import type { DecksSettings } from "../settings";
import type { VaultLocalStorage } from "../utils/device-marks";
import { GoalModal } from "../components/goals/GoalModal";

/** What a goal is set for: a deck, folder, tag or package. */
export interface GoalScope {
  scope: string;
  name: string;
  deckIds: readonly string[];
}

/** Left to the screen before plans are worked out again. */
const REST_MS = 800;

/** Goal plans in Obsidian's storage, which stays on this device and belongs to this vault. */
export function vaultGoalPlans(storage: VaultLocalStorage): GoalPlans {
  const store: PlanStorage = {
    getItem: (key) => storage.loadLocalStorage(key),
    setItem: (key, value) => storage.saveLocalStorage(key, value),
  };
  return goalPlans(null, store);
}

/** Today's part of a goal as one session: its own number of new cards, and every card due now. */
export function goalSessionOptions(entry: Pick<GoalEntry, "newLeft" | "due" | "late">): SessionOptions {
  return { newCards: entry.newLeft, reviews: entry.due + entry.late };
}

/** The decks a goal covers as one group, each within its own profile; `row` is their row on the deck list, if they have one. */
export function goalGroup(entry: GoalEntry, row: DeckGroup | null, profile: DeckProfile): DeckGroup {
  const base = row ?? { type: "group", tag: entry.goal.scope, name: entry.name, profile, lastReviewed: null, created: "", modified: "" };
  return { ...base, deckIds: entry.deckIds, deckLimits: true };
}

export interface GoalsHost {
  app: App;
  db: IDatabaseService;
  settings: DecksSettings;
  decks: () => readonly DeckWithProfile[];
  /** Draws the goals as they stand on the given study day. */
  show: (entries: readonly GoalEntry[], today: string) => void;
  /** Called after a goal was set, changed or removed. */
  onChanged: () => void;
}

/** The goals a Decks view shows, with their plans worked out again in the background when a day has passed. */
export class DashboardGoals {
  private entries: readonly GoalEntry[] = [];
  private readonly plans: GoalPlans;
  private run = 0;

  constructor(private readonly host: GoalsHost) {
    this.plans = vaultGoalPlans(host.app);
  }

  of(scope: string | null): GoalEntry | null {
    return this.entries.find((entry) => entry.goal.scope === scope) ?? null;
  }

  stop(): void {
    this.run++;
  }

  async refresh(): Promise<void> {
    const run = ++this.run;
    const current = () => run === this.run;
    const now = new Date();
    await this.load(now, current);
    if (this.entries.length === 0) return;
    await new Promise((resolve) => window.setTimeout(resolve, REST_MS));
    if (!current()) return;
    const { db, settings } = this.host;
    if (await refreshGoalPlans(db, settings, this.entries, this.plans, { now, current })) await this.load(now, current);
  }

  private async load(now: Date, current: () => boolean): Promise<void> {
    const { db, settings, show } = this.host;
    const entries = await loadPlannedGoals(db, settings, this.plans, now);
    if (!current()) return;
    this.entries = entries;
    show(entries, studyDayKey(now, settings.review.nextDayStartsAt));
  }

  open({ scope, name, deckIds }: GoalScope): void {
    const { app, db, settings } = this.host;
    const goal = this.of(scope)?.goal ?? null;
    new GoalModal(app, {
      target: { name, deckIds: goalDeckIds(deckIds, this.host.decks()), goal },
      db,
      settings,
      onSave: (terms, solved) => this.set(scope, terms, solved),
      onRemove: () => this.set(scope, null),
    }).open();
  }

  async set(scope: string, terms: GoalTerms | null, solved: SolvedGoal | null = null): Promise<void> {
    const { db, settings, onChanged } = this.host;
    const modified = await db.setStudyGoal(scope, terms);
    if (terms && solved) {
      this.plans.write({ scope, modified }, studyDayKey(new Date(), settings.review.nextDayStartsAt), goalDayPlan(solved));
    }
    await db.save();
    onChanged();
  }
}
